using System.Text;
using System.Text.Json;
using DTeacher.Api.Services;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public sealed record ImportPreviewRequest(
    string? DeckId,
    string Format,          // "json" | "csv" | "markdown"
    string Content,
    bool UseAiSplit = true,
    bool AutoDetectModule = false,
    string? FileName = null,
    string? Provider = null,
    string? Model = null
);

public sealed record ImportPreviewCardDto(
    string Title,
    string ModuleType,
    string? SuggestedDeckId,
    string? SuggestedDeckName,
    List<string> Tags,
    JsonElement Payload,
    int DifficultyHint = 3
);

public sealed record ImportCommitItem(
    string Title,
    string? ModuleType,
    string? DeckId,
    string? SuggestedDeckName,
    List<string>? Tags,
    JsonElement Payload,
    int DifficultyHint = 3
);

public sealed record ImportCommitRequest(
    string? DefaultDeckId,
    bool AutoCreateDecks,
    List<ImportCommitItem> Items
);

public static class ImportEndpoints
{
    private const long MaxUploadBytes = 2 * 1024 * 1024; // 2 MB
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".md", ".markdown", ".txt", ".csv", ".json"
    };

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    public static void MapImportEndpoints(this RouteGroupBuilder api)
    {
        // Background async job endpoints (return 202 immediately)
        api.MapPost("/import/jobs/upload", async (
            HttpRequest httpRequest,
            ImportJobService jobService,
            CancellationToken ct) =>
        {
            if (!httpRequest.HasFormContentType)
                return Results.BadRequest(new { error = "请使用 multipart/form-data 上传文件。" });

            var form = await httpRequest.ReadFormAsync(ct);
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new { error = "未接收到有效文件或文件内容为空。" });

            if (file.Length > MaxUploadBytes)
                return Results.BadRequest(new { error = "文件大小超过 2 MB 上限，请拆分后上传。" });

            var fileName = Path.GetFileName(file.FileName);
            var ext = Path.GetExtension(fileName);
            if (!string.IsNullOrEmpty(ext) && !AllowedExtensions.Contains(ext))
                return Results.BadRequest(new { error = $"不支持的文件格式：{ext}（仅支持 .md / .markdown / .txt / .csv / .json）。" });

            string content;
            await using (var stream = file.OpenReadStream())
            using (var reader = new StreamReader(stream, Encoding.UTF8, detectEncodingFromByteOrderMarks: true))
            {
                content = (await reader.ReadToEndAsync(ct)).TrimStart('\uFEFF').Trim();
            }

            if (string.IsNullOrWhiteSpace(content))
                return Results.BadRequest(new { error = "文件内容为空。" });

            var format = ext.ToLowerInvariant() switch
            {
                ".csv" => "csv",
                ".json" => "json",
                _ => "markdown"
            };

            var deckId = form.TryGetValue("deckId", out var dVal) ? dVal.ToString().Trim() : null;
            if (string.IsNullOrWhiteSpace(deckId)) deckId = null;

            var useAiSplit = !form.TryGetValue("useAiSplit", out var aiVal)
                || !bool.TryParse(aiVal.ToString(), out var parsedAi)
                || parsedAi;

            var autoDetect = form.TryGetValue("autoDetectModule", out var autoVal) && bool.TryParse(autoVal.ToString(), out var parsedAuto)
                ? parsedAuto
                : string.IsNullOrWhiteSpace(deckId);

            var provider = form.TryGetValue("provider", out var pVal) ? pVal.ToString().Trim() : null;
            var model = form.TryGetValue("model", out var mVal) ? mVal.ToString().Trim() : null;

            var summary = await jobService.StartJobAsync(
                new StartImportJobInput(deckId, format, content, useAiSplit, autoDetect, fileName, provider, model), ct);

            return Results.Accepted($"/api/import/jobs/{summary.JobId}", summary);
        }).DisableAntiforgery();

        api.MapPost("/import/jobs/text", async (
            ImportPreviewRequest req,
            ImportJobService jobService,
            CancellationToken ct) =>
        {
            var content = (req.Content ?? string.Empty).TrimStart('\uFEFF').Trim();
            if (string.IsNullOrWhiteSpace(content))
                return Results.BadRequest(new { error = "导入内容不能为空。" });

            var autoDetect = req.AutoDetectModule || string.IsNullOrWhiteSpace(req.DeckId);
            var summary = await jobService.StartJobAsync(
                new StartImportJobInput(req.DeckId, req.Format, content, req.UseAiSplit, autoDetect, req.FileName, req.Provider, req.Model), ct);

            return Results.Accepted($"/api/import/jobs/{summary.JobId}", summary);
        });

        api.MapGet("/import/jobs", (ImportJobService jobService) => Results.Ok(jobService.ListJobs()));

        api.MapGet("/import/jobs/{jobId}", (string jobId, ImportJobService jobService) =>
        {
            var detail = jobService.GetJob(jobId);
            return detail is null ? Results.NotFound(new { error = "解析任务不存在或已过期。" }) : Results.Ok(detail);
        });

        api.MapPost("/import/jobs/{jobId}/cancel", (string jobId, ImportJobService jobService) =>
        {
            var ok = jobService.CancelJob(jobId);
            return ok ? Results.Ok(new { cancelled = true }) : Results.NotFound(new { error = "任务不存在或已结束。" });
        });

        api.MapPost("/import/upload-preview", async (
            HttpRequest httpRequest,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            CancellationToken ct) =>
        {
            if (!httpRequest.HasFormContentType)
                return Results.BadRequest(new { error = "请使用 multipart/form-data 上传文件。" });

            var form = await httpRequest.ReadFormAsync(ct);
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new { error = "未接收到有效文件或文件内容为空。" });

            if (file.Length > MaxUploadBytes)
                return Results.BadRequest(new { error = "文件大小超过 2 MB 上限，请拆分后上传。" });

            var fileName = Path.GetFileName(file.FileName);
            var ext = Path.GetExtension(fileName);
            if (!string.IsNullOrEmpty(ext) && !AllowedExtensions.Contains(ext))
                return Results.BadRequest(new { error = $"不支持的文件格式：{ext}（仅支持 .md / .markdown / .txt / .csv / .json）。" });

            string content;
            await using (var stream = file.OpenReadStream())
            using (var reader = new StreamReader(stream, Encoding.UTF8, detectEncodingFromByteOrderMarks: true))
            {
                content = (await reader.ReadToEndAsync(ct)).TrimStart('\uFEFF').Trim();
            }

            if (string.IsNullOrWhiteSpace(content))
                return Results.BadRequest(new { error = "文件内容为空。" });

            var format = ext.ToLowerInvariant() switch
            {
                ".csv" => "csv",
                ".json" => "json",
                _ => "markdown"
            };

            var deckId = form.TryGetValue("deckId", out var dVal) ? dVal.ToString().Trim() : null;
            if (string.IsNullOrWhiteSpace(deckId)) deckId = null;

            var useAiSplit = !form.TryGetValue("useAiSplit", out var aiVal)
                || !bool.TryParse(aiVal.ToString(), out var parsedAi)
                || parsedAi;

            var autoDetect = form.TryGetValue("autoDetectModule", out var autoVal) && bool.TryParse(autoVal.ToString(), out var parsedAuto)
                ? parsedAuto
                : string.IsNullOrWhiteSpace(deckId);

            return await BuildPreviewResponseAsync(
                new ImportPreviewRequest(deckId, format, content, useAiSplit, autoDetect, fileName),
                db, registry, aiRouter, ct);
        }).DisableAntiforgery();

        api.MapPost("/import/preview", async (
            ImportPreviewRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            CancellationToken ct) =>
        {
            return await BuildPreviewResponseAsync(req, db, registry, aiRouter, ct);
        });

        api.MapPost("/import/commit", async (
            ImportCommitRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            CancellationToken ct) =>
        {
            if (req.Items is null || req.Items.Count == 0)
                return Results.BadRequest(new { error = "没有可入库的知识点条目。" });

            var allDecks = await db.Decks.ToListAsync(ct);
            var decksById = allDecks.ToDictionary(d => d.Id, StringComparer.Ordinal);
            var createdDecks = new List<object>();
            var autoDeckCache = new Dictionary<string, Deck>(StringComparer.OrdinalIgnoreCase);

            var now = DateTimeOffset.UtcNow;
            var imported = 0;
            var errors = new List<string>();

            foreach (var rawItem in req.Items)
            {
                try
                {
                    var modType = ResolveModuleType(rawItem.ModuleType, registry);
                    var targetDeck = await ResolveTargetDeckAsync(
                        rawItem, modType, req.DefaultDeckId, req.AutoCreateDecks,
                        allDecks, decksById, autoDeckCache, createdDecks, db, now, ct);

                    if (targetDeck is null)
                    {
                        errors.Add($"{rawItem.Title}: 未找到可用的目标卡组，且未启用自动创建卡组。");
                        continue;
                    }

                    // Align moduleType with resolved deck if user chose a specific existing deck
                    var finalModType = decksById.ContainsKey(targetDeck.Id) ? targetDeck.ModuleType : modType;
                    var module = registry.Get(finalModType);

                    string normalizedPayload;
                    try
                    {
                        normalizedPayload = module.NormalizeImportPayload(rawItem.Payload.GetRawText());
                    }
                    catch
                    {
                        // Safe fallback so minor missing optional fields never drop good cards
                        normalizedPayload = rawItem.Payload.GetRawText();
                    }

                    var item = new KnowledgeItem
                    {
                        Id = Guid.NewGuid().ToString("N"),
                        DeckId = targetDeck.Id,
                        ModuleType = finalModType,
                        Title = string.IsNullOrWhiteSpace(rawItem.Title) ? "未命名知识点" : rawItem.Title.Trim(),
                        TagsJson = JsonSerializer.Serialize(rawItem.Tags ?? []),
                        PayloadJson = normalizedPayload,
                        DifficultyHint = Math.Clamp(rawItem.DifficultyHint, 1, 5),
                        SourceRef = "import",
                        CreatedAt = now,
                        UpdatedAt = now
                    };

                    var initial = FsrsScheduler.CreateInitial(now);
                    item.MemoryState = new MemoryState
                    {
                        ItemId = item.Id,
                        State = initial.State,
                        Stability = initial.Stability,
                        Difficulty = initial.Difficulty,
                        ElapsedDays = initial.ElapsedDays,
                        ScheduledDays = initial.ScheduledDays,
                        Reps = initial.Reps,
                        Lapses = initial.Lapses,
                        LastReviewAt = initial.LastReviewAt,
                        DueAt = initial.DueAt
                    };

                    db.KnowledgeItems.Add(item);
                    imported++;
                }
                catch (Exception ex)
                {
                    errors.Add($"{rawItem.Title}: {ex.Message}");
                }
            }

            if (imported > 0 || createdDecks.Count > 0)
                await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                imported,
                failed = errors.Count,
                createdDecks,
                errors
            });
        });
    }

    private static async Task<IResult> BuildPreviewResponseAsync(
        ImportPreviewRequest req,
        DTeacherDbContext db,
        ModuleRegistry registry,
        IAiRouter aiRouter,
        CancellationToken ct)
    {
        var content = (req.Content ?? string.Empty).TrimStart('\uFEFF').Trim();
        if (string.IsNullOrWhiteSpace(content))
            return Results.BadRequest(new { error = "导入内容不能为空。" });

        var format = (req.Format ?? "markdown").Trim().ToLowerInvariant();
        if (format == "text") format = "markdown";

        var allDecks = await db.Decks
            .AsNoTracking()
            .OrderBy(d => d.CreatedAt)
            .ToListAsync(ct);

        Deck? targetDeck = null;
        if (!string.IsNullOrWhiteSpace(req.DeckId))
        {
            targetDeck = allDecks.FirstOrDefault(d => d.Id == req.DeckId);
            if (targetDeck is null)
                return Results.BadRequest(new { error = "指定的目标卡组不存在。" });
        }

        var autoDetect = req.AutoDetectModule || targetDeck is null;
        var chunks = format == "markdown"
            ? MarkdownChunker.Split(content, maxCharsPerChunk: 3500)
            : [content];

        var warning = (string?)null;

        if (req.UseAiSplit)
        {
            if (!aiRouter.IsConfigured)
            {
                warning = "未检测到有效的 DEEPSEEK_API_KEY，已自动回退为本地规则解析。";
            }
            else
            {
                try
                {
                    var aiItems = await AiSplitChunksAsync(
                        chunks, autoDetect, targetDeck, allDecks, registry, aiRouter, ct);

                    if (aiItems.Count > 0)
                    {
                        return Results.Ok(new
                        {
                            fileName = req.FileName,
                            format,
                            usedAi = true,
                            autoDetectModule = autoDetect,
                            chunkCount = chunks.Count,
                            warning = (string?)null,
                            items = aiItems
                        });
                    }

                    warning = "DeepSeek 未提取出有效知识点，已回退为本地规则解析。";
                }
                catch (Exception ex)
                {
                    warning = $"DeepSeek 调用失败（{ex.Message}），已自动回退为本地规则解析。";
                }
            }
        }

        // Local deterministic fallback parser
        var fallbackModuleType = targetDeck?.ModuleType ?? "custom_generic";
        try
        {
            var localItems = format switch
            {
                "json" => ParseJsonItems(content, fallbackModuleType, targetDeck),
                "csv" => ParseCsvItems(content, fallbackModuleType, targetDeck),
                _ => ParseMarkdownItems(content, fallbackModuleType, targetDeck)
            };

            return Results.Ok(new
            {
                fileName = req.FileName,
                format,
                usedAi = false,
                autoDetectModule = autoDetect,
                chunkCount = chunks.Count,
                warning,
                items = localItems
            });
        }
        catch (Exception ex)
        {
            return Results.BadRequest(new { error = $"解析失败：{ex.Message}" });
        }
    }

    private static async Task<List<ImportPreviewCardDto>> AiSplitChunksAsync(
        IReadOnlyList<string> chunks,
        bool autoDetect,
        Deck? targetDeck,
        IReadOnlyList<Deck> allDecks,
        ModuleRegistry registry,
        IAiRouter aiRouter,
        CancellationToken ct)
    {
        var allExtracted = new List<ImportPreviewCardDto>();
        var seenTitles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var deckSummary = allDecks.Count > 0
            ? string.Join("\n", allDecks.Select(d => $"- id: \"{d.Id}\", name: \"{d.Name}\", moduleType: \"{d.ModuleType}\""))
            : "（暂无现有卡组）";

        var moduleSchemas = autoDetect
            ? string.Join("\n\n", registry.All.Select(m =>
                $"### {m.ModuleType}（{m.DisplayName}）\n{m.Description}\nSchema:\n{m.GetPayloadSchemaJson()}"))
            : registry.Get(targetDeck!.ModuleType).GetPayloadSchemaJson();

        for (var i = 0; i < chunks.Count; i++)
        {
            var chunk = chunks[i];
            var sysPrompt = autoDetect
                ? BuildAutoDetectSystemPrompt(moduleSchemas, deckSummary)
                : BuildTargetedSystemPrompt(registry.Get(targetDeck!.ModuleType), targetDeck, moduleSchemas);

            var userPrompt = chunks.Count > 1
                ? $"【文档分片 {i + 1}/{chunks.Count}】请从中提取所有独立的知识点并转化为高质量题库卡片：\n\n{chunk}"
                : $"请从以下学习内容中识别所有独立的知识点，并转化为高质量题库卡片：\n\n{chunk}";

            var res = await aiRouter.CompleteJsonAsync(
                [new("system", sysPrompt), new("user", userPrompt)],
                useReasoner: false,
                ct: ct,
                timeoutSeconds: 110,
                scene: "智能导入");

            if (!res.Success || string.IsNullOrWhiteSpace(res.RawJson))
                continue;

            var parsed = ParseAiResponseCards(res.RawJson, autoDetect, targetDeck, allDecks, registry);
            foreach (var card in parsed)
            {
                var key = NormalizeTitleKey(card.Title);
                if (string.IsNullOrEmpty(key) || seenTitles.Add(key))
                    allExtracted.Add(card);
            }
        }

        return allExtracted;
    }

    private static string BuildAutoDetectSystemPrompt(string allSchemas, string deckSummary)
    {
        return $$"""
        你是专业的知识工程师与“D老师学习助手”题库生成专家。
        任务：从用户上传的笔记/Markdown 文档中，自动识别并拆解出所有独立的原子知识点，自动判断每个知识点所属学科模块（moduleType），推荐归属卡组，并生成结构化的高质量题库卡片。

        可选学科模块及其 payload Schema：
        {{allSchemas}}

        用户当前已有卡组：
        {{deckSummary}}

        归类与提炼规则：
        1. 若是英语单词/术语词汇记忆，选 "vocab"，尽量补全 phonetic、pos、meaningZh、rootsAffixes、examples、synonyms、mnemonic。
        2. 若是 Java / JVM / Spring / 并发 / MySQL(偏Java面试) 八股，选 "java_qa"，必须生成 question、answerSummary、mnemonic、rubricPoints（每项含 key、description、weight）、pitfalls、followUps。
        3. 若是 C# / .NET / CLR / ASP.NET Core / EF Core / LINQ 知识点，选 "csharp_qa"，同样必须生成 question、answerSummary、mnemonic、rubricPoints、pitfalls、followUps，如有代码放入 codeSnippet。
        4. 若是数据结构与算法题/模板，选 "algorithm"，生成 name、pattern、difficulty、coreIdea、timeComplexity、spaceComplexity、edgeCases、templateCode、language。
        5. 其他任意学科（前端、网络、操作系统、设计模式、通识等），选 "custom_generic"，生成 prompt、answer、mnemonic、keyPoints、notes。
        6. 易背诵与完整性铁律（严禁违背）：
           - 严禁把答案压成一整段塞满顿号和括号的缩写长句，严禁省略原笔记中的核心原理、触发条件、关键阈值/数值、优缺点对比或典型例子。
           - answerSummary / answer 必须采用 Markdown「总-分结构」：第一行写一句核心结论/大前提；换行后用编号列表（1. 2. 3.）或分层要点展开，每条写清「**记忆锚点**：机制/原因 + 典型示例或对比」；用 **关键词** 加粗标出最关键的术语和数字（配合前端挖空背诵）。
           - mnemonic 必填一句简短顺口的记忆口诀/数字框架（如“三条件破其一：断共享、断可变、并发控”）。
           - rubricPoints / keyPoints 完整覆盖所有要点，不丢点。
        7. 若现有卡组中有同主题且同 moduleType 的卡组，填写 suggestedDeckId 为其 id；否则 suggestedDeckId 置为 null，并给出简明中文 suggestedDeckName（如 "Redis 核心面试题"、"计算机网络要点"）。
        8. 只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或解释文字，格式如下：
        {
          "items": [
            {
              "title": "精炼卡片标题",
              "moduleType": "csharp_qa",
              "suggestedDeckId": null,
              "suggestedDeckName": "建议卡组名称",
              "tags": ["标签1", "标签2"],
              "difficultyHint": 3,
              "payload": { "key": "value" }
            }
          ]
        }
        """;
    }

    private static string BuildTargetedSystemPrompt(ILearningModule module, Deck targetDeck, string schema)
    {
        return $$"""
        你是专业的知识工程师与“D老师学习助手”题库生成专家。
        任务：将用户上传的文档拆解为适合“{{module.DisplayName}}”（moduleType: "{{module.ModuleType}}"）的原子知识卡片，目标卡组为“{{targetDeck.Name}}”。

        每个卡片的 payload 必须严格符合以下 Schema：
        {{schema}}

        要求：
        - 尽量拆解细粒度、可独立抽查的知识点，不要把整篇文档塞进一张卡。
        - 严禁过度精简或省略原笔记中的核心原理、触发条件、关键阈值/数值、优缺点对比或典型例子，严禁把答案压成一整段塞满顿号和括号的缩写长句。
        - answerSummary / answer 必须采用 Markdown「总-分结构」：第一行写一句核心结论/大前提，换行后用编号列表（1. 2. 3.）逐条写清「**记忆锚点**：机制/原因 + 典型示例或对比」，并用 **关键词** 加粗核心术语和数字。
        - 对于 qa 与 generic 模块，mnemonic 必填一句简短顺口的记忆口诀/数字框架；rubricPoints / keyPoints 完整覆盖所有要点，不丢点。
        - 对于 qa 模块，务必提炼 rubricPoints（含 key、description、weight）、pitfalls 与 followUps。
        - 对于 algorithm 模块，务必补全 timeComplexity、spaceComplexity、edgeCases 与 templateCode，coreIdea 也按分步骤 + **关键词** 加粗整理。
        - 只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或多余文字，格式如下：
        {
          "items": [
            {
              "title": "精炼卡片标题",
              "tags": ["标签1", "标签2"],
              "difficultyHint": 3,
              "payload": { "key": "value" }
            }
          ]
        }
        """;
    }

    internal static List<ImportPreviewCardDto> ParseAiResponseCards(
        string rawJson,
        bool autoDetect,
        Deck? targetDeck,
        IReadOnlyList<Deck> allDecks,
        ModuleRegistry registry)
    {
        var result = new List<ImportPreviewCardDto>();
        using var doc = JsonDocument.Parse(rawJson);
        if (!doc.RootElement.TryGetProperty("items", out var arr) || arr.ValueKind != JsonValueKind.Array)
            return result;

        foreach (var el in arr.EnumerateArray())
        {
            if (el.ValueKind != JsonValueKind.Object) continue;

            var payload = el.TryGetProperty("payload", out var p) && p.ValueKind == JsonValueKind.Object
                ? p.Clone()
                : el.Clone();

            var rawModType = autoDetect
                ? (el.TryGetProperty("moduleType", out var mt) ? mt.GetString() : null)
                : targetDeck?.ModuleType;
            var modType = ResolveModuleType(rawModType, registry);

            var title = el.TryGetProperty("title", out var t) ? t.GetString()?.Trim() ?? "" : "";
            if (string.IsNullOrWhiteSpace(title))
                title = GuessTitleFromPayload(payload);
            if (string.IsNullOrWhiteSpace(title)) continue;

            var tags = el.TryGetProperty("tags", out var tg) && tg.ValueKind == JsonValueKind.Array
                ? tg.EnumerateArray()
                    .Where(x => x.ValueKind == JsonValueKind.String)
                    .Select(x => x.GetString()?.Trim() ?? "")
                    .Where(x => x.Length > 0)
                    .ToList()
                : [];

            var difficulty = el.TryGetProperty("difficultyHint", out var d) && d.TryGetInt32(out var dv)
                ? Math.Clamp(dv, 1, 5)
                : 3;

            string? suggestedDeckId = null;
            string? suggestedDeckName = null;

            if (!autoDetect && targetDeck is not null)
            {
                suggestedDeckId = targetDeck.Id;
                suggestedDeckName = targetDeck.Name;
            }
            else
            {
                var rawSuggestedId = el.TryGetProperty("suggestedDeckId", out var sdi) && sdi.ValueKind == JsonValueKind.String
                    ? sdi.GetString()?.Trim()
                    : null;
                var rawSuggestedName = el.TryGetProperty("suggestedDeckName", out var sdn) && sdn.ValueKind == JsonValueKind.String
                    ? sdn.GetString()?.Trim()
                    : null;

                var matched = !string.IsNullOrWhiteSpace(rawSuggestedId)
                    ? allDecks.FirstOrDefault(dk => dk.Id == rawSuggestedId && dk.ModuleType.Equals(modType, StringComparison.OrdinalIgnoreCase))
                    : null;

                if (matched is not null)
                {
                    suggestedDeckId = matched.Id;
                    suggestedDeckName = matched.Name;
                }
                else
                {
                    suggestedDeckName = !string.IsNullOrWhiteSpace(rawSuggestedName)
                        ? rawSuggestedName
                        : DefaultDeckNameForModule(modType, registry);

                    var byName = allDecks.FirstOrDefault(dk =>
                        dk.ModuleType.Equals(modType, StringComparison.OrdinalIgnoreCase) &&
                        dk.Name.Equals(suggestedDeckName, StringComparison.OrdinalIgnoreCase));
                    if (byName is not null)
                        suggestedDeckId = byName.Id;
                }
            }

            result.Add(new ImportPreviewCardDto(title, modType, suggestedDeckId, suggestedDeckName, tags, payload, difficulty));
        }

        return result;
    }

    internal static List<ImportPreviewCardDto> ParseJsonItems(string content, string moduleType, Deck? targetDeck)
    {
        using var doc = JsonDocument.Parse(content);
        var arr = doc.RootElement.ValueKind == JsonValueKind.Array
            ? doc.RootElement.EnumerateArray().ToList()
            : [doc.RootElement];

        var result = new List<ImportPreviewCardDto>();
        foreach (var el in arr)
        {
            if (el.ValueKind != JsonValueKind.Object) continue;
            var title = el.TryGetProperty("title", out var t) && t.ValueKind == JsonValueKind.String
                ? t.GetString()?.Trim() ?? ""
                : "";
            var tags = el.TryGetProperty("tags", out var tg) && tg.ValueKind == JsonValueKind.Array
                ? tg.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0).ToList()
                : [];
            var payload = el.TryGetProperty("payload", out var p) ? p.Clone() : el.Clone();
            if (string.IsNullOrWhiteSpace(title))
                title = GuessTitleFromPayload(payload);

            result.Add(new ImportPreviewCardDto(
                title.Trim(), moduleType, targetDeck?.Id, targetDeck?.Name, tags, payload, 3));
        }
        return result;
    }

    private static string[] ParseCsvLine(string line)
    {
        var fields = new List<string>();
        var current = new System.Text.StringBuilder();
        var inQuotes = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (c == '"')
            {
                if (inQuotes && i + 1 < line.Length && line[i + 1] == '"')
                {
                    current.Append('"');
                    i++;
                }
                else
                {
                    inQuotes = !inQuotes;
                }
            }
            else if (c == ',' && !inQuotes)
            {
                fields.Add(current.ToString().Trim());
                current.Clear();
            }
            else
            {
                current.Append(c);
            }
        }
        fields.Add(current.ToString().Trim());
        return fields.ToArray();
    }

    internal static List<ImportPreviewCardDto> ParseCsvItems(string content, string moduleType, Deck? targetDeck)
    {
        var lines = content.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var result = new List<ImportPreviewCardDto>();

        foreach (var line in lines)
        {
            var cols = ParseCsvLine(line);
            if (cols.Length < 2) continue;
            if (cols[0].Equals("word", StringComparison.OrdinalIgnoreCase) ||
                cols[0].Equals("question", StringComparison.OrdinalIgnoreCase) ||
                cols[0].Equals("title", StringComparison.OrdinalIgnoreCase))
                continue;

            object payloadObj = moduleType switch
            {
                "vocab" => new
                {
                    word = cols[0],
                    meaningZh = cols[1],
                    pos = cols.Length > 2 ? cols[2] : "",
                    phonetic = cols.Length > 3 ? cols[3] : "",
                    examples = cols.Length > 4 && cols[4].Length > 0 ? new[] { cols[4] } : Array.Empty<string>()
                },
                "java_qa" or "csharp_qa" => new
                {
                    question = cols[0],
                    answerSummary = cols[1],
                    rubricPoints = Array.Empty<object>(),
                    pitfalls = Array.Empty<string>(),
                    followUps = Array.Empty<string>()
                },
                _ => new
                {
                    prompt = cols[0],
                    answer = cols[1],
                    keyPoints = cols.Length > 2 && cols[2].Length > 0 ? cols[2].Split(';', StringSplitOptions.TrimEntries) : Array.Empty<string>()
                }
            };

            var payload = JsonSerializer.SerializeToElement(payloadObj, JsonOpts);
            result.Add(new ImportPreviewCardDto(cols[0], moduleType, targetDeck?.Id, targetDeck?.Name, [], payload, 3));
        }
        return result;
    }

    internal static List<ImportPreviewCardDto> ParseMarkdownItems(string content, string moduleType, Deck? targetDeck)
    {
        var normalized = content.Replace("\r\n", "\n");
        var blocks = System.Text.RegularExpressions.Regex.Split(normalized, @"(?m)^#{1,3}\s+");
        var result = new List<ImportPreviewCardDto>();

        foreach (var raw in blocks)
        {
            var block = raw.TrimStart('#', ' ').Trim();
            if (string.IsNullOrWhiteSpace(block)) continue;
            var nl = block.IndexOf('\n');
            if (nl < 0) continue;

            var heading = block[..nl].Trim();
            var body = block[(nl + 1)..].Trim();
            if (string.IsNullOrWhiteSpace(heading) || string.IsNullOrWhiteSpace(body)) continue;

            object payloadObj = moduleType switch
            {
                "vocab" => new { word = heading, meaningZh = body, examples = Array.Empty<string>() },
                "java_qa" or "csharp_qa" => new
                {
                    question = heading,
                    answerSummary = body,
                    rubricPoints = Array.Empty<object>(),
                    pitfalls = Array.Empty<string>(),
                    followUps = Array.Empty<string>()
                },
                _ => new { prompt = heading, answer = body, keyPoints = Array.Empty<string>() }
            };

            var payload = JsonSerializer.SerializeToElement(payloadObj, JsonOpts);
            result.Add(new ImportPreviewCardDto(heading, moduleType, targetDeck?.Id, targetDeck?.Name, [], payload, 3));
        }

        return result;
    }

    private static async Task<Deck?> ResolveTargetDeckAsync(
        ImportCommitItem rawItem,
        string modType,
        string? defaultDeckId,
        bool autoCreateDecks,
        List<Deck> allDecks,
        Dictionary<string, Deck> decksById,
        Dictionary<string, Deck> autoDeckCache,
        List<object> createdDecks,
        DTeacherDbContext db,
        DateTimeOffset now,
        CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(rawItem.DeckId) && decksById.TryGetValue(rawItem.DeckId, out var explicitDeck))
            return explicitDeck;

        if (!string.IsNullOrWhiteSpace(defaultDeckId) && decksById.TryGetValue(defaultDeckId, out var defDeck))
            return defDeck;

        var suggestedName = string.IsNullOrWhiteSpace(rawItem.SuggestedDeckName)
            ? null
            : rawItem.SuggestedDeckName.Trim();

        if (suggestedName is not null)
        {
            var existingByName = allDecks.FirstOrDefault(d =>
                d.ModuleType.Equals(modType, StringComparison.OrdinalIgnoreCase) &&
                d.Name.Equals(suggestedName, StringComparison.OrdinalIgnoreCase));
            if (existingByName is not null)
                return existingByName;

            var cacheKey = $"{modType}::{suggestedName}";
            if (autoDeckCache.TryGetValue(cacheKey, out var cachedDeck))
                return cachedDeck;

            if (autoCreateDecks)
            {
                var newDeck = new Deck
                {
                    Id = Guid.NewGuid().ToString("N"),
                    Name = suggestedName,
                    Description = "由 AI 智能导入自动创建",
                    ModuleType = modType,
                    DailyNewLimit = 20,
                    TargetRetention = 0.9,
                    CreatedAt = now,
                    UpdatedAt = now
                };
                db.Decks.Add(newDeck);
                allDecks.Add(newDeck);
                decksById[newDeck.Id] = newDeck;
                autoDeckCache[cacheKey] = newDeck;
                createdDecks.Add(new { id = newDeck.Id, name = newDeck.Name, moduleType = newDeck.ModuleType });
                return newDeck;
            }
        }

        // Fallback to first existing deck matching moduleType
        return allDecks.FirstOrDefault(d => d.ModuleType.Equals(modType, StringComparison.OrdinalIgnoreCase))
            ?? allDecks.FirstOrDefault();
    }

    private static string ResolveModuleType(string? raw, ModuleRegistry registry)
    {
        if (!string.IsNullOrWhiteSpace(raw) && registry.TryGet(raw.Trim(), out var mod) && mod is not null)
            return mod.ModuleType;
        return "custom_generic";
    }

    private static string DefaultDeckNameForModule(string modType, ModuleRegistry registry)
    {
        var mod = registry.Get(modType);
        return $"{mod.DisplayName}（导入）";
    }

    private static string GuessTitleFromPayload(JsonElement payload)
    {
        if (payload.ValueKind != JsonValueKind.Object) return string.Empty;
        if (payload.TryGetProperty("word", out var w) && w.ValueKind == JsonValueKind.String) return w.GetString() ?? "";
        if (payload.TryGetProperty("question", out var q) && q.ValueKind == JsonValueKind.String) return q.GetString() ?? "";
        if (payload.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String) return n.GetString() ?? "";
        if (payload.TryGetProperty("prompt", out var pr) && pr.ValueKind == JsonValueKind.String) return pr.GetString() ?? "";
        return string.Empty;
    }

    internal static string NormalizeTitleKey(string title) =>
        new string(title.Trim().ToLowerInvariant().Where(c => !char.IsWhiteSpace(c)).ToArray());
}
