using System.Text.Json;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;

namespace DTeacher.Core.Modules;

public sealed record GenericPayload
{
    public string Prompt { get; init; } = string.Empty;
    public string Answer { get; init; } = string.Empty;
    public string Mnemonic { get; init; } = string.Empty;
    public List<string> KeyPoints { get; init; } = [];
    public string Notes { get; init; } = string.Empty;
    public string Extra { get; init; } = string.Empty;
}

public sealed class CustomGenericModule : ILearningModule
{
    public string ModuleType => "custom_generic";
    public string DisplayName => "通用自定义";
    public string Description => "任意自定义学科通用模块，支持闪卡自评或基于关键点的语义评分";
    public IReadOnlyList<QuizType> SupportedQuizTypes => [QuizType.Flashcard, QuizType.OpenQa];
    public QuizType DefaultQuizType => QuizType.Flashcard;

    public string GetPayloadSchemaJson() => """
    {
      "type": "object",
      "required": ["prompt", "answer"],
      "properties": {
        "prompt": { "type": "string", "label": "问题/正面" },
        "answer": { "type": "string", "label": "答案/背面" },
        "mnemonic": { "type": "string", "label": "记忆口诀/框架" },
        "keyPoints": { "type": "array", "label": "关键要点" },
        "notes": { "type": "string", "label": "备注" },
        "extra": { "type": "string", "label": "扩展信息" }
      }
    }
    """;

    public object GenerateQuiz(string title, string payloadJson, QuizType quizType)
    {
        var p = ModuleJson.DeserializeOrDefault<GenericPayload>(payloadJson);
        return new
        {
            quizType = quizType.ToString(),
            prompt = string.IsNullOrWhiteSpace(p.Prompt) ? title : p.Prompt,
            keyPointCount = p.KeyPoints.Count
        };
    }

    public async Task<EvaluationResult> EvaluateAsync(
        string title,
        string payloadJson,
        QuizType quizType,
        string userAnswer,
        int hintUsedCount,
        IAiRouter aiRouter,
        CancellationToken ct = default)
    {
        var p = ModuleJson.DeserializeOrDefault<GenericPayload>(payloadJson);
        var answer = (userAnswer ?? string.Empty).Trim();

        if (quizType == QuizType.OpenQa && string.IsNullOrWhiteSpace(answer))
        {
            return new EvaluationResult(
                0.0,
                "incorrect",
                [],
                p.KeyPoints.Count > 0 ? p.KeyPoints : [$"参考答案：{p.Answer}"],
                $"未作答。参考答案：{p.Answer}",
                string.IsNullOrWhiteSpace(p.Notes) ? null : p.Notes,
                1,
                UsedLlm: false);
        }

        if (quizType == QuizType.OpenQa && (!string.IsNullOrWhiteSpace(p.Answer) || p.KeyPoints.Count > 0) && aiRouter.IsConfigured)
        {
            var systemPrompt = """
            你是学习助手判分老师。请对照关键要点评估用户回答，仅返回 JSON：
            {"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简短点评"}
            """;
            var keyPointsText = p.KeyPoints.Count > 0
                ? string.Join("；", p.KeyPoints)
                : "（未单独列出，请直接对照标准答案评估核心语义）";
            var userPrompt = $"问题：{p.Prompt}\n标准答案：{p.Answer}\n关键点：{keyPointsText}\n用户回答：{answer}";

            var res = await aiRouter.CompleteJsonAsync([new("system", systemPrompt), new("user", userPrompt)], false, ct, scene: "答题判分");
            if (res.Success && !string.IsNullOrWhiteSpace(res.RawJson))
            {
                try
                {
                    using var doc = JsonDocument.Parse(ModuleJson.StripCodeFences(res.RawJson));
                    var root = doc.RootElement;
                    var score = root.TryGetProperty("score", out var s) && s.TryGetDouble(out var sv)
                        ? ModuleJson.NormalizeScore(sv)
                        : 0.5;
                    var verdict = ModuleJson.NormalizeVerdict(ModuleJson.GetStringProp(root, "verdict"), score);
                    return new EvaluationResult(
                        score,
                        verdict,
                        ModuleJson.GetStringListProp(root, "matchedPoints"),
                        ModuleJson.GetStringListProp(root, "missedPoints"),
                        ModuleJson.GetStringProp(root, "feedback"),
                        null,
                        FsrsScheduler.SuggestRating(score, hintUsedCount),
                        UsedLlm: true);
                }
                catch
                {
                    // Fall through to self-eval
                }
            }
        }

        return new EvaluationResult(
            0.5,
            "partial",
            [],
            p.KeyPoints,
            $"请对照参考答案进行自评：{p.Answer}",
            string.IsNullOrWhiteSpace(p.Notes) ? null : p.Notes,
            FsrsScheduler.SuggestRating(0.5, hintUsedCount),
            UsedLlm: false,
            IsSelfEvalFallback: true);
    }

    public Task<string> BuildHintAsync(
        string title, string payloadJson, int level, IAiRouter aiRouter, CancellationToken ct = default)
    {
        var p = ModuleJson.DeserializeOrDefault<GenericPayload>(payloadJson);
        var hint = Math.Clamp(level, 1, 3) switch
        {
            1 => !string.IsNullOrWhiteSpace(p.Mnemonic)
                ? $"记忆骨架：{p.Mnemonic}"
                : (p.KeyPoints.Count > 0 ? $"共有 {p.KeyPoints.Count} 个关键点。" : "回想最核心的一句话定义。"),
            2 => p.KeyPoints.Count > 0 ? $"第一要点提示：{p.KeyPoints[0]}" : (string.IsNullOrWhiteSpace(p.Notes) ? "尝试用自己的话举个例子。" : p.Notes),
            _ => p.Answer.Length > 35 ? $"参考开头：{p.Answer[..35]}..." : $"参考答案：{p.Answer}"
        };
        return Task.FromResult(hint);
    }

    public string NormalizeImportPayload(string rawJson)
    {
        var p = ModuleJson.DeserializeOrDefault<GenericPayload>(rawJson);
        if (string.IsNullOrWhiteSpace(p.Prompt) && string.IsNullOrWhiteSpace(p.Answer))
            throw new ArgumentException("通用模块必须提供 prompt 或 answer 字段。");
        return ModuleJson.Serialize(p);
    }
}
