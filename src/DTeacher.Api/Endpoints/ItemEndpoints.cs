using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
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
            if (!string.IsNullOrWhiteSpace(tag))
            {
                var tg = tag.Trim();
                query = query.Where(i => i.TagsJson.Contains(tg));
            }

            var total = await query.CountAsync(ct);
            var items = await query
                .OrderByDescending(i => i.UpdatedAt)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync(ct);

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
                TagsJson = JsonSerializer.Serialize(req.Tags ?? []),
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
            if (req.Tags is not null) item.TagsJson = JsonSerializer.Serialize(req.Tags);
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
