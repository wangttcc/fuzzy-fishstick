using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json;
using DTeacher.Api.Endpoints;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Services;

public sealed record StartImportJobInput(
    string? DeckId,
    string Format,
    string Content,
    bool UseAiSplit,
    bool AutoDetectModule,
    string? FileName,
    string? Provider,
    string? Model
);

public sealed record ImportJobSummaryDto(
    string JobId,
    string? FileName,
    string Format,
    string Status,
    bool AutoDetectModule,
    bool UseAiSplit,
    bool UsedAi,
    string? UsedProvider,
    string? UsedModel,
    int TotalChunks,
    int CompletedChunks,
    int ItemCount,
    long ElapsedMs,
    string? Warning,
    string? Error,
    DateTimeOffset CreatedAt,
    DateTimeOffset? FinishedAt
);

public sealed record ImportJobDetailDto(
    string JobId,
    string? FileName,
    string Format,
    string Status,
    bool AutoDetectModule,
    bool UseAiSplit,
    bool UsedAi,
    string? UsedProvider,
    string? UsedModel,
    int TotalChunks,
    int CompletedChunks,
    int ItemCount,
    long ElapsedMs,
    string? Warning,
    string? Error,
    DateTimeOffset CreatedAt,
    DateTimeOffset? FinishedAt,
    IReadOnlyList<ImportPreviewCardDto> Items
);

public sealed class ImportJobService(
    IServiceScopeFactory scopeFactory,
    ModuleRegistry registry,
    IDeepSeekConfigService deepSeekConfig,
    IAiRouter deepSeekRouter,
    ILogger<ImportJobService> logger)
{
    private const int MaxJobsRetained = 20;
    private const int MaxConcurrency = 4;

    private sealed class ImportJobRecord
    {
        public required string JobId { get; init; }
        public string? FileName { get; init; }
        public required string Format { get; init; }
        public required bool AutoDetectModule { get; init; }
        public required bool UseAiSplit { get; init; }
        public required DateTimeOffset CreatedAt { get; init; }
        public required CancellationTokenSource Cts { get; init; }
        public Stopwatch Stopwatch { get; } = Stopwatch.StartNew();

        public object Gate { get; } = new();
        public string Status { get; set; } = "running"; // running | completed | failed | cancelled
        public bool UsedAi { get; set; }
        public string? UsedProvider { get; set; }
        public string? UsedModel { get; set; }
        public int TotalChunks { get; set; }
        public int CompletedChunks { get; set; }
        public string? Warning { get; set; }
        public string? Error { get; set; }
        public DateTimeOffset? FinishedAt { get; set; }
        public List<ImportPreviewCardDto> Items { get; } = [];
        public HashSet<string> SeenTitles { get; } = new(StringComparer.OrdinalIgnoreCase);

        public ImportJobSummaryDto ToSummary()
        {
            lock (Gate)
            {
                return new ImportJobSummaryDto(
                    JobId, FileName, Format, Status, AutoDetectModule, UseAiSplit,
                    UsedAi, UsedProvider, UsedModel, TotalChunks, CompletedChunks,
                    Items.Count, Stopwatch.ElapsedMilliseconds, Warning, Error, CreatedAt, FinishedAt);
            }
        }

        public ImportJobDetailDto ToDetail()
        {
            lock (Gate)
            {
                return new ImportJobDetailDto(
                    JobId, FileName, Format, Status, AutoDetectModule, UseAiSplit,
                    UsedAi, UsedProvider, UsedModel, TotalChunks, CompletedChunks,
                    Items.Count, Stopwatch.ElapsedMilliseconds, Warning, Error, CreatedAt, FinishedAt,
                    Items.ToList());
            }
        }
    }

    private readonly ConcurrentDictionary<string, ImportJobRecord> _jobs = new(StringComparer.Ordinal);
    private readonly ConcurrentQueue<string> _jobOrder = new();

    public Task<ImportJobSummaryDto> StartJobAsync(StartImportJobInput input, CancellationToken ct = default)
    {
        const int chunkSize = 5000;
        var format = (input.Format ?? "markdown").Trim().ToLowerInvariant();
        if (format == "text") format = "markdown";

        var chunks = format == "markdown"
            ? MarkdownChunker.Split(input.Content, maxCharsPerChunk: chunkSize)
            : [input.Content];

        var jobId = Guid.NewGuid().ToString("N");
        var record = new ImportJobRecord
        {
            JobId = jobId,
            FileName = input.FileName,
            Format = format,
            AutoDetectModule = input.AutoDetectModule,
            UseAiSplit = input.UseAiSplit,
            CreatedAt = DateTimeOffset.UtcNow,
            Cts = new CancellationTokenSource(),
            TotalChunks = Math.Max(1, chunks.Count)
        };

        _jobs[jobId] = record;
        _jobOrder.Enqueue(jobId);
        PruneOldJobs();

        // Launch decoupled background task so closing/navigating away never aborts parsing
        _ = Task.Run(() => ExecuteJobAsync(record, input, chunks));

        return Task.FromResult(record.ToSummary());
    }

    public ImportJobDetailDto? GetJob(string jobId) =>
        _jobs.TryGetValue(jobId, out var rec) ? rec.ToDetail() : null;

    public IReadOnlyList<ImportJobSummaryDto> ListJobs() =>
        _jobs.Values
            .OrderByDescending(j => j.CreatedAt)
            .Take(10)
            .Select(j => j.ToSummary())
            .ToList();

    public bool CancelJob(string jobId)
    {
        if (!_jobs.TryGetValue(jobId, out var rec))
            return false;

        lock (rec.Gate)
        {
            if (rec.Status != "running") return false;
            rec.Status = "cancelled";
            rec.FinishedAt = DateTimeOffset.UtcNow;
            rec.Stopwatch.Stop();
        }
        rec.Cts.Cancel();
        return true;
    }

    private async Task ExecuteJobAsync(
        ImportJobRecord record,
        StartImportJobInput input,
        IReadOnlyList<string> chunks)
    {
        var ct = record.Cts.Token;
        try
        {
            List<Deck> allDecks;
            using (var scope = scopeFactory.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
                allDecks = await db.Decks.AsNoTracking().OrderBy(d => d.CreatedAt).ToListAsync(ct);
            }

            var targetDeck = !string.IsNullOrWhiteSpace(input.DeckId)
                ? allDecks.FirstOrDefault(d => d.Id == input.DeckId)
                : null;
            var autoDetect = input.AutoDetectModule || targetDeck is null;

            var canUseAi = input.UseAiSplit && deepSeekRouter.IsConfigured;

            if (!canUseAi)
            {
                var warning = input.UseAiSplit
                    ? "未检测到有效的 DeepSeek 密钥，已自动使用本地规则快速解析。"
                    : null;
                ApplyLocalFallback(record, input.Content, input.Format, targetDeck, warning);
                FinishRecord(record, "completed");
                return;
            }

            var dsCfg = await deepSeekConfig.GetPublicConfigAsync(ct);
            var model = !string.IsNullOrWhiteSpace(input.Model) ? input.Model.Trim() : dsCfg.ChatModel;
            var useReasoner = string.Equals(model, dsCfg.ReasonerModel, StringComparison.OrdinalIgnoreCase);

            var deckSummary = allDecks.Count > 0
                ? string.Join("\n", allDecks.Select(d => $"- {d.Id}: {d.Name} ({d.ModuleType})"))
                : "无";

            var compactPrompt = autoDetect
                ? BuildCompactAutoDetectPrompt(deckSummary)
                : BuildCompactTargetedPrompt(registry.Get(targetDeck!.ModuleType), targetDeck);

            using var semaphore = new SemaphoreSlim(MaxConcurrency, MaxConcurrency);
            var failedChunks = 0;

            var tasks = chunks.Select(async (chunk, idx) =>
            {
                await semaphore.WaitAsync(ct);
                try
                {
                    ct.ThrowIfCancellationRequested();

                    var userPrompt = chunks.Count > 1
                        ? $"分片{idx + 1}/{chunks.Count}：\n{chunk}"
                        : chunk;

                    var res = await deepSeekRouter.CompleteJsonAsync(
                        [new("system", compactPrompt), new("user", userPrompt)],
                        useReasoner: useReasoner,
                        ct: ct,
                        timeoutSeconds: 75,
                        modelOverride: model,
                        scene: "智能导入");

                    lock (record.Gate)
                    {
                        if (record.UsedProvider is null) record.UsedProvider = "deepseek";
                        if (record.UsedModel is null) record.UsedModel = model;
                    }

                    if (res.Success && !string.IsNullOrWhiteSpace(res.RawJson))
                    {
                        var cards = ImportEndpoints.ParseAiResponseCards(res.RawJson, autoDetect, targetDeck, allDecks, registry);
                        lock (record.Gate)
                        {
                            record.UsedAi = true;
                            foreach (var card in cards)
                            {
                                var key = ImportEndpoints.NormalizeTitleKey(card.Title);
                                if (string.IsNullOrEmpty(key) || record.SeenTitles.Add(key))
                                    record.Items.Add(card);
                            }
                        }
                    }
                    else
                    {
                        Interlocked.Increment(ref failedChunks);
                        logger.LogWarning("Import job {JobId} chunk {Idx} failed: {Err}", record.JobId, idx, res.ErrorMessage);
                    }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    // Propagate cancel softly
                }
                catch (Exception ex)
                {
                    Interlocked.Increment(ref failedChunks);
                    logger.LogWarning(ex, "Import job {JobId} chunk {Idx} threw exception.", record.JobId, idx);
                }
                finally
                {
                    lock (record.Gate)
                    {
                        record.CompletedChunks++;
                    }
                    semaphore.Release();
                }
            }).ToArray();

            await Task.WhenAll(tasks);

            if (ct.IsCancellationRequested)
            {
                FinishRecord(record, "cancelled");
                return;
            }

            if (record.Items.Count == 0)
            {
                ApplyLocalFallback(record, input.Content, input.Format, targetDeck,
                    "AI 未提取出有效知识点，已自动回退为本地规则解析。");
            }
            else if (failedChunks > 0)
            {
                lock (record.Gate)
                {
                    record.Warning = $"有 {failedChunks}/{chunks.Count} 个分片解析失败，已保留其余分片提取结果。";
                }
            }

            FinishRecord(record, "completed");
        }
        catch (OperationCanceledException)
        {
            FinishRecord(record, "cancelled");
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Import job {JobId} failed.", record.JobId);
            lock (record.Gate)
            {
                record.Error = ex.Message;
            }
            FinishRecord(record, "failed");
        }
        finally
        {
            record.Cts.Dispose();
        }
    }

    private static void ApplyLocalFallback(
        ImportJobRecord record, string content, string format, Deck? targetDeck, string? warning)
    {
        var fallbackMod = targetDeck?.ModuleType ?? "custom_generic";
        var localItems = format switch
        {
            "json" => ImportEndpoints.ParseJsonItems(content, fallbackMod, targetDeck),
            "csv" => ImportEndpoints.ParseCsvItems(content, fallbackMod, targetDeck),
            _ => ImportEndpoints.ParseMarkdownItems(content, fallbackMod, targetDeck)
        };

        lock (record.Gate)
        {
            record.UsedAi = false;
            record.Warning = warning;
            record.Items.AddRange(localItems);
            record.CompletedChunks = record.TotalChunks;
        }
    }

    private static void FinishRecord(ImportJobRecord record, string status)
    {
        lock (record.Gate)
        {
            if (record.Status == "cancelled" && status != "cancelled")
                return;
            record.Status = status;
            record.FinishedAt = DateTimeOffset.UtcNow;
            record.Stopwatch.Stop();
        }
    }

    private void PruneOldJobs()
    {
        while (_jobOrder.Count > MaxJobsRetained && _jobOrder.TryDequeue(out var oldId))
        {
            if (_jobs.TryGetValue(oldId, out var rec) && rec.ToSummary().Status != "running")
            {
                _jobs.TryRemove(oldId, out _);
            }
        }
    }

    // Ultra-compact prompts reduce output latency by ~40% while keeping high card quality
    private static string BuildCompactAutoDetectPrompt(string deckSummary) => $$"""
        从笔记中拆分原子知识点并分类，仅输出合法JSON对象（无代码块/无说明）。
        moduleType可选及payload必填字段：
        - vocab: {word,phonetic,pos,meaningZh,rootsAffixes,examples[],synonyms[],mnemonic}
        - java_qa/csharp_qa: {question,answerSummary,rubricPoints:[{key,description,weight}],pitfalls[],followUps[],codeSnippet}
        - algorithm: {name,pattern,difficulty,coreIdea,timeComplexity,spaceComplexity,edgeCases[],templateCode,language}
        - custom_generic: {prompt,answer,keyPoints[],notes}
        已有卡组：
        {{deckSummary}}
        规则：命中同主题同moduleType已有卡组填suggestedDeckId，否则置null并填简短中文suggestedDeckName。
        输出格式：{"items":[{"title":"","moduleType":"","suggestedDeckId":null,"suggestedDeckName":"","tags":[],"difficultyHint":3,"payload":{ "key": "value" } }]}
        """;

    private static string BuildCompactTargetedPrompt(ILearningModule module, Deck deck) => $$"""
        将文档拆分为“{{module.DisplayName}}”（moduleType:{{module.ModuleType}}，卡组:{{deck.Name}}）原子卡片。
        仅输出合法JSON对象（无代码块）：
        {"items":[{"title":"","tags":[],"difficultyHint":3,"payload":{ "key": "value" } }]}
        要求精炼、每点一卡，严格符合 {{module.ModuleType}} 字段：{vocab: word/meaningZh/pos/phonetic/examples/mnemonic; qa: question/answerSummary/rubricPoints/pitfalls/followUps; algorithm: name/pattern/coreIdea/timeComplexity/spaceComplexity/edgeCases/templateCode; generic: prompt/answer/keyPoints}。
        """;
}
