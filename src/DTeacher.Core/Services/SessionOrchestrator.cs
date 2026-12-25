using DTeacher.Core.Entities;

namespace DTeacher.Core.Services;

public record QueueCandidate(
    string ItemId,
    string DeckId,
    MemoryStage State,
    DateTimeOffset DueAt,
    DateTimeOffset? LastReviewAt,
    DateTimeOffset CreatedAt,
    int Lapses,
    int? LastFinalRating
);

public sealed class SessionOrchestrator
{
    public IReadOnlyList<string> BuildQueue(
        IEnumerable<QueueCandidate> candidates,
        StudyMode mode,
        int dailyNewLimit,
        int? limit,
        DateTimeOffset now)
    {
        var list = candidates.ToList();
        if (list.Count == 0) return [];

        IEnumerable<QueueCandidate> ordered;

        if (mode == StudyMode.Cram)
        {
            ordered = list
                .OrderByDescending(c => c.Lapses)
                .ThenByDescending(c => c.LastFinalRating == 1)
                .ThenBy(c => c.LastReviewAt ?? DateTimeOffset.MinValue)
                .ThenBy(c => c.CreatedAt);
        }
        else
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var queue = new List<QueueCandidate>();

            // 1. Due review/learning/relearning items (overdue duration + lapses desc)
            var due = list
                .Where(c => c.State != MemoryStage.New && c.DueAt <= now)
                .OrderByDescending(c => c.State == MemoryStage.Relearning)
                .ThenByDescending(c => c.Lapses)
                .ThenByDescending(c => (now - c.DueAt).TotalSeconds);

            foreach (var item in due)
            {
                if (seen.Add(item.ItemId))
                    queue.Add(item);
            }

            // 2. Recent high-risk reinforcement items
            var risk = list
                .Where(c => c.State == MemoryStage.Relearning || c.LastFinalRating == 1)
                .OrderByDescending(c => c.Lapses)
                .ThenByDescending(c => c.LastReviewAt ?? DateTimeOffset.MinValue);

            foreach (var item in risk)
            {
                if (seen.Add(item.ItemId))
                    queue.Add(item);
            }

            // 3. New items capped by dailyNewLimit
            var newCap = Math.Max(0, dailyNewLimit);
            var newItems = list
                .Where(c => c.State == MemoryStage.New)
                .OrderBy(c => c.CreatedAt)
                .Take(newCap);

            foreach (var item in newItems)
            {
                if (seen.Add(item.ItemId))
                    queue.Add(item);
            }

            ordered = queue;
        }

        if (limit is > 0)
            ordered = ordered.Take(limit.Value);

        return ordered.Select(c => c.ItemId).ToList();
    }
}
