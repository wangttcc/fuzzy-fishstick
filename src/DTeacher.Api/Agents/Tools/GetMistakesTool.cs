using System.Text.Json;
using DTeacher.Core.Agents;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Agents.Tools;

public sealed class GetMistakesTool(DTeacherDbContext db) : IAgentTool
{
    public string Name => "get_mistakes";
    public string DisplayName => "查询错题本";
    public string Description => "查询当前活跃的错题列表（含遗忘次数、上次得分、上次遗漏要点、连续答对进度）。";
    public string ParametersSchemaJson =>
        """
        {
          "type": "object",
          "properties": {
            "tag": { "type": "string", "description": "可选，按标签筛选" },
            "limit": { "type": "integer", "description": "返回条数上限，默认 10，最大 20" }
          }
        }
        """;

    public async Task<AgentToolExecutionResult> ExecuteAsync(string argumentsJson, CancellationToken ct = default)
    {
        string? tagFilter = null;
        var limit = 10;

        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(argumentsJson) ? "{}" : argumentsJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("tag", out var tp) && tp.ValueKind == JsonValueKind.String)
                tagFilter = string.IsNullOrWhiteSpace(tp.GetString()) ? null : tp.GetString()!.Trim();
            if (root.TryGetProperty("limit", out var lp) && lp.ValueKind == JsonValueKind.Number && lp.TryGetInt32(out var lv))
                limit = Math.Clamp(lv, 1, 20);
        }
        catch
        {
            // keep defaults
        }

        var items = await db.KnowledgeItems
            .AsNoTracking()
            .Include(i => i.MemoryState)
            .Include(i => i.Deck)
            .ToListAsync(ct);

        var rawLogs = await db.ReviewLogs
            .AsNoTracking()
            .Select(r => new { r.ItemId, r.FinalRating, r.EvaluationJson, r.ReviewedAt })
            .ToListAsync(ct);

        var logsByItem = rawLogs
            .GroupBy(r => r.ItemId, StringComparer.Ordinal)
            .ToDictionary(
                g => g.Key,
                g => g.OrderByDescending(x => x.ReviewedAt).ToList(),
                StringComparer.Ordinal);

        var mistakes = items
            .Select(i =>
            {
                var ordered = logsByItem.GetValueOrDefault(i.Id) ?? [];
                var history = ordered.Select(x =>
                {
                    var (score, fallback) = MistakePolicy.ParseEvaluationSummary(x.EvaluationJson);
                    return new ReviewHistoryEntry(x.FinalRating, score, fallback, x.ReviewedAt);
                }).ToList();

                var status = MistakePolicy.Evaluate(
                    i.MemoryState?.State ?? MemoryStage.New,
                    i.MemoryState?.Lapses ?? 0,
                    history);

                var tags = ParseTags(i.TagsJson);
                var missedPoints = ordered.Count > 0 ? ParseMissedPoints(ordered[0].EvaluationJson) : [];
                return new { item = i, status, tags, missedPoints };
            })
            .Where(x => x.status.IsActiveMistake)
            .Where(x => tagFilter is null || x.tags.Any(t => t.Equals(tagFilter, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(x => x.status.ConsecutiveMasteryCount)
            .ThenByDescending(x => x.item.MemoryState?.Lapses ?? 0)
            .ThenBy(x => x.status.LastScore ?? 1.0)
            .Take(limit)
            .Select(x => new
            {
                itemId = x.item.Id,
                title = x.item.Title,
                deckId = x.item.DeckId,
                deckName = x.item.Deck?.Name ?? "",
                lapses = x.item.MemoryState?.Lapses ?? 0,
                consecutiveCorrect = x.status.ConsecutiveMasteryCount,
                required = x.status.RequiredConsecutiveMasteries,
                lastScore = x.status.LastScore,
                lastMissedPoints = x.missedPoints,
                tags = x.tags
            })
            .ToList();

        var output = JsonSerializer.Serialize(new { totalReturned = mistakes.Count, mistakes });
        return new AgentToolExecutionResult(output);
    }

    private static List<string> ParseTags(string? tagsJson)
    {
        if (string.IsNullOrWhiteSpace(tagsJson)) return [];
        try
        {
            return (JsonSerializer.Deserialize<List<string>>(tagsJson) ?? [])
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .Select(t => t.Trim())
                .ToList();
        }
        catch
        {
            return [];
        }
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
}
