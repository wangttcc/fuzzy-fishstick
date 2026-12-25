using DTeacher.Core.Entities;
using DTeacher.Core.Services;

namespace DTeacher.Core.Tests;

public sealed class SessionOrchestratorTests
{
    private readonly SessionOrchestrator _orchestrator = new();
    private readonly DateTimeOffset _now = new(2026, 12, 24, 8, 0, 0, TimeSpan.Zero);

    [Fact]
    public void BuildQueue_PrioritizesRelearningThenDueThenNewWithCap()
    {
        var candidates = new[]
        {
            new QueueCandidate("new-1", "d1", MemoryStage.New, _now, null, _now.AddMinutes(-10), 0, null),
            new QueueCandidate("new-2", "d1", MemoryStage.New, _now, null, _now.AddMinutes(-9), 0, null),
            new QueueCandidate("new-3", "d1", MemoryStage.New, _now, null, _now.AddMinutes(-8), 0, null),
            new QueueCandidate("due-normal", "d1", MemoryStage.Review, _now.AddDays(-1), _now.AddDays(-5), _now.AddDays(-20), 0, 3),
            new QueueCandidate("due-relearn", "d1", MemoryStage.Relearning, _now.AddHours(-1), _now.AddDays(-2), _now.AddDays(-30), 3, 1),
            new QueueCandidate("future-ok", "d1", MemoryStage.Review, _now.AddDays(5), _now.AddDays(-1), _now.AddDays(-10), 0, 4)
        };

        var queue = _orchestrator.BuildQueue(candidates, StudyMode.Daily, dailyNewLimit: 2, limit: null, _now);

        Assert.Equal(["due-relearn", "due-normal", "new-1", "new-2"], queue);
    }

    [Fact]
    public void BuildQueue_CramMode_IncludesNonDueOrderedByLapses()
    {
        var candidates = new[]
        {
            new QueueCandidate("a", "d1", MemoryStage.Review, _now.AddDays(10), _now.AddDays(-1), _now.AddDays(-10), 1, 3),
            new QueueCandidate("b", "d1", MemoryStage.Review, _now.AddDays(20), _now.AddDays(-2), _now.AddDays(-10), 4, 1),
            new QueueCandidate("c", "d1", MemoryStage.New, _now, null, _now, 0, null)
        };

        var queue = _orchestrator.BuildQueue(candidates, StudyMode.Cram, dailyNewLimit: 1, limit: null, _now);

        Assert.Equal(["b", "a", "c"], queue);
    }
}
