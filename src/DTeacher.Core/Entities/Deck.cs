namespace DTeacher.Core.Entities;

public class Deck
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string ModuleType { get; set; } = "custom_generic";
    public int DailyNewLimit { get; set; } = 20;
    public double TargetRetention { get; set; } = 0.9;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<KnowledgeItem> Items { get; set; } = [];
}
