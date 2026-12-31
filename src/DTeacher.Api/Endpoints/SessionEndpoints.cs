using System.Collections.Concurrent;
using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace DTeacher.Api.Endpoints;

public sealed record CreateSessionRequest(
    string? Mode,
    string? DeckId,
    List<string>? Tags,
    int? Limit,
    bool UpdateFsrs = true,
    List<string>? ItemIds = null,
    bool MistakesOnly = false
);

public sealed record HintRequest(string ItemId, int Level = 1);

public sealed record RevealRequest(string ItemId);

public sealed record AnswerRequest(
    string ItemId,
    string? QuizType,
    string Answer,
    int HintUsedCount = 0,
    int DurationMs = 0
);

public sealed record FollowupRequest(
    string ItemId,
    string UserAnswer,
    EvaluationResult Evaluation,
    List<ChatMessageDto>? History,
    string Message,
    bool UseReasoner = false
);

public sealed record ConfirmRatingRequest(
    string ItemId,
    string? QuizType,
    string PromptSnapshot,
    string UserAnswer,
    int HintUsedCount,
    EvaluationResult? Evaluation,
    List<ChatMessageDto>? FollowupHistory,
    int FinalRating,
    int DurationMs = 0,
    bool RequeueOnAgain = false
);

public static class SessionEndpoints
{
    private sealed class SessionRuntimeState
    {
        public bool UpdateFsrs { get; set; } = true;
        public ConcurrentDictionary<string, int> HintsUsed { get; } = new(StringComparer.Ordinal);
    }

    private static bool ParseUpdateFsrs(string? filterJson)
    {
        if (string.IsNullOrWhiteSpace(filterJson)) return true;
        try
        {
            using var doc = JsonDocument.Parse(filterJson);
            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("updateFsrs", out var prop) &&
                (prop.ValueKind == JsonValueKind.True || prop.ValueKind == JsonValueKind.False))
            {
                return prop.GetBoolean();
            }
        }
        catch
        {
            // ignore
        }
        return true;
    }

    private static async Task<int> ReadGlobalDailyNewLimitAsync(DTeacherDbContext db, CancellationToken ct)
    {
        try
        {
            var setting = await db.AppSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Key == "user_preferences", ct)
                ?? await db.AppSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Key == "preferences", ct);
            if (setting is not null && !string.IsNullOrWhiteSpace(setting.ValueJson))
            {
                using var doc = JsonDocument.Parse(setting.ValueJson);
                if (doc.RootElement.TryGetProperty("dailyNewLimit", out var prop) &&
                    prop.TryGetInt32(out var val) && val > 0)
                {
                    return Math.Clamp(val, 1, 200);
                }
            }
        }
        catch
        {
            // fallback
        }
        return 20;
    }

    public static void MapSessionEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/sessions/active", async (DTeacherDbContext db, CancellationToken ct) =>
        {
            var cutoff = DateTimeOffset.UtcNow.AddDays(-7);
            var active = await db.StudySessions
                .AsNoTracking()
                .Where(s =>
                    s.FinishedAt == null &&
                    s.CompletedCount < s.TotalCount &&
                    s.TotalCount > 0 &&
                    s.Mode != StudyMode.Review &&
                    s.StartedAt >= cutoff)
                .OrderByDescending(s => s.StartedAt)
                .FirstOrDefaultAsync(ct);

            if (active is null)
                return Results.Ok(new { session = (object?)null });

            string? deckName = null;
            if (!string.IsNullOrWhiteSpace(active.DeckId))
            {
                deckName = await db.Decks
                    .AsNoTracking()
                    .Where(d => d.Id == active.DeckId)
                    .Select(d => d.Name)
                    .FirstOrDefaultAsync(ct);
            }

            return Results.Ok(new
            {
                session = new
                {
                    active.Id,
                    mode = active.Mode.ToString(),
                    active.DeckId,
                    deckName,
                    active.TotalCount,
                    active.CompletedCount,
                    active.StartedAt
                }
            });
        });

        api.MapPost("/sessions/{id}/abandon", async (
            string id,
            DTeacherDbContext db,
            IMemoryCache cache,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null)
                return Results.NotFound(new { error = "抽查会话不存在。" });

            session.FinishedAt ??= DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            cache.Remove($"session:{id}");

            return Results.Ok(new { abandoned = true });
        });

        api.MapPost("/sessions", async (
            CreateSessionRequest req,
            DTeacherDbContext db,
            SessionOrchestrator orchestrator,
            IMemoryCache cache,
            CancellationToken ct) =>
        {
            var mode = ParseStudyMode(req.Mode);
            var now = DateTimeOffset.UtcNow;

            var query = db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .Include(i => i.Deck)
                .AsQueryable();

            if (!string.IsNullOrWhiteSpace(req.DeckId))
                query = query.Where(i => i.DeckId == req.DeckId);

            if (req.ItemIds is { Count: > 0 })
            {
                var idSet = req.ItemIds.Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
                if (idSet.Count > 0)
                    query = query.Where(i => idSet.Contains(i.Id));
            }

            var items = await query.ToListAsync(ct);

            if (req.Tags is { Count: > 0 })
            {
                var tagSet = req.Tags
                    .Where(t => !string.IsNullOrWhiteSpace(t))
                    .Select(t => t.Trim())
                    .ToHashSet(StringComparer.OrdinalIgnoreCase);
                if (tagSet.Count > 0)
                {
                    items = items
                        .Where(i => ParseTags(i.TagsJson).Any(t => tagSet.Contains(t.Trim())))
                        .ToList();
                }
            }

            if (items.Count == 0)
                return Results.BadRequest(new { error = "当前筛选条件下没有可抽查的知识点。" });

            var itemIds = items.Select(i => i.Id).ToList();
            var rawRatings = await db.ReviewLogs
                .AsNoTracking()
                .Where(r => itemIds.Contains(r.ItemId))
                .Select(r => new { r.ItemId, r.FinalRating, r.EvaluationJson, r.ReviewedAt })
                .ToListAsync(ct);

            if (req.MistakesOnly)
            {
                var logsByItem = rawRatings
                    .GroupBy(r => r.ItemId, StringComparer.Ordinal)
                    .ToDictionary(
                        g => g.Key,
                        g => g.OrderByDescending(x => x.ReviewedAt)
                            .Select(x =>
                            {
                                var (score, isSelfEvalFallback) = MistakePolicy.ParseEvaluationSummary(x.EvaluationJson);
                                return new ReviewHistoryEntry(x.FinalRating, score, isSelfEvalFallback, x.ReviewedAt);
                            })
                            .ToList(),
                        StringComparer.Ordinal);

                items = items
                    .Where(i => MistakePolicy.Evaluate(
                        i.MemoryState?.State ?? MemoryStage.New,
                        i.MemoryState?.Lapses ?? 0,
                        logsByItem.GetValueOrDefault(i.Id) ?? []).IsActiveMistake)
                    .ToList();

                if (items.Count == 0)
                    return Results.BadRequest(new { error = "当前筛选条件下没有待强化错题。" });
            }

            var lastRatings = rawRatings
                .GroupBy(r => r.ItemId)
                .ToDictionary(
                    g => g.Key,
                    g => (int?)g.OrderByDescending(x => x.ReviewedAt).First().FinalRating);

            var dailyNewLimit = !string.IsNullOrWhiteSpace(req.DeckId)
                ? (items.FirstOrDefault()?.Deck?.DailyNewLimit ?? 20)
                : await ReadGlobalDailyNewLimitAsync(db, ct);

            var candidates = items.Select(i =>
            {
                var ms = i.MemoryState;
                return new QueueCandidate(
                    i.Id,
                    i.DeckId,
                    ms?.State ?? MemoryStage.New,
                    ms?.DueAt ?? now,
                    ms?.LastReviewAt,
                    i.CreatedAt,
                    ms?.Lapses ?? 0,
                    lastRatings.GetValueOrDefault(i.Id));
            });

            var queue = orchestrator.BuildQueue(candidates, mode, dailyNewLimit, req.Limit, now);
            if (queue.Count == 0 && mode != StudyMode.Cram)
            {
                // If nothing is due today, gracefully fall back to cram/preview of matching items so button always works
                queue = orchestrator.BuildQueue(candidates, StudyMode.Cram, dailyNewLimit, req.Limit, now);
            }

            var session = new StudySession
            {
                Id = Guid.NewGuid().ToString("N"),
                Mode = mode,
                DeckId = req.DeckId,
                FilterJson = JsonSerializer.Serialize(new { tags = req.Tags ?? [], limit = req.Limit, updateFsrs = req.UpdateFsrs }),
                QueueJson = JsonSerializer.Serialize(queue),
                TotalCount = queue.Count,
                CompletedCount = 0,
                StartedAt = now
            };

            db.StudySessions.Add(session);
            await db.SaveChangesAsync(ct);

            cache.Set($"session:{session.Id}", new SessionRuntimeState { UpdateFsrs = req.UpdateFsrs }, TimeSpan.FromHours(12));

            return Results.Created($"/api/sessions/{session.Id}", new
            {
                session.Id,
                mode = session.Mode.ToString(),
                session.DeckId,
                session.TotalCount,
                session.CompletedCount,
                session.StartedAt,
                updateFsrs = req.UpdateFsrs
            });
        });

        api.MapGet("/sessions/{id}/next", async (
            string id,
            string? quizType,
            DTeacherDbContext db,
            ModuleRegistry registry,
            FsrsScheduler scheduler,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null) return Results.NotFound(new { error = "抽查会话不存在。" });

            var queue = JsonSerializer.Deserialize<List<string>>(session.QueueJson) ?? [];
            KnowledgeItem? item = null;
            var skipped = false;
            while (session.CompletedCount < queue.Count)
            {
                var currentItemId = queue[session.CompletedCount];
                item = await db.KnowledgeItems
                    .AsNoTracking()
                    .Include(i => i.MemoryState)
                    .Include(i => i.Deck)
                    .FirstOrDefaultAsync(i => i.Id == currentItemId, ct);

                if (item is not null) break;
                session.CompletedCount++;
                skipped = true;
            }

            if (item is null || session.CompletedCount >= queue.Count)
            {
                if (skipped || !session.FinishedAt.HasValue)
                {
                    session.FinishedAt ??= DateTimeOffset.UtcNow;
                    await db.SaveChangesAsync(ct);
                }
                return Results.Ok(new
                {
                    done = true,
                    sessionId = session.Id,
                    mode = session.Mode.ToString(),
                    totalCount = session.TotalCount,
                    completedCount = session.CompletedCount
                });
            }

            if (skipped)
                await db.SaveChangesAsync(ct);

            var module = registry.Get(item.ModuleType);
            var selectedQuiz = ResolveQuizType(module, session.Mode, quizType);
            var quiz = module.GenerateQuiz(item.Title, item.PayloadJson, selectedQuiz);

            var now = DateTimeOffset.UtcNow;
            var snapshot = item.MemoryState is not null
                ? FsrsScheduler.FromEntity(item.MemoryState)
                : FsrsScheduler.CreateInitial(now);

            var preview = scheduler.PreviewIntervals(snapshot, now, item.Deck?.TargetRetention ?? 0.9);

            return Results.Ok(new
            {
                done = false,
                sessionId = session.Id,
                mode = session.Mode.ToString(),
                index = session.CompletedCount,
                totalCount = session.TotalCount,
                completedCount = session.CompletedCount,
                item = new
                {
                    item.Id,
                    item.DeckId,
                    deckName = item.Deck?.Name ?? "",
                    item.ModuleType,
                    moduleDisplayName = module.DisplayName,
                    item.Title,
                    tags = ParseTags(item.TagsJson),
                    supportedQuizTypes = module.SupportedQuizTypes.Select(q => q.ToString()).ToList(),
                    activeQuizType = selectedQuiz.ToString(),
                    state = snapshot.State.ToString(),
                    reps = snapshot.Reps,
                    lapses = snapshot.Lapses
                },
                quiz,
                intervalPreviews = preview
            });
        });

        api.MapPost("/sessions/{id}/hint", async (
            string id,
            HintRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            IMemoryCache cache,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null) return Results.NotFound(new { error = "抽查会话不存在。" });

            var item = await db.KnowledgeItems.AsNoTracking().FirstOrDefaultAsync(i => i.Id == req.ItemId, ct);
            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            var module = registry.Get(item.ModuleType);
            var level = Math.Clamp(req.Level, 1, 3);
            var hint = await module.BuildHintAsync(item.Title, item.PayloadJson, level, aiRouter, ct);

            var state = cache.GetOrCreate($"session:{id}", entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(12);
                return new SessionRuntimeState { UpdateFsrs = ParseUpdateFsrs(session.FilterJson) };
            })!;

            var updatedCount = state.HintsUsed.AddOrUpdate(
                req.ItemId,
                level,
                (_, prev) => Math.Max(prev, level));

            return Results.Ok(new
            {
                level,
                hint,
                hintUsedCount = updatedCount
            });
        });

        api.MapPost("/sessions/{id}/answer", async (
            string id,
            AnswerRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            IMemoryCache cache,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null) return Results.NotFound(new { error = "抽查会话不存在。" });

            var item = await db.KnowledgeItems.AsNoTracking().FirstOrDefaultAsync(i => i.Id == req.ItemId, ct);
            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            var module = registry.Get(item.ModuleType);
            var selectedQuiz = ResolveQuizType(module, session.Mode, req.QuizType);

            var hintUsed = req.HintUsedCount;
            if (cache.TryGetValue<SessionRuntimeState>($"session:{id}", out var rt) && rt is not null)
                hintUsed = Math.Max(hintUsed, rt.HintsUsed.GetValueOrDefault(req.ItemId));

            var evaluation = await module.EvaluateAsync(
                item.Title,
                item.PayloadJson,
                selectedQuiz,
                req.Answer,
                hintUsed,
                aiRouter,
                ct);

            var referencePayload = JsonSerializer.Deserialize<JsonElement>(item.PayloadJson);

            return Results.Ok(new
            {
                evaluation,
                hintUsedCount = hintUsed,
                referencePayload
            });
        });

        api.MapPost("/sessions/{id}/reveal", async (
            string id,
            RevealRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null) return Results.NotFound(new { error = "抽查会话不存在。" });

            var item = await db.KnowledgeItems.AsNoTracking().FirstOrDefaultAsync(i => i.Id == req.ItemId, ct);
            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            var referencePayload = JsonSerializer.Deserialize<JsonElement>(item.PayloadJson);
            return Results.Ok(new { referencePayload });
        });

        api.MapPost("/sessions/{id}/followup", async (
            string id,
            FollowupRequest req,
            HttpContext httpContext,
            DTeacherDbContext db,
            ModuleRegistry registry,
            IAiRouter aiRouter,
            CancellationToken ct) =>
        {
            var session = await db.StudySessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null)
            {
                httpContext.Response.StatusCode = StatusCodes.Status404NotFound;
                await httpContext.Response.WriteAsJsonAsync(new { error = "抽查会话不存在。" }, ct);
                return;
            }

            var item = await db.KnowledgeItems.AsNoTracking().FirstOrDefaultAsync(i => i.Id == req.ItemId, ct);
            if (item is null)
            {
                httpContext.Response.StatusCode = StatusCodes.Status404NotFound;
                await httpContext.Response.WriteAsJsonAsync(new { error = "知识点不存在。" }, ct);
                return;
            }

            var module = registry.Get(item.ModuleType);
            var history = new List<ChatMessageDto>(req.History ?? [])
            {
                new("user", req.Message)
            };

            var messages = module.BuildFollowupMessages(item.Title, item.PayloadJson, req.UserAnswer, req.Evaluation, history);
            if (messages.Count == 0)
            {
                messages =
                [
                    new("system", $"你是学习助手“D老师”，正在辅导知识点：{item.Title}。请简明准确回答追问。"),
                    new("user", req.Message)
                ];
            }

            httpContext.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            httpContext.Response.Headers.CacheControl = "no-cache";
            httpContext.Response.Headers.Connection = "keep-alive";

            await foreach (var chunk in aiRouter.StreamChatAsync(messages, req.UseReasoner, ct, scene: "连环追问"))
            {
                var sseData = JsonSerializer.Serialize(new { delta = chunk });
                await httpContext.Response.WriteAsync($"data: {sseData}\n\n", ct);
                await httpContext.Response.Body.FlushAsync(ct);
            }

            await httpContext.Response.WriteAsync("data: [DONE]\n\n", ct);
            await httpContext.Response.Body.FlushAsync(ct);
        });

        api.MapPost("/sessions/{id}/confirm-rating", async (
            string id,
            ConfirmRatingRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            FsrsScheduler scheduler,
            IMemoryCache cache,
            CancellationToken ct) =>
        {
            if (req.FinalRating is < 1 or > 4)
                return Results.BadRequest(new { error = "评级必须是 1~4 之间的整数。" });

            var session = await db.StudySessions.FirstOrDefaultAsync(s => s.Id == id, ct);
            if (session is null) return Results.NotFound(new { error = "抽查会话不存在。" });

            var item = await db.KnowledgeItems
                .Include(i => i.MemoryState)
                .Include(i => i.Deck)
                .FirstOrDefaultAsync(i => i.Id == req.ItemId, ct);
            if (item is null) return Results.NotFound(new { error = "知识点不存在。" });

            var now = DateTimeOffset.UtcNow;
            var module = registry.Get(item.ModuleType);
            var selectedQuiz = ResolveQuizType(module, session.Mode, req.QuizType);

            var updateFsrs = ParseUpdateFsrs(session.FilterJson);
            var queueSnapshot = JsonSerializer.Deserialize<List<string>>(session.QueueJson) ?? [];
            if (session.CompletedCount >= queueSnapshot.Count)
            {
                return Results.Conflict(new { error = "本轮抽查已完成，请勿重复提交评级。" });
            }

            // Update FSRS memory state when enabled
            var currentSnapshot = item.MemoryState is not null
                ? FsrsScheduler.FromEntity(item.MemoryState)
                : FsrsScheduler.CreateInitial(now);

            var nextSnapshot = currentSnapshot;
            if (updateFsrs)
            {
                nextSnapshot = scheduler.Review(currentSnapshot, req.FinalRating, now, item.Deck?.TargetRetention ?? 0.9);
                if (item.MemoryState is null)
                {
                    item.MemoryState = new MemoryState { ItemId = item.Id };
                    db.MemoryStates.Add(item.MemoryState);
                }
                FsrsScheduler.ApplyToEntity(nextSnapshot, item.MemoryState);
            }

            var log = new ReviewLog
            {
                Id = Guid.NewGuid().ToString("N"),
                SessionId = session.Id,
                ItemId = item.Id,
                QuizType = selectedQuiz,
                PromptSnapshot = req.PromptSnapshot ?? string.Empty,
                UserAnswer = req.UserAnswer ?? string.Empty,
                HintUsedCount = req.HintUsedCount,
                EvaluationJson = req.Evaluation is not null ? JsonSerializer.Serialize(req.Evaluation) : "{}",
                FollowupHistoryJson = JsonSerializer.Serialize(req.FollowupHistory ?? []),
                SuggestedRating = req.Evaluation?.SuggestedRating ?? req.FinalRating,
                FinalRating = req.FinalRating,
                DurationMs = req.DurationMs,
                ReviewedAt = now
            };
            db.ReviewLogs.Add(log);

            var requeued = false;
            if (req.RequeueOnAgain && req.FinalRating == 1)
            {
                var queue = JsonSerializer.Deserialize<List<string>>(session.QueueJson) ?? [];
                if (queue.Count(x => x == item.Id) < 2)
                {
                    queue.Add(item.Id);
                    session.QueueJson = JsonSerializer.Serialize(queue);
                    session.TotalCount = queue.Count;
                    requeued = true;
                }
            }

            session.CompletedCount++;
            if (session.CompletedCount >= session.TotalCount)
                session.FinishedAt = now;

            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                reviewLogId = log.Id,
                completedCount = session.CompletedCount,
                totalCount = session.TotalCount,
                sessionFinished = session.FinishedAt.HasValue,
                updatedFsrs = updateFsrs,
                requeued,
                nextState = new
                {
                    state = nextSnapshot.State.ToString(),
                    nextSnapshot.Stability,
                    nextSnapshot.Difficulty,
                    nextSnapshot.ScheduledDays,
                    nextSnapshot.Reps,
                    nextSnapshot.Lapses,
                    nextSnapshot.DueAt,
                    nextIntervalText = FsrsScheduler.FormatInterval(nextSnapshot.DueAt - now)
                }
            });
        });
    }

    private static StudyMode ParseStudyMode(string? mode) =>
        Enum.TryParse<StudyMode>(mode, ignoreCase: true, out var parsed) ? parsed : StudyMode.Daily;

    private static QuizType ResolveQuizType(ILearningModule module, StudyMode mode, string? requested)
    {
        if (!string.IsNullOrWhiteSpace(requested) &&
            Enum.TryParse<QuizType>(requested, ignoreCase: true, out var parsed) &&
            module.SupportedQuizTypes.Contains(parsed))
        {
            return parsed;
        }

        if (mode == StudyMode.Feynman && module.SupportedQuizTypes.Contains(QuizType.Feynman))
            return QuizType.Feynman;

        if (mode == StudyMode.Interview && module.SupportedQuizTypes.Contains(QuizType.OpenQa))
            return QuizType.OpenQa;

        return module.DefaultQuizType;
    }

    private static List<string> ParseTags(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<List<string>>(json) ?? [];
        }
        catch
        {
            return [];
        }
    }
}
