using DTeacher.Core.Services;

namespace DTeacher.Core.Modules;

public enum QuizType
{
    Flashcard,
    Spell,
    OpenQa,
    Complexity,
    CodeRecall,
    Feynman
}

public record RubricPoint(string Key, string Description, double Weight = 1.0);

public record EvaluationResult(
    double Score,
    string Verdict,
    IReadOnlyList<string> MatchedPoints,
    IReadOnlyList<string> MissedPoints,
    string Feedback,
    string? Mnemonic,
    int SuggestedRating,
    bool UsedLlm = false,
    bool IsSelfEvalFallback = false
);

public interface ILearningModule
{
    string ModuleType { get; }
    string DisplayName { get; }
    string Description { get; }
    IReadOnlyList<QuizType> SupportedQuizTypes { get; }
    QuizType DefaultQuizType { get; }

    string GetPayloadSchemaJson();

    object GenerateQuiz(string title, string payloadJson, QuizType quizType);

    Task<EvaluationResult> EvaluateAsync(
        string title,
        string payloadJson,
        QuizType quizType,
        string userAnswer,
        int hintUsedCount,
        IAiRouter aiRouter,
        CancellationToken ct = default);

    Task<string> BuildHintAsync(
        string title,
        string payloadJson,
        int level,
        IAiRouter aiRouter,
        CancellationToken ct = default);

    IReadOnlyList<ChatMessageDto> BuildFollowupMessages(
        string title,
        string payloadJson,
        string userAnswer,
        EvaluationResult evaluation,
        IReadOnlyList<ChatMessageDto> history) => [];

    string NormalizeImportPayload(string rawJson);
}
