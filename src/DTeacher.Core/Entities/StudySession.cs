namespace DTeacher.Core.Entities;

public class StudySession
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public StudyMode Mode { get; set; } = StudyMode.Daily;
    public string? DeckId { get; set; }
    public string FilterJson { get; set; } = "{}";
    public string QueueJson { get; set; } = "[]";
    public int TotalCount { get; set; }
    public int CompletedCount { get; set; }
    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? FinishedAt { get; set; }

    public List<ReviewLog> ReviewLogs { get; set; } = [];
}
