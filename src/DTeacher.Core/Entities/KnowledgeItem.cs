namespace DTeacher.Core.Entities;

public class KnowledgeItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string DeckId { get; set; } = string.Empty;
    public string ModuleType { get; set; } = "custom_generic";
    public string Title { get; set; } = string.Empty;
    public string TagsJson { get; set; } = "[]";
    public string PayloadJson { get; set; } = "{}";
    public int DifficultyHint { get; set; } = 3;
    public string? SourceRef { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Deck? Deck { get; set; }
    public MemoryState? MemoryState { get; set; }
    public List<ReviewLog> ReviewLogs { get; set; } = [];
}
