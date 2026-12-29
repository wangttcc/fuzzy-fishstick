using System.Text.Json;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;

namespace DTeacher.Core.Modules;

public sealed record RubricQaPayload
{
    public string Question { get; init; } = string.Empty;
    public string AnswerSummary { get; init; } = string.Empty;
    public string Mnemonic { get; init; } = string.Empty;
    public List<RubricPoint> RubricPoints { get; init; } = [];
    public List<string> Pitfalls { get; init; } = [];
    public List<string> FollowUps { get; init; } = [];
    public string CodeSnippet { get; init; } = string.Empty;
}

public abstract class RubricQaModuleBase : ILearningModule
{
    public abstract string ModuleType { get; }
    public abstract string DisplayName { get; }
    public abstract string Description { get; }
    protected abstract string DomainRoleName { get; }

    public IReadOnlyList<QuizType> SupportedQuizTypes => [QuizType.OpenQa, QuizType.Flashcard, QuizType.Feynman];
    public QuizType DefaultQuizType => QuizType.OpenQa;

    public string GetPayloadSchemaJson() => """
    {
      "type": "object",
      "required": ["question", "answerSummary"],
      "properties": {
        "question": { "type": "string", "label": "面试问题" },
        "answerSummary": { "type": "string", "label": "参考答案（结构化易背版）" },
        "mnemonic": { "type": "string", "label": "记忆口诀/框架" },
        "rubricPoints": { "type": "array", "label": "得分要点 (key/description/weight)" },
        "pitfalls": { "type": "array", "label": "常见易错点" },
        "followUps": { "type": "array", "label": "追问方向" },
        "codeSnippet": { "type": "string", "label": "示例代码" }
      }
    }
    """;

    public object GenerateQuiz(string title, string payloadJson, QuizType quizType)
    {
        var p = ModuleJson.DeserializeOrDefault<RubricQaPayload>(payloadJson);
        var question = string.IsNullOrWhiteSpace(p.Question) ? title : p.Question;

        var instruction = quizType switch
        {
            QuizType.Feynman => "请用费曼讲解法：假装向初学者用通俗类比讲清楚原理，避免空洞术语堆砌。",
            QuizType.Flashcard => "先在脑海里组织完整要点，再简要写出核心结论后对照自评。",
            _ => "请结合底层原理与工程实践要点作答，系统将按得分点进行语义判分。"
        };

        // NEVER leak answerSummary, rubricPoints, pitfalls, or codeSnippet
        return new
        {
            quizType = quizType.ToString(),
            question,
            rubricCount = p.RubricPoints.Count,
            instruction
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
        var p = ModuleJson.DeserializeOrDefault<RubricQaPayload>(payloadJson);
        var question = string.IsNullOrWhiteSpace(p.Question) ? title : p.Question;
        var answer = (userAnswer ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(answer))
        {
            return new EvaluationResult(
                0.0,
                "incorrect",
                [],
                p.RubricPoints.Select(r => $"{r.Key}：{r.Description}").ToList(),
                $"未作答。参考核心：{p.AnswerSummary}",
                null,
                1,
                UsedLlm: false);
        }

        if (aiRouter.IsConfigured)
        {
            var rubricText = p.RubricPoints.Count > 0
                ? string.Join("\n", p.RubricPoints.Select(r => $"- [{r.Key}] (权重{r.Weight}): {r.Description}"))
                : $"- 参考答案精要：{p.AnswerSummary}";

            var pitfallsText = p.Pitfalls.Count > 0
                ? string.Join("\n", p.Pitfalls.Select(x => $"- {x}"))
                : "无";

            var systemPrompt = $$"""
            你是严谨的{{DomainRoleName}}面试官与批改老师。
            请严格对照评分要点（Rubric）对用户回答进行语义判分，允许同义表达，不要因为措辞不同扣分，但也不要放过核心机制遗漏或概念错误。
            {{(quizType == QuizType.Feynman ? "本次为费曼讲解模式，同时评估表达是否清晰通俗。" : "")}}
            请仅返回合法 JSON，不要包含 Markdown 代码块，格式如下：
            {
              "score": 0.0,
              "verdict": "correct | partial | incorrect",
              "matchedPoints": ["命中的要点"],
              "missedPoints": ["遗漏或错误的要点"],
              "feedback": "简明点评与纠正（2-4句）",
              "mnemonic": "可选助记口诀或类比"
            }
            """;

            var userPrompt = $"""
            【题目】{question}
            【标准答案精要】{p.AnswerSummary}
            【评分要点】
            {rubricText}
            【常见易错点】
            {pitfallsText}
            【用户回答】
            {answer}
            """;

            var aiResult = await aiRouter.CompleteJsonAsync(
                [new("system", systemPrompt), new("user", userPrompt)],
                useReasoner: false,
                ct,
                scene: "答题判分");

            if (aiResult.Success && !string.IsNullOrWhiteSpace(aiResult.RawJson))
            {
                var parsed = ParseRubricResult(aiResult.RawJson, hintUsedCount);
                if (parsed is not null) return parsed;
            }
        }

        // Offline / error graceful fallback to self-evaluation mode
        var fallbackMnemonic = !string.IsNullOrWhiteSpace(p.Mnemonic)
            ? (p.Pitfalls.Count > 0 ? $"记忆口诀：{p.Mnemonic}｜易错提醒：{string.Join("；", p.Pitfalls)}" : $"记忆口诀：{p.Mnemonic}")
            : (p.Pitfalls.Count > 0 ? $"易错提醒：{string.Join("；", p.Pitfalls)}" : null);

        return new EvaluationResult(
            0.5,
            "partial",
            [],
            p.RubricPoints.Select(r => $"{r.Key}：{r.Description}").ToList(),
            $"当前 AI 判分暂不可用，已自动切换为自评模式。请对照参考答案与要点自行选择 1~4 评级。\n参考：{p.AnswerSummary}",
            fallbackMnemonic,
            FsrsScheduler.SuggestRating(0.5, hintUsedCount),
            UsedLlm: false,
            IsSelfEvalFallback: true);
    }

    public Task<string> BuildHintAsync(
        string title, string payloadJson, int level, IAiRouter aiRouter, CancellationToken ct = default)
    {
        var p = ModuleJson.DeserializeOrDefault<RubricQaPayload>(payloadJson);
        var clamped = Math.Clamp(level, 1, 3);

        string hint;
        if (clamped == 1 && !string.IsNullOrWhiteSpace(p.Mnemonic))
        {
            hint = $"记忆骨架：{p.Mnemonic}";
        }
        else if (p.RubricPoints.Count == 0)
        {
            hint = clamped switch
            {
                1 => "方向提示：请先交代核心概念定义与解决什么问题。",
                2 => "关键线索：补充底层数据结构/执行流程与关键权衡。",
                _ => p.AnswerSummary.Length > 40 ? $"半答案脚手架：{p.AnswerSummary[..40]}..." : $"半答案脚手架：{p.AnswerSummary}"
            };
        }
        else
        {
            hint = clamped switch
            {
                1 => $"建议围绕 {p.RubricPoints.Count} 个核心维度展开：{string.Join("、", p.RubricPoints.Select(r => r.Key))}。",
                2 => $"关键线索：{string.Join("；", p.RubricPoints.Take(2).Select(r => $"{r.Key}（{Shorten(r.Description, 28)}）"))}" +
                     (p.Pitfalls.Count > 0 ? $"｜避坑：{Shorten(p.Pitfalls[0], 24)}" : ""),
                _ => $"脚手架：{string.Join("；", p.RubricPoints.Select(r => $"{r.Key} -> {Shorten(r.Description, 34)}"))}"
            };
        }

        return Task.FromResult(hint);
    }

    public IReadOnlyList<ChatMessageDto> BuildFollowupMessages(
        string title,
        string payloadJson,
        string userAnswer,
        EvaluationResult evaluation,
        IReadOnlyList<ChatMessageDto> history)
    {
        var p = ModuleJson.DeserializeOrDefault<RubricQaPayload>(payloadJson);
        var question = string.IsNullOrWhiteSpace(p.Question) ? title : p.Question;
        var followUpHints = p.FollowUps.Count > 0 ? string.Join("；", p.FollowUps) : "深入底层实现、并发边界与工程权衡";

        var messages = new List<ChatMessageDto>
        {
            new("system", $"""
            你是经验丰富的{DomainRoleName}资深面试官兼导师“D老师”。
            当前知识点：{title}
            原问题：{question}
            标准精要：{p.AnswerSummary}
            推荐追问方向：{followUpHints}
            要求：回答精炼直击本质；若用户在追问，请先给出清晰解释，再视情况抛出一道更深一层的连环追问（不超过1道）。
            """),
            new("user", $"我刚才的回答是：{userAnswer}"),
            new("assistant", $"你的初步得分 {evaluation.Score:P0}。{evaluation.Feedback}")
        };

        messages.AddRange(history);
        return messages;
    }

    public string NormalizeImportPayload(string rawJson)
    {
        var p = ModuleJson.DeserializeOrDefault<RubricQaPayload>(rawJson);
        if (string.IsNullOrWhiteSpace(p.Question) && string.IsNullOrWhiteSpace(p.AnswerSummary))
            throw new ArgumentException($"{DisplayName} 模块必须提供 question 或 answerSummary 字段。");
        return ModuleJson.Serialize(p);
    }

    private static EvaluationResult? ParseRubricResult(string rawJson, int hintUsedCount)
    {
        try
        {
            using var doc = JsonDocument.Parse(ModuleJson.StripCodeFences(rawJson));
            var root = doc.RootElement;
            var score = root.TryGetProperty("score", out var s) && s.TryGetDouble(out var sv)
                ? ModuleJson.NormalizeScore(sv)
                : 0.5;
            var verdict = ModuleJson.NormalizeVerdict(ModuleJson.GetStringProp(root, "verdict"), score);

            var matched = ModuleJson.GetStringListProp(root, "matchedPoints");
            var missed = ModuleJson.GetStringListProp(root, "missedPoints");
            var feedback = ModuleJson.GetStringProp(root, "feedback");
            var mnemonic = ModuleJson.GetStringProp(root, "mnemonic");

            return new EvaluationResult(
                score,
                verdict,
                matched,
                missed,
                feedback,
                string.IsNullOrWhiteSpace(mnemonic) ? null : mnemonic,
                FsrsScheduler.SuggestRating(score, hintUsedCount),
                UsedLlm: true);
        }
        catch
        {
            return null;
        }
    }

    private static string Shorten(string text, int maxLen) =>
        text.Length <= maxLen ? text : text[..maxLen] + "...";
}
