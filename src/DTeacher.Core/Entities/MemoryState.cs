namespace DTeacher.Core.Entities;

public class MemoryState
{
    public string ItemId { get; set; } = string.Empty;
    public MemoryStage State { get; set; } = MemoryStage.New;
    public double Stability { get; set; }
    public double Difficulty { get; set; }
    public int ElapsedDays { get; set; }
    public int ScheduledDays { get; set; }
    public int Reps { get; set; }
    public int Lapses { get; set; }
    public DateTimeOffset? LastReviewAt { get; set; }
    public DateTimeOffset DueAt { get; set; } = DateTimeOffset.UtcNow;

    public KnowledgeItem? Item { get; set; }
}
