using System.Text.Json;
using DTeacher.Core.Entities;

namespace DTeacher.Core.Services;

public sealed record ReviewHistoryEntry(
    int FinalRating,
    double? Score,
    bool IsSelfEvalFallback,
    DateTimeOffset ReviewedAt
);

public sealed record MistakeStatus(
    bool IsActiveMistake,
    int ConsecutiveMasteryCount,
    int RequiredConsecutiveMasteries,
    int HistoricalMistakeCount,
    int? LastRating,
    double? LastScore,
    DateTimeOffset? LastReviewedAt
);

/// <summary>
/// Centralized rules for determining whether a knowledge item belongs in the Mistakes Book
/// and when it graduates out after consecutive mastery passes.
/// </summary>
public static class MistakePolicy
{
    public const int RequiredConsecutiveMasteries = 2;

    public static (double? Score, bool IsSelfEvalFallback) ParseEvaluationSummary(string? evaluationJson)
    {
        if (string.IsNullOrWhiteSpace(evaluationJson))
            return (null, false);

        try
        {
            using var doc = JsonDocument.Parse(evaluationJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                return (null, false);

            double? score = null;
            var isSelfEvalFallback = false;

            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (prop.Name.Equals("score", StringComparison.OrdinalIgnoreCase) &&
                    prop.Value.ValueKind == JsonValueKind.Number &&
                    prop.Value.TryGetDouble(out var sv))
                {
                    if (sv > 1.0 && sv <= 100.0)
                        sv /= 100.0;
                    score = Math.Clamp(sv, 0.0, 1.0);
                }
                else if (prop.Name.Equals("isSelfEvalFallback", StringComparison.OrdinalIgnoreCase))
                {
                    isSelfEvalFallback = prop.Value.ValueKind == JsonValueKind.True;
                }
            }

            return (score, isSelfEvalFallback);
        }
        catch
        {
            return (null, false);
        }
    }

    public static bool IsMasteryPass(ReviewHistoryEntry log) =>
        log.FinalRating >= 3 && (log.IsSelfEvalFallback || log.Score is null || log.Score.Value >= 0.75);

    public static bool IsMistakeReview(ReviewHistoryEntry log) =>
        log.FinalRating is 1 or 2 || (!log.IsSelfEvalFallback && log.Score is < 0.6);

    public static MistakeStatus Evaluate(
        MemoryStage state,
        int lapses,
        IReadOnlyList<ReviewHistoryEntry> logsNewestFirst)
    {
        var historicalMistakeCount = logsNewestFirst.Count(IsMistakeReview);
        var hasEverMistaken = lapses > 0 || state == MemoryStage.Relearning || historicalMistakeCount > 0;

        var consecutiveMasteryCount = 0;
        foreach (var log in logsNewestFirst)
        {
            if (IsMasteryPass(log))
                consecutiveMasteryCount++;
            else
                break;
        }

        var isActiveMistake = hasEverMistaken && consecutiveMasteryCount < RequiredConsecutiveMasteries;
        var latest = logsNewestFirst.Count > 0 ? logsNewestFirst[0] : null;

        return new MistakeStatus(
            IsActiveMistake: isActiveMistake,
            ConsecutiveMasteryCount: consecutiveMasteryCount,
            RequiredConsecutiveMasteries: RequiredConsecutiveMasteries,
            HistoricalMistakeCount: historicalMistakeCount,
            LastRating: latest?.FinalRating,
            LastScore: latest?.Score,
            LastReviewedAt: latest?.ReviewedAt);
    }
}
