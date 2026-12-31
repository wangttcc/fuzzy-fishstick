using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public static class StatsEndpoints
{
    public static void MapStatsEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/stats/overview", async (DTeacherDbContext db, CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateTimeOffset.Now.Date;
            var start90 = todayLocal.AddDays(-89);

            var memoryStates = await db.MemoryStates
                .AsNoTracking()
                .ToListAsync(ct);

            var dueToday = memoryStates.Count(m => m.State != MemoryStage.New && m.DueAt <= now);
            var newTotal = memoryStates.Count(m => m.State == MemoryStage.New);
            var relearningCount = memoryStates.Count(m => m.State == MemoryStage.Relearning);
            var totalItems = await db.KnowledgeItems.AsNoTracking().CountAsync(ct);

            var start365 = todayLocal.AddDays(-364);
            var logs365 = await db.ReviewLogs
                .AsNoTracking()
                .Where(r => r.ReviewedAt >= start365.AddDays(-1))
                .Select(r => new { r.ItemId, r.FinalRating, r.ReviewedAt })
                .ToListAsync(ct);

            var countByDate = logs365
                .GroupBy(l => l.ReviewedAt.ToLocalTime().Date)
                .ToDictionary(g => g.Key, g => g.Count());

            var completedToday = countByDate.GetValueOrDefault(todayLocal, 0);

            // Streak calculation
            var streak = 0;
            for (var i = 0; i < 365; i++)
            {
                var d = todayLocal.AddDays(-i);
                if (countByDate.GetValueOrDefault(d, 0) > 0)
                    streak++;
                else if (i > 0)
                    break;
            }

            var heatmap = Enumerable.Range(0, 90)
                .Select(offset =>
                {
                    var d = start90.AddDays(offset);
                    return new
                    {
                        date = d.ToString("yyyy-MM-dd"),
                        count = countByDate.GetValueOrDefault(d, 0)
                    };
                })
                .ToList();

            // Weak tags ranking strictly mirrors active mistakes so mastered items leave weak tags too
            var logsByItem = (await LoadLogsByItemAsync(db, ct)).History;
            var memoryByItem = memoryStates.ToDictionary(m => m.ItemId, StringComparer.Ordinal);
            var candidateItemIds = new HashSet<string>(memoryByItem.Keys, StringComparer.Ordinal);
            foreach (var id in logsByItem.Keys)
                candidateItemIds.Add(id);

            var weakItemIds = new HashSet<string>(StringComparer.Ordinal);
            foreach (var itemId in candidateItemIds)
            {
                var ms = memoryByItem.GetValueOrDefault(itemId);
                var itemLogs = logsByItem.GetValueOrDefault(itemId) ?? [];
                var status = MistakePolicy.Evaluate(ms?.State ?? MemoryStage.New, ms?.Lapses ?? 0, itemLogs);
                if (status.IsActiveMistake)
                    weakItemIds.Add(itemId);
            }

            var itemsForTags = weakItemIds.Count == 0
                ? []
                : await db.KnowledgeItems
                    .AsNoTracking()
                    .Where(i => weakItemIds.Contains(i.Id))
                    .Select(i => new { i.Id, i.TagsJson })
                    .ToListAsync(ct);

            var tagCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var it in itemsForTags)
            {
                foreach (var t in ParseTags(it.TagsJson))
                {
                    tagCounts[t] = tagCounts.GetValueOrDefault(t, 0) + 1;
                }
            }

            var weakTags = tagCounts
                .OrderByDescending(kv => kv.Value)
                .ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase)
                .Take(8)
                .Select(kv => new { tag = kv.Key, count = kv.Value })
                .ToList();

            return Results.Ok(new
            {
                dueToday,
                newTotal,
                relearningCount,
                totalItems,
                completedToday,
                streakDays = streak,
                heatmap,
                weakTags
            });
        });

        api.MapGet("/stats/mistakes", async (string? tag, DTeacherDbContext db, CancellationToken ct) =>
        {
            var items = await db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .Include(i => i.Deck)
                .ToListAsync(ct);

            var loadedLogs = await LoadLogsByItemAsync(db, ct);
            var logsByItem = loadedLogs.History;
            var latestByItem = loadedLogs.LatestDetails;
            var tagFilter = string.IsNullOrWhiteSpace(tag) ? null : tag.Trim();

            var mistakes = items
                .Select(i =>
                {
                    var itemLogs = logsByItem.GetValueOrDefault(i.Id) ?? [];
                    var status = MistakePolicy.Evaluate(
                        i.MemoryState?.State ?? MemoryStage.New,
                        i.MemoryState?.Lapses ?? 0,
                        itemLogs);
                    var tags = ParseTags(i.TagsJson);
                    var latest = latestByItem.GetValueOrDefault(i.Id);
                    return new { item = i, status, tags, latest };
                })
                .Where(x => x.status.IsActiveMistake)
                .Where(x => tagFilter is null || x.tags.Any(t => t.Equals(tagFilter, StringComparison.OrdinalIgnoreCase)))
                .Select(x => new
                {
                    itemId = x.item.Id,
                    deckId = x.item.DeckId,
                    deckName = x.item.Deck?.Name ?? "",
                    moduleType = x.item.ModuleType,
                    title = x.item.Title,
                    tags = x.tags,
                    state = (x.item.MemoryState?.State ?? MemoryStage.New).ToString(),
                    lapses = x.item.MemoryState?.Lapses ?? 0,
                    reps = x.item.MemoryState?.Reps ?? 0,
                    consecutiveCorrect = x.status.ConsecutiveMasteryCount,
                    requiredConsecutiveCorrect = x.status.RequiredConsecutiveMasteries,
                    lastRating = x.status.LastRating,
                    lastScore = x.status.LastScore,
                    lastReviewedAt = x.status.LastReviewedAt,
                    payload = ParsePayloadElement(x.item.PayloadJson),
                    lastUserAnswer = x.latest?.UserAnswer,
                    lastMissedPoints = x.latest?.MissedPoints ?? []
                })
                .OrderBy(x => x.consecutiveCorrect)
                .ThenByDescending(x => x.lapses)
                .ThenBy(x => x.lastRating ?? 9)
                .ThenBy(x => x.lastScore ?? 1.0)
                .ToList();

            return Results.Ok(mistakes);
        });
    }

    private sealed record LatestReviewDetail(string? UserAnswer, List<string> MissedPoints);

    private static async Task<(Dictionary<string, List<ReviewHistoryEntry>> History, Dictionary<string, LatestReviewDetail> LatestDetails)> LoadLogsByItemAsync(
        DTeacherDbContext db, CancellationToken ct)
    {
        var rawLogs = await db.ReviewLogs
            .AsNoTracking()
            .Select(r => new { r.ItemId, r.FinalRating, r.EvaluationJson, r.UserAnswer, r.ReviewedAt })
            .ToListAsync(ct);

        var history = new Dictionary<string, List<ReviewHistoryEntry>>(StringComparer.Ordinal);
        var latestDetails = new Dictionary<string, LatestReviewDetail>(StringComparer.Ordinal);

        foreach (var g in rawLogs.GroupBy(r => r.ItemId, StringComparer.Ordinal))
        {
            var ordered = g.OrderByDescending(x => x.ReviewedAt).ToList();
            history[g.Key] = ordered
                .Select(x =>
                {
                    var (score, isSelfEvalFallback) = MistakePolicy.ParseEvaluationSummary(x.EvaluationJson);
                    return new ReviewHistoryEntry(x.FinalRating, score, isSelfEvalFallback, x.ReviewedAt);
                })
                .ToList();

            var latest = ordered[0];
            var ua = string.IsNullOrWhiteSpace(latest.UserAnswer) ? null : latest.UserAnswer.Trim();
            var missed = ParseMissedPoints(latest.EvaluationJson);
            latestDetails[g.Key] = new LatestReviewDetail(ua, missed);
        }

        return (history, latestDetails);
    }

    private static List<string> ParseMissedPoints(string? evaluationJson)
    {
        if (string.IsNullOrWhiteSpace(evaluationJson)) return [];
        try
        {
            using var doc = JsonDocument.Parse(evaluationJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return [];
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (prop.Name.Equals("missedPoints", StringComparison.OrdinalIgnoreCase) &&
                    prop.Value.ValueKind == JsonValueKind.Array)
                {
                    return prop.Value.EnumerateArray()
                        .Where(e => e.ValueKind == JsonValueKind.String)
                        .Select(e => e.GetString()?.Trim() ?? string.Empty)
                        .Where(s => !string.IsNullOrEmpty(s))
                        .ToList();
                }
            }
            return [];
        }
        catch
        {
            return [];
        }
    }

    private static JsonElement ParsePayloadElement(string? payloadJson)
    {
        if (string.IsNullOrWhiteSpace(payloadJson))
            return JsonDocument.Parse("{}").RootElement.Clone();
        try
        {
            using var doc = JsonDocument.Parse(payloadJson);
            return doc.RootElement.Clone();
        }
        catch
        {
            return JsonDocument.Parse("{}").RootElement.Clone();
        }
    }

    private static List<string> ParseTags(string? tagsJson)
    {
        if (string.IsNullOrWhiteSpace(tagsJson)) return [];
        try
        {
            return (JsonSerializer.Deserialize<List<string>>(tagsJson) ?? [])
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .Select(t => t.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
        catch
        {
            return [];
        }
    }
}
