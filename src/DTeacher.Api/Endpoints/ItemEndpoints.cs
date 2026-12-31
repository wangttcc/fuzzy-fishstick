using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public sealed record CreateItemRequest(
    string DeckId,
    string Title,
    string? ModuleType,
    List<string>? Tags,
    JsonElement Payload,
    int DifficultyHint = 3,
    string? SourceRef = null
);

public sealed record UpdateItemRequest(
    string? Title,
    List<string>? Tags,
    JsonElement? Payload,
    int? DifficultyHint,
    string? SourceRef
);

public sealed record QuickReviewRequest(
    int FinalRating,
    int DurationMs = 0
);

public static class ItemEndpoints
{
    public static void MapItemEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/items", async (
            DTeacherDbContext db,
            string? deckId,
            string? moduleType,
            string? tag,
            string? keyword,
            int page = 1,
            int pageSize = 50,
            CancellationToken ct = default) =>
        {
            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 1, 200);

            var query = db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .AsQueryable();

            if (!string.IsNullOrWhiteSpace(deckId))
                query = query.Where(i => i.DeckId == deckId);
            if (!string.IsNullOrWhiteSpace(moduleType))
                query = query.Where(i => i.ModuleType == moduleType);
            if (!string.IsNullOrWhiteSpace(keyword))
            {
                var kw = keyword.Trim();
                query = query.Where(i => i.Title.Contains(kw) || i.PayloadJson.Contains(kw));
            }

            int total;
            List<KnowledgeItem> items;
            if (!string.IsNullOrWhiteSpace(tag))
            {
                var tg = tag.Trim();
                var allMatching = await query
                    .OrderByDescending(i => i.UpdatedAt)
                    .ToListAsync(ct);
                var filtered = allMatching
                    .Where(i => (ParseJson<List<string>>(i.TagsJson) ?? []).Any(t => string.Equals(t.Trim(), tg, StringComparison.OrdinalIgnoreCase)))
                    .ToList();
                total = filtered.Count;
                items = filtered.Skip((page - 1) * pageSize).Take(pageSize).ToList();
            }
            else
            {
                total = await query.CountAsync(ct);
                items = await query
                    .OrderByDescending(i => i.UpdatedAt)
                    .Skip((page - 1) * pageSize)
                    .Take(pageSize)
                    .ToListAsync(ct);
            }

            var dtoList = items.Select(ToItemDto);
            return Results.Ok(new { total, page, pageSize, items = dtoList });
        });

        api.MapGet("/items/{id}", async (string id, DTeacherDbContext db, CancellationToken ct) =>
        {
            var item = await db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .FirstOrDefaultAsync(i => i.Id == id, ct);

            return item is null
                ? Results.NotFound(new { error = "知识点不存在。" })
                : Results.Ok(ToItemDto(item));
        });

        api.MapPost("/items", async (
            CreateItemRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            CancellationToken ct) =>
        {
            var deck = await db.Decks.FindAsync([req.DeckId], ct);
            if (deck is null) return Results.BadRequest(new { error = "目标卡组不存在。" });

            var modType = string.IsNullOrWhiteSpace(req.ModuleType) ? deck.ModuleType : req.ModuleType.Trim();
            if (!registry.TryGet(modType, out var module) || module is null)
                return Results.BadRequest(new { error = $"未知的学科模块：{modType}" });

            if (string.IsNullOrWhiteSpace(req.Title))
                return Results.BadRequest(new { error = "标题不能为空。" });

            string normalizedPayload;
            try
            {
                normalizedPayload = module.NormalizeImportPayload(req.Payload.GetRawText());
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }

            var now = DateTimeOffset.UtcNow;
            var item = new KnowledgeItem
            {
                Id = Guid.NewGuid().ToString("N"),
                DeckId = deck.Id,
                ModuleType = modType,
                Title = req.Title.Trim(),
                TagsJson = JsonSerializer.Serialize(req.Tags ?? [], ModuleJson.Options),
                PayloadJson = normalizedPayload,
                DifficultyHint = Math.Clamp(req.DifficultyHint, 1, 5),
                SourceRef = req.SourceRef,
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
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/items/{item.Id}", ToItemDto(item));
        });

        api.MapPut("/items/{id}", async (
            string id,
            UpdateItemRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            CancellationToken ct) =>
        {
            var item = await db.KnowledgeItems
                .Include(i => i.MemoryState)
                .FirstOrDefaultAsync(i => i.Id == id, ct);

            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            if (!string.IsNullOrWhiteSpace(req.Title)) item.Title = req.Title.Trim();
            if (req.Tags is not null) item.TagsJson = JsonSerializer.Serialize(req.Tags, ModuleJson.Options);
            if (req.DifficultyHint.HasValue) item.DifficultyHint = Math.Clamp(req.DifficultyHint.Value, 1, 5);
            if (req.SourceRef is not null) item.SourceRef = req.SourceRef;

            if (req.Payload.HasValue)
            {
                var module = registry.Get(item.ModuleType);
                try
                {
                    item.PayloadJson = module.NormalizeImportPayload(req.Payload.Value.GetRawText());
                }
                catch (Exception ex)
                {
                    return Results.BadRequest(new { error = ex.Message });
                }
            }

            item.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToItemDto(item));
        });

        api.MapDelete("/items/{id}", async (string id, DTeacherDbContext db, CancellationToken ct) =>
        {
            var item = await db.KnowledgeItems.FindAsync([id], ct);
            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            db.KnowledgeItems.Remove(item);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        api.MapPost("/items/{id}/optimize-memory", async (
            string id,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            CancellationToken ct) =>
        {
            if (!aiRouter.IsConfigured)
                return Results.BadRequest(new { error = "未配置 DeepSeek API Key，请先在设置页填写后再使用 AI 优化。" });

            var item = await db.KnowledgeItems
                .Include(i => i.MemoryState)
                .FirstOrDefaultAsync(i => i.Id == id, ct);

            if (item is null)
                return Results.NotFound(new { error = "知识点不存在。" });

            var module = registry.Get(item.ModuleType);
            var (systemPrompt, userPrompt) = BuildOptimizeMemoryPrompts(item.ModuleType, item.Title, item.PayloadJson);

            var aiResult = await aiRouter.CompleteJsonAsync(
                [new("system", systemPrompt), new("user", userPrompt)],
                useReasoner: false,
                ct: ct,
                timeoutSeconds: 60,
                scene: "记忆优化");

            if (!aiResult.Success || string.IsNullOrWhiteSpace(aiResult.RawJson))
            {
                var detail = string.IsNullOrWhiteSpace(aiResult.ErrorMessage) ? "AI 服务暂时不可用，请稍后重试。" : aiResult.ErrorMessage;
                return Results.Json(new { error = $"AI 优化失败：{detail}" }, statusCode: StatusCodes.Status502BadGateway);
            }

            string mergedPayloadJson;
            try
            {
                mergedPayloadJson = MergeOptimizedPayload(item.ModuleType, item.PayloadJson, aiResult.RawJson);
                mergedPayloadJson = module.NormalizeImportPayload(mergedPayloadJson);
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = $"AI 返回格式解析失败，原内容未修改：{ex.Message}" });
            }

            item.PayloadJson = mergedPayloadJson;
            item.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToItemDto(item));
        });

        api.MapPost("/items/{id}/quick-review", async (
            string id,
            QuickReviewRequest req,
            DTeacherDbContext db,
            FsrsScheduler scheduler,
            CancellationToken ct) =>
        {
            if (req.FinalRating is < 1 or > 4)
                return Results.BadRequest(new { error = "评级必须是 1~4 之间的整数。" });

            var item = await db.KnowledgeItems
                .Include(i => i.MemoryState)
                .Include(i => i.Deck)
                .FirstOrDefaultAsync(i => i.Id == id, ct);

            if (item is null)
                return Results.NotFound(new { error = "知识点不存在。" });

            var now = DateTimeOffset.UtcNow;
            var currentSnapshot = item.MemoryState is not null
                ? FsrsScheduler.FromEntity(item.MemoryState)
                : FsrsScheduler.CreateInitial(now);

            var nextSnapshot = scheduler.Review(currentSnapshot, req.FinalRating, now, item.Deck?.TargetRetention ?? 0.9);
            if (item.MemoryState is null)
            {
                item.MemoryState = new MemoryState { ItemId = item.Id };
                db.MemoryStates.Add(item.MemoryState);
            }
            FsrsScheduler.ApplyToEntity(nextSnapshot, item.MemoryState);

            var sessionId = $"quick-review-{now.ToLocalTime():yyyyMMdd}";
            var session = await db.StudySessions.FirstOrDefaultAsync(s => s.Id == sessionId, ct);
            if (session is null)
            {
                session = new StudySession
                {
                    Id = sessionId,
                    Mode = StudyMode.Review,
                    DeckId = null,
                    FilterJson = "{}",
                    QueueJson = "[]",
                    TotalCount = 0,
                    CompletedCount = 0,
                    StartedAt = now,
                    FinishedAt = now
                };
                db.StudySessions.Add(session);
            }
            session.TotalCount++;
            session.CompletedCount++;
            session.FinishedAt = now;

            var log = new ReviewLog
            {
                Id = Guid.NewGuid().ToString("N"),
                SessionId = session.Id,
                ItemId = item.Id,
                QuizType = QuizType.Flashcard,
                PromptSnapshot = string.Empty,
                UserAnswer = string.Empty,
                HintUsedCount = 0,
                EvaluationJson = "{\"isSelfEvalFallback\":true}",
                FollowupHistoryJson = "[]",
                SuggestedRating = req.FinalRating,
                FinalRating = req.FinalRating,
                DurationMs = req.DurationMs,
                ReviewedAt = now
            };
            db.ReviewLogs.Add(log);

            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                memoryState = new
                {
                    state = nextSnapshot.State.ToString(),
                    nextSnapshot.Stability,
                    nextSnapshot.Difficulty,
                    nextSnapshot.ElapsedDays,
                    nextSnapshot.ScheduledDays,
                    nextSnapshot.Reps,
                    nextSnapshot.Lapses,
                    nextSnapshot.LastReviewAt,
                    nextSnapshot.DueAt
                },
                nextIntervalText = FsrsScheduler.FormatInterval(nextSnapshot.DueAt - now)
            });
        });
    }

    private static readonly JsonSerializerOptions PayloadJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = false
    };

    private static T DeserializePayloadOrDefault<T>(string json) where T : new()
    {
        if (string.IsNullOrWhiteSpace(json)) return new T();
        try
        {
            return JsonSerializer.Deserialize<T>(json, PayloadJsonOptions) ?? new T();
        }
        catch
        {
            return new T();
        }
    }

    private static string SerializePayload<T>(T value) => JsonSerializer.Serialize(value, PayloadJsonOptions);

    private static string StripJsonFences(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```")) return trimmed;

        var firstNewLine = trimmed.IndexOf('\n');
        if (firstNewLine < 0) return trimmed;
        var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
        if (lastFence <= firstNewLine) return trimmed[(firstNewLine + 1)..].Trim();
        return trimmed[(firstNewLine + 1)..lastFence].Trim();
    }

    private static string GetJsonString(JsonElement el, string name) =>
        el.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.String
            ? prop.GetString()?.Trim() ?? string.Empty
            : string.Empty;

    private static List<string> GetJsonStringList(JsonElement el, string name)
    {
        if (el.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.Array)
        {
            return prop.EnumerateArray()
                .Where(x => x.ValueKind == JsonValueKind.String)
                .Select(x => x.GetString()?.Trim() ?? string.Empty)
                .Where(x => x.Length > 0)
                .ToList();
        }
        return [];
    }

    private static (string SystemPrompt, string UserPrompt) BuildOptimizeMemoryPrompts(
        string moduleType, string title, string payloadJson)
    {
        var mod = (moduleType ?? string.Empty).ToLowerInvariant();
        if (mod is "java_qa" or "csharp_qa")
        {
            var p = DeserializePayloadOrDefault<RubricQaPayload>(payloadJson);
            var rubricText = p.RubricPoints.Count > 0
                ? string.Join("\n", p.RubricPoints.Select(r => $"- {r.Key} (权重{r.Weight}): {r.Description}"))
                : "（暂无）";
            var pitfallsText = p.Pitfalls.Count > 0 ? string.Join("；", p.Pitfalls) : "（暂无）";
            var followUpsText = p.FollowUps.Count > 0 ? string.Join("；", p.FollowUps) : "（暂无）";

            var sys = """
                你是擅长把技术面试题整理成“极易复习背诵版”的知识工程师。
                任务：将给定的问答卡片改写为**完整、不省略细节、结构清晰、一眼能记住**的易背版本。
                铁律：
                1. 绝不省略现有 answerSummary 与 rubricPoints 中的任何核心细节、数值、阈值、条件或案例；如现有内容太干瘪，适当补足“为什么/怎么做”的逻辑衔接让背诵更顺畅。
                2. 严禁把答案压成一整段塞满顿号和括号的缩写长句。
                3. answerSummary 必须使用 Markdown「总-分结构」：
                   - 第一行写一句核心结论/大前提；
                   - 换行后用编号列表（1. 2. 3.）分层展开，每条写清「**记忆锚点**：机制/原因 + 典型示例或对比」；
                   - 用 **关键词** 加粗标出最关键的术语、条件和数字（用于前端点击挖空背诵）。
                4. mnemonic 必填一句简短顺口的记忆口诀/数字框架（不超过30字）。
                5. rubricPoints 完整覆盖全部要点（保留或细化 key、description、weight）；pitfalls 列出 1~3 条常见坑。
                6. 只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或说明文字：
                {"mnemonic":"","answerSummary":"","rubricPoints":[{"key":"","description":"","weight":20}],"pitfalls":[""]}
                """;
            var user = $"""
                标题：{title}
                问题：{p.Question}
                现有参考答案：{p.AnswerSummary}
                现有得分要点：
                {rubricText}
                现有易错点：{pitfallsText}
                常见追问：{followUpsText}
                示例代码：{(string.IsNullOrWhiteSpace(p.CodeSnippet) ? "无" : p.CodeSnippet)}
                """;
            return (sys, user);
        }

        if (mod == "algorithm")
        {
            var p = DeserializePayloadOrDefault<AlgorithmPayload>(payloadJson);
            var sys = """
                你是算法面试教练。请将给定算法题的核心思路优化为分步骤、极易记忆与复述的 Markdown 版本。
                要求：
                1. 保留原有套路与复杂度信息，不省略关键不变量与边界条件。
                2. coreIdea 使用 Markdown「总-分结构」：先一句核心套路总结，再换行用编号步骤（1. 2. 3.）说明状态/指针维护与终止条件，用 **关键词** 加粗核心操作与变量。
                3. edgeCases 完整列出 2~4 条常见边界条件。
                4. 只输出严格合法 JSON 对象（无代码块）：
                {"coreIdea":"","edgeCases":[""]}
                """;
            var user = $"""
                题目：{p.Name}（{title}）
                套路：{p.Pattern}
                时间复杂度：{p.TimeComplexity} / 空间复杂度：{p.SpaceComplexity}
                现有核心思路：{p.CoreIdea}
                现有边界条件：{string.Join("；", p.EdgeCases)}
                """;
            return (sys, user);
        }

        if (mod == "vocab")
        {
            var p = DeserializePayloadOrDefault<VocabPayload>(payloadJson);
            var sys = """
                你是英语词汇记忆专家。请补全并优化该单词的助记信息，让复习时一眼记住。
                只输出严格合法 JSON 对象（无代码块）：
                {"mnemonic":"生动形象的助记法","rootsAffixes":"词根词缀拆解（如无则留空）","examples":["1~2句贴合工程或日常场景的自然例句"]}
                """;
            var user = $"""
                单词：{p.Word}（{p.Pos} {p.MeaningZh}）
                现有词根词缀：{p.RootsAffixes}
                现有助记：{p.Mnemonic}
                现有例句：{string.Join(" / ", p.Examples)}
                """;
            return (sys, user);
        }

        {
            var p = DeserializePayloadOrDefault<GenericPayload>(payloadJson);
            var kpText = p.KeyPoints.Count > 0 ? string.Join("\n", p.KeyPoints.Select(k => $"- {k}")) : "（暂无）";
            var sys = """
                你是擅长把知识卡片整理成“极易复习背诵版”的知识工程师。
                铁律：
                1. 绝不省略现有 answer 与 keyPoints 中的任何核心细节、数值、条件或例子；如原内容过于压缩，补足必要的逻辑衔接让背诵更顺畅。
                2. 严禁把答案压成一整段塞满顿号和括号的缩写长句。
                3. answer 必须使用 Markdown「总-分结构」：第一行写核心结论，换行后用编号列表（1. 2. 3.）逐条写清「**记忆锚点**：说明/原因 + 示例」，并用 **关键词** 加粗核心术语和数字（用于挖空背诵）。
                4. mnemonic 必填一句简短顺口的记忆口诀/数字框架。
                5. keyPoints 完整覆盖所有要点，不丢点；notes 保留或补充 1 句复习提醒。
                6. 只输出严格合法 JSON 对象（无代码块）：
                {"mnemonic":"","answer":"","keyPoints":[""],"notes":""}
                """;
            var user = $"""
                标题：{title}
                问题：{p.Prompt}
                现有参考答案：{p.Answer}
                现有关键要点：
                {kpText}
                现有备注：{p.Notes}
                """;
            return (sys, user);
        }
    }

    private static string MergeOptimizedPayload(string moduleType, string originalJson, string aiRawJson)
    {
        var mod = (moduleType ?? string.Empty).ToLowerInvariant();
        using var doc = JsonDocument.Parse(StripJsonFences(aiRawJson));
        var root = doc.RootElement;

        if (mod is "java_qa" or "csharp_qa")
        {
            var orig = DeserializePayloadOrDefault<RubricQaPayload>(originalJson);
            var newAnswer = GetJsonString(root, "answerSummary");
            var newMnemonic = GetJsonString(root, "mnemonic");
            var newPitfalls = GetJsonStringList(root, "pitfalls");

            var newRubrics = new List<RubricPoint>();
            if (root.TryGetProperty("rubricPoints", out var rpEl) && rpEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var r in rpEl.EnumerateArray())
                {
                    if (r.ValueKind != JsonValueKind.Object) continue;
                    var key = GetJsonString(r, "key");
                    var desc = GetJsonString(r, "description");
                    var weight = r.TryGetProperty("weight", out var w) && w.TryGetDouble(out var wv) ? wv : 1.0;
                    if (!string.IsNullOrWhiteSpace(key) || !string.IsNullOrWhiteSpace(desc))
                        newRubrics.Add(new RubricPoint(key, desc, weight));
                }
            }

            var merged = orig with
            {
                AnswerSummary = !string.IsNullOrWhiteSpace(newAnswer) ? newAnswer : orig.AnswerSummary,
                Mnemonic = !string.IsNullOrWhiteSpace(newMnemonic) ? newMnemonic : orig.Mnemonic,
                RubricPoints = newRubrics.Count > 0 ? newRubrics : orig.RubricPoints,
                Pitfalls = newPitfalls.Count > 0 ? newPitfalls : orig.Pitfalls
            };
            return SerializePayload(merged);
        }

        if (mod == "algorithm")
        {
            var orig = DeserializePayloadOrDefault<AlgorithmPayload>(originalJson);
            var newCoreIdea = GetJsonString(root, "coreIdea");
            var newEdges = GetJsonStringList(root, "edgeCases");
            var merged = orig with
            {
                CoreIdea = !string.IsNullOrWhiteSpace(newCoreIdea) ? newCoreIdea : orig.CoreIdea,
                EdgeCases = newEdges.Count > 0 ? newEdges : orig.EdgeCases
            };
            return SerializePayload(merged);
        }

        if (mod == "vocab")
        {
            var orig = DeserializePayloadOrDefault<VocabPayload>(originalJson);
            var newMnemonic = GetJsonString(root, "mnemonic");
            var newRoots = GetJsonString(root, "rootsAffixes");
            var newExamples = GetJsonStringList(root, "examples");
            var merged = orig with
            {
                Mnemonic = !string.IsNullOrWhiteSpace(newMnemonic) ? newMnemonic : orig.Mnemonic,
                RootsAffixes = !string.IsNullOrWhiteSpace(newRoots) ? newRoots : orig.RootsAffixes,
                Examples = newExamples.Count > 0 ? newExamples : orig.Examples
            };
            return SerializePayload(merged);
        }

        {
            var orig = DeserializePayloadOrDefault<GenericPayload>(originalJson);
            var newAnswer = GetJsonString(root, "answer");
            var newMnemonic = GetJsonString(root, "mnemonic");
            var newKeyPoints = GetJsonStringList(root, "keyPoints");
            var newNotes = GetJsonString(root, "notes");
            var merged = orig with
            {
                Answer = !string.IsNullOrWhiteSpace(newAnswer) ? newAnswer : orig.Answer,
                Mnemonic = !string.IsNullOrWhiteSpace(newMnemonic) ? newMnemonic : orig.Mnemonic,
                KeyPoints = newKeyPoints.Count > 0 ? newKeyPoints : orig.KeyPoints,
                Notes = !string.IsNullOrWhiteSpace(newNotes) ? newNotes : orig.Notes
            };
            return SerializePayload(merged);
        }
    }

    internal static object ToItemDto(KnowledgeItem i) => new
    {
        i.Id,
        i.DeckId,
        i.ModuleType,
        i.Title,
        tags = ParseJson<List<string>>(i.TagsJson) ?? [],
        payload = ParseJson<JsonElement>(i.PayloadJson),
        i.DifficultyHint,
        i.SourceRef,
        i.CreatedAt,
        i.UpdatedAt,
        memoryState = i.MemoryState is null
            ? null
            : new
            {
                state = i.MemoryState.State.ToString(),
                i.MemoryState.Stability,
                i.MemoryState.Difficulty,
                i.MemoryState.ElapsedDays,
                i.MemoryState.ScheduledDays,
                i.MemoryState.Reps,
                i.MemoryState.Lapses,
                i.MemoryState.LastReviewAt,
                i.MemoryState.DueAt
            }
    };

    private static T? ParseJson<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json);
        }
        catch
        {
            return default;
        }
    }
}
