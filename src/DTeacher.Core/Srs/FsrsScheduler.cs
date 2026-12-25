using DTeacher.Core.Entities;

namespace DTeacher.Core.Srs;

public record MemorySnapshot(
    MemoryStage State,
    double Stability,
    double Difficulty,
    int ElapsedDays,
    int ScheduledDays,
    int Reps,
    int Lapses,
    DateTimeOffset? LastReviewAt,
    DateTimeOffset DueAt
);

/// <summary>
/// Pure C# implementation of the FSRS v5 spaced repetition algorithm.
/// </summary>
public sealed class FsrsScheduler
{
    private const double Decay = -0.5;
    private const double Factor = 19.0 / 81.0; // (0.9^(1/Decay) - 1)
    private const int MaxIntervalDays = 36500;
    private const double MinStability = 0.01;

    // FSRS v5 standard default weights (19 parameters).
    private static readonly double[] W =
    [
        0.40255, 1.18385, 3.173, 15.69105,
        7.1949, 0.5345, 1.4604, 0.0046,
        1.54575, 0.1192, 1.01925, 1.9395,
        0.11, 0.29605, 2.2698, 0.2315,
        2.9898, 0.51655, 0.6621
    ];

    public static MemorySnapshot CreateInitial(DateTimeOffset now) => new(
        State: MemoryStage.New,
        Stability: 0,
        Difficulty: 0,
        ElapsedDays: 0,
        ScheduledDays: 0,
        Reps: 0,
        Lapses: 0,
        LastReviewAt: null,
        DueAt: now
    );

    public static MemorySnapshot FromEntity(MemoryState state) => new(
        State: state.State,
        Stability: state.Stability,
        Difficulty: state.Difficulty,
        ElapsedDays: state.ElapsedDays,
        ScheduledDays: state.ScheduledDays,
        Reps: state.Reps,
        Lapses: state.Lapses,
        LastReviewAt: state.LastReviewAt,
        DueAt: state.DueAt
    );

    public static void ApplyToEntity(MemorySnapshot snapshot, MemoryState entity)
    {
        entity.State = snapshot.State;
        entity.Stability = snapshot.Stability;
        entity.Difficulty = snapshot.Difficulty;
        entity.ElapsedDays = snapshot.ElapsedDays;
        entity.ScheduledDays = snapshot.ScheduledDays;
        entity.Reps = snapshot.Reps;
        entity.Lapses = snapshot.Lapses;
        entity.LastReviewAt = snapshot.LastReviewAt;
        entity.DueAt = snapshot.DueAt;
    }

    public double Retrievability(double stability, double elapsedDays)
    {
        if (stability <= 0) return 0;
        var days = Math.Max(0, elapsedDays);
        return Math.Pow(1.0 + Factor * days / stability, Decay);
    }

    public int NextInterval(double stability, double targetRetention = 0.9)
    {
        var r = Math.Clamp(targetRetention, 0.7, 0.99);
        var s = Math.Max(MinStability, stability);
        var raw = s / Factor * (Math.Pow(r, 1.0 / Decay) - 1.0);
        return Math.Clamp((int)Math.Round(raw, MidpointRounding.AwayFromZero), 1, MaxIntervalDays);
    }

    public MemorySnapshot Review(
        MemorySnapshot current,
        int rating,
        DateTimeOffset now,
        double targetRetention = 0.9)
    {
        if (rating is < 1 or > 4)
            throw new ArgumentOutOfRangeException(nameof(rating), rating, "Rating must be between 1 and 4.");

        var r = Math.Clamp(targetRetention, 0.7, 0.99);
        var elapsedDays = current.LastReviewAt.HasValue
            ? Math.Max(0, (int)Math.Floor((now - current.LastReviewAt.Value).TotalDays))
            : 0;

        var reps = current.Reps + 1;
        var lapses = current.Lapses;

        if (current.State == MemoryStage.New)
        {
            var d = InitDifficulty(rating);
            var s = InitStability(rating);

            return rating switch
            {
                1 => new MemorySnapshot(
                    MemoryStage.Learning, s, d, elapsedDays, 0, reps, lapses + 1, now, now.AddMinutes(5)),
                2 => new MemorySnapshot(
                    MemoryStage.Learning, s, d, elapsedDays, 0, reps, lapses, now, now.AddMinutes(10)),
                3 => new MemorySnapshot(
                    MemoryStage.Review, s, d, elapsedDays,
                    Math.Max(1, NextInterval(s, r)), reps, lapses, now,
                    now.AddDays(Math.Max(1, NextInterval(s, r)))),
                4 => new MemorySnapshot(
                    MemoryStage.Review, s, d, elapsedDays,
                    Math.Max(4, NextInterval(s, r)), reps, lapses, now,
                    now.AddDays(Math.Max(4, NextInterval(s, r)))),
                _ => throw new ArgumentOutOfRangeException(nameof(rating))
            };
        }

        // Subsequent reviews (Learning, Relearning, Review)
        var currentD = current.Difficulty > 0 ? current.Difficulty : InitDifficulty(3);
        var currentS = Math.Max(MinStability, current.Stability > 0 ? current.Stability : InitStability(3));
        var newD = NextDifficulty(currentD, rating);

        if (rating == 1)
        {
            var retrievability = Retrievability(currentS, elapsedDays);
            var newS = elapsedDays == 0
                ? ShortTermStability(currentS, rating)
                : Math.Min(currentS, NextForgetStability(newD, currentS, retrievability));

            return new MemorySnapshot(
                MemoryStage.Relearning,
                Math.Max(MinStability, newS),
                newD,
                elapsedDays,
                0,
                reps,
                lapses + 1,
                now,
                now.AddMinutes(10));
        }

        if (elapsedDays == 0)
        {
            var shortS = ShortTermStability(currentS, rating);
            var interval = rating switch
            {
                2 => Math.Max(1, Math.Min(NextInterval(shortS, r), Math.Max(1, current.ScheduledDays))),
                3 => Math.Max(1, NextInterval(shortS, r)),
                4 => Math.Max(2, NextInterval(shortS, r)),
                _ => 1
            };

            return new MemorySnapshot(
                rating == 2 && current.State is MemoryStage.Learning or MemoryStage.Relearning
                    ? current.State
                    : MemoryStage.Review,
                shortS,
                newD,
                elapsedDays,
                rating == 2 && current.State is MemoryStage.Learning or MemoryStage.Relearning ? 0 : interval,
                reps,
                lapses,
                now,
                rating == 2 && current.State is MemoryStage.Learning or MemoryStage.Relearning
                    ? now.AddMinutes(10)
                    : now.AddDays(interval));
        }

        // Regular spaced recall (elapsedDays >= 1)
        var ret = Retrievability(currentS, elapsedDays);
        var sHard = NextRecallStability(newD, currentS, ret, 2);
        var sGood = NextRecallStability(newD, currentS, ret, 3);
        var sEasy = NextRecallStability(newD, currentS, ret, 4);

        var hardInterval = Math.Max(1, NextInterval(sHard, r));
        var goodInterval = Math.Max(hardInterval + 1, NextInterval(sGood, r));
        var easyInterval = Math.Max(goodInterval + 1, NextInterval(sEasy, r));

        var (finalS, finalInterval) = rating switch
        {
            2 => (sHard, hardInterval),
            3 => (sGood, goodInterval),
            4 => (sEasy, easyInterval),
            _ => throw new ArgumentOutOfRangeException(nameof(rating))
        };

        return new MemorySnapshot(
            MemoryStage.Review,
            Math.Max(MinStability, finalS),
            newD,
            elapsedDays,
            finalInterval,
            reps,
            lapses,
            now,
            now.AddDays(finalInterval));
    }

    public static int SuggestRating(double score, int hintUsedCount, int durationMs = 0)
    {
        if (score < 0.45 || hintUsedCount >= 3)
            return 1;
        if (score < 0.75 || hintUsedCount >= 1)
            return 2;
        if (score >= 0.95 && hintUsedCount == 0 && (durationMs <= 0 || durationMs <= 20_000))
            return 4;
        return 3;
    }

    public IReadOnlyDictionary<int, string> PreviewIntervals(
        MemorySnapshot current,
        DateTimeOffset now,
        double targetRetention = 0.9)
    {
        var result = new Dictionary<int, string>(4);
        for (var rating = 1; rating <= 4; rating++)
        {
            var next = Review(current, rating, now, targetRetention);
            result[rating] = FormatInterval(next.DueAt - now);
        }
        return result;
    }

    public static string FormatInterval(TimeSpan span)
    {
        if (span.TotalMinutes < 60)
        {
            var mins = Math.Max(1, (int)Math.Round(span.TotalMinutes));
            return $"{mins}分钟";
        }
        if (span.TotalHours < 24)
        {
            var hours = Math.Max(1, (int)Math.Round(span.TotalHours));
            return $"{hours}小时";
        }
        if (span.TotalDays < 30)
        {
            var days = Math.Max(1, (int)Math.Round(span.TotalDays));
            return $"{days}天";
        }
        if (span.TotalDays < 365)
        {
            var months = Math.Round(span.TotalDays / 30.0, 1);
            return $"{months:0.#}个月";
        }
        var years = Math.Round(span.TotalDays / 365.0, 1);
        return $"{years:0.#}年";
    }

    private static double InitStability(int rating) => Math.Max(MinStability, W[rating - 1]);

    private static double InitDifficulty(int rating)
    {
        var d = W[4] - Math.Exp(W[5] * (rating - 1)) + 1.0;
        return ClampDifficulty(d);
    }

    private static double NextDifficulty(double currentD, int rating)
    {
        var deltaD = -W[6] * (rating - 3);
        var linearDamping = deltaD * (10.0 - currentD) / 9.0;
        var nextD = currentD + linearDamping;
        var d0Easy = InitDifficulty(4);
        // Mean reversion toward d0(Easy)
        return ClampDifficulty(W[7] * d0Easy + (1.0 - W[7]) * nextD);
    }

    private static double ShortTermStability(double stability, int rating)
    {
        return Math.Max(MinStability, stability * Math.Exp(W[17] * (rating - 3 + W[18])));
    }

    private static double NextRecallStability(double d, double s, double r, int rating)
    {
        var hardPenalty = rating == 2 ? W[15] : 1.0;
        var easyBonus = rating == 4 ? W[16] : 1.0;
        var factor = Math.Exp(W[8])
            * (11.0 - d)
            * Math.Pow(s, -W[9])
            * (Math.Exp((1.0 - r) * W[10]) - 1.0)
            * hardPenalty
            * easyBonus;
        return Math.Max(MinStability, s * (1.0 + factor));
    }

    private static double NextForgetStability(double d, double s, double r)
    {
        var newS = W[11]
            * Math.Pow(d, -W[12])
            * (Math.Pow(s + 1.0, W[13]) - 1.0)
            * Math.Exp((1.0 - r) * W[14]);
        return Math.Max(MinStability, newS);
    }

    private static double ClampDifficulty(double d) => Math.Clamp(d, 1.0, 10.0);
}
