using DTeacher.Core.Entities;
using DTeacher.Core.Srs;

namespace DTeacher.Core.Tests;

public sealed class FsrsSchedulerTests
{
    private readonly FsrsScheduler _scheduler = new();
    private readonly DateTimeOffset _now = new(2026, 12, 24, 8, 0, 0, TimeSpan.Zero);

    [Fact]
    public void CreateInitial_ReturnsNewCardDueNow()
    {
        var snap = FsrsScheduler.CreateInitial(_now);

        Assert.Equal(MemoryStage.New, snap.State);
        Assert.Equal(0, snap.Reps);
        Assert.Equal(0, snap.Lapses);
        Assert.Null(snap.LastReviewAt);
        Assert.Equal(_now, snap.DueAt);
    }

    [Fact]
    public void Retrievability_DecaysWithinBounds()
    {
        Assert.Equal(0, _scheduler.Retrievability(0, 5));
        var r0 = _scheduler.Retrievability(5.0, 0);
        var r5 = _scheduler.Retrievability(5.0, 5);
        var r30 = _scheduler.Retrievability(5.0, 30);

        Assert.Equal(1.0, r0, 5);
        Assert.InRange(r5, 0.85, 0.95);
        Assert.True(r30 < r5 && r30 > 0);
    }

    [Fact]
    public void NewCard_TransitionsMatchRatings()
    {
        var initial = FsrsScheduler.CreateInitial(_now);

        var again = _scheduler.Review(initial, 1, _now);
        var hard = _scheduler.Review(initial, 2, _now);
        var good = _scheduler.Review(initial, 3, _now);
        var easy = _scheduler.Review(initial, 4, _now);

        Assert.Equal(MemoryStage.Learning, again.State);
        Assert.Equal(1, again.Lapses);
        Assert.Equal(_now.AddMinutes(5), again.DueAt);

        Assert.Equal(MemoryStage.Learning, hard.State);
        Assert.Equal(0, hard.Lapses);
        Assert.Equal(_now.AddMinutes(10), hard.DueAt);

        Assert.Equal(MemoryStage.Review, good.State);
        Assert.True(good.ScheduledDays >= 1);

        Assert.Equal(MemoryStage.Review, easy.State);
        Assert.True(easy.ScheduledDays >= 4);
        Assert.True(easy.ScheduledDays > good.ScheduledDays);
    }

    [Fact]
    public void ReviewCard_IntervalsAreMonotonic_AndLapseEntersRelearning()
    {
        var initial = FsrsScheduler.CreateInitial(_now);
        var afterFirst = _scheduler.Review(initial, 3, _now);
        var later = _now.AddDays(afterFirst.ScheduledDays);

        var again = _scheduler.Review(afterFirst, 1, later);
        var hard = _scheduler.Review(afterFirst, 2, later);
        var good = _scheduler.Review(afterFirst, 3, later);
        var easy = _scheduler.Review(afterFirst, 4, later);

        Assert.Equal(MemoryStage.Relearning, again.State);
        Assert.Equal(afterFirst.Lapses + 1, again.Lapses);
        Assert.Equal(later.AddMinutes(10), again.DueAt);

        Assert.True(hard.ScheduledDays >= 1);
        Assert.True(good.ScheduledDays > hard.ScheduledDays);
        Assert.True(easy.ScheduledDays > good.ScheduledDays);
    }

    [Fact]
    public void SameDayReview_UsesShortTermStability()
    {
        var initial = FsrsScheduler.CreateInitial(_now);
        var first = _scheduler.Review(initial, 3, _now);
        var sameDay = _scheduler.Review(first, 3, _now.AddHours(2));

        Assert.Equal(0, sameDay.ElapsedDays);
        Assert.Equal(2, sameDay.Reps);
        Assert.True(sameDay.Stability > 0);
    }

    [Theory]
    [InlineData(0.20, 0, 5000, 1)]
    [InlineData(0.95, 3, 5000, 1)]
    [InlineData(0.55, 0, 5000, 2)]
    [InlineData(0.90, 1, 5000, 2)]
    [InlineData(0.85, 0, 10000, 3)]
    [InlineData(0.98, 0, 30000, 3)]
    [InlineData(0.98, 0, 8000, 4)]
    public void SuggestRating_FollowsScoreAndHintRules(double score, int hints, int durationMs, int expected)
    {
        Assert.Equal(expected, FsrsScheduler.SuggestRating(score, hints, durationMs));
    }

    [Fact]
    public void PreviewIntervals_ReturnsLabelsForAllFourRatings()
    {
        var initial = FsrsScheduler.CreateInitial(_now);
        var previews = _scheduler.PreviewIntervals(initial, _now);

        Assert.Equal(4, previews.Count);
        Assert.All(previews.Values, v => Assert.False(string.IsNullOrWhiteSpace(v)));
    }
}
