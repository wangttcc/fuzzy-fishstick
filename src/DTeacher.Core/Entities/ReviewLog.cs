using DTeacher.Core.Modules;

namespace DTeacher.Core.Entities;

public class ReviewLog
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string SessionId { get; set; } = string.Empty;
    public string ItemId { get; set; } = string.Empty;
    public QuizType QuizType { get; set; } = QuizType.Flashcard;
    public string PromptSnapshot { get; set; } = string.Empty;
    public string UserAnswer { get; set; } = string.Empty;
    public int HintUsedCount { get; set; }
    public string EvaluationJson { get; set; } = "{}";
    public string FollowupHistoryJson { get; set; } = "[]";
    public int SuggestedRating { get; set; }
    public int FinalRating { get; set; }
    public int DurationMs { get; set; }
    public DateTimeOffset ReviewedAt { get; set; } = DateTimeOffset.UtcNow;

    public StudySession? Session { get; set; }
    public KnowledgeItem? Item { get; set; }
}
