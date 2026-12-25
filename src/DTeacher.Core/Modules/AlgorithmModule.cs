using System.Text.Json;
using System.Text.RegularExpressions;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;

namespace DTeacher.Core.Modules;

public sealed record AlgorithmPayload
{
    public string Name { get; init; } = string.Empty;
    public string Pattern { get; init; } = string.Empty;
    public string Difficulty { get; init; } = "Medium";
    public string CoreIdea { get; init; } = string.Empty;
    public string TimeComplexity { get; init; } = string.Empty;
    public string SpaceComplexity { get; init; } = string.Empty;
    public List<string> EdgeCases { get; init; } = [];
    public string TemplateCode { get; init; } = string.Empty;
    public string Language { get; init; } = "csharp";
}

public sealed class AlgorithmModule : ILearningModule
{
    public string ModuleType => "algorithm";
    public string DisplayName => "算法题";
    public string Description => "复杂度快答（纯 C# 规则归一化）、核心思路与模板代码默写语义判分";
    public IReadOnlyList<QuizType> SupportedQuizTypes => [QuizType.OpenQa, QuizType.Complexity, QuizType.CodeRecall];
    public QuizType DefaultQuizType => QuizType.OpenQa;

    public string GetPayloadSchemaJson() => """
    {
      "type": "object",
      "required": ["name", "coreIdea"],
      "properties": {
        "name": { "type": "string", "label": "题目名称" },
        "pattern": { "type": "string", "label": "算法套路" },
        "difficulty": { "type": "string", "label": "难度" },
        "coreIdea": { "type": "string", "label": "核心思路" },
        "timeComplexity": { "type": "string", "label": "时间复杂度" },
        "spaceComplexity": { "type": "string", "label": "空间复杂度" },
        "edgeCases": { "type": "array", "label": "边界条件" },
        "templateCode": { "type": "string", "label": "模板代码" },
        "language": { "type": "string", "label": "语言" }
      }
    }
    """;

    public object GenerateQuiz(string title, string payloadJson, QuizType quizType)
    {
        var p = ModuleJson.DeserializeOrDefault<AlgorithmPayload>(payloadJson);
        var name = string.IsNullOrWhiteSpace(p.Name) ? title : p.Name;

        var instruction = quizType switch
        {
            QuizType.Complexity => "请写出该算法最优解的时间复杂度与空间复杂度（示例格式：O(n), O(1)）。",
            QuizType.CodeRecall => $"请用 {p.Language} 默写核心模板代码，并标注关键边界处理。",
            _ => "请简述核心解题思路、状态/指针维护方式以及至少 2 个边界条件。"
        };

        // NEVER leak coreIdea, timeComplexity, spaceComplexity, or templateCode
        return new
        {
            quizType = quizType.ToString(),
            name,
            difficulty = p.Difficulty,
            language = p.Language,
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
        var p = ModuleJson.DeserializeOrDefault<AlgorithmPayload>(payloadJson);
        var name = string.IsNullOrWhiteSpace(p.Name) ? title : p.Name;
        var answer = (userAnswer ?? string.Empty).Trim();

        if (quizType == QuizType.Complexity)
            return EvaluateComplexity(p, answer, hintUsedCount);

        if (string.IsNullOrWhiteSpace(answer))
        {
            return new EvaluationResult(
                0.0, "incorrect", [], [$"核心思路：{p.CoreIdea}"],
                $"未作答。套路：**{p.Pattern}**｜复杂度：时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}。",
                null, 1, UsedLlm: false);
        }

        if (aiRouter.IsConfigured)
        {
            var modeHint = quizType == QuizType.CodeRecall ? "重点检查代码逻辑正确性、循环边界与数据结构用法" : "重点检查解题套路、不变量维护与边界条件";
            var systemPrompt = $$"""
            你是算法面试官。{{modeHint}}。
            请仅返回合法 JSON，不要包含 Markdown 代码块：
            {"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简明点评"}
            """;

            var userPrompt = $"""
            题目：{name}（套路：{p.Pattern}）
            核心思路：{p.CoreIdea}
            复杂度：时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}
            边界条件：{string.Join("；", p.EdgeCases)}
            模板代码：
            {p.TemplateCode}

            用户回答：
            {answer}
            """;

            var res = await aiRouter.CompleteJsonAsync(
                [new("system", systemPrompt), new("user", userPrompt)],
                useReasoner: false,
                ct,
                scene: "答题判分");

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
                    // Fall through to self-eval fallback
                }
            }
        }

        return new EvaluationResult(
            0.5, "partial", [], [$"核心思路：{p.CoreIdea}"],
            $"当前 AI 判分暂不可用，已切换自评模式。时间 {p.TimeComplexity} / 空间 {p.SpaceComplexity}。",
            p.EdgeCases.Count > 0 ? $"边界提醒：{string.Join("；", p.EdgeCases)}" : null,
            FsrsScheduler.SuggestRating(0.5, hintUsedCount),
            UsedLlm: false, IsSelfEvalFallback: true);
    }

    private static EvaluationResult EvaluateComplexity(AlgorithmPayload p, string userAnswer, int hintUsedCount)
    {
        var matches = Regex.Matches(userAnswer, @"O\s*\([^)]+\)", RegexOptions.IgnoreCase)
            .Select(m => NormalizeBigO(m.Value))
            .ToList();

        var expectedTime = NormalizeBigO(p.TimeComplexity);
        var expectedSpace = NormalizeBigO(p.SpaceComplexity);

        var timeHit = !string.IsNullOrEmpty(expectedTime) && matches.Count >= 1 && matches[0] == expectedTime;
        var spaceHit = !string.IsNullOrEmpty(expectedSpace) && matches.Count >= 2 && matches[1] == expectedSpace;

        // If user provided only 1 token and we also matched space separately, check exact single match
        if (!timeHit && matches.Contains(expectedTime)) timeHit = true;
        if (!spaceHit && matches.Count >= 2 && matches.Contains(expectedSpace)) spaceHit = true;

        var matched = new List<string>();
        var missed = new List<string>();
        if (timeHit) matched.Add($"时间复杂度正确：{p.TimeComplexity}");
        else missed.Add($"时间复杂度应为：{p.TimeComplexity}");

        if (spaceHit) matched.Add($"空间复杂度正确：{p.SpaceComplexity}");
        else missed.Add($"空间复杂度应为：{p.SpaceComplexity}");

        var score = (timeHit ? 0.5 : 0.0) + (spaceHit ? 0.5 : 0.0);
        var verdict = score >= 1.0 ? "correct" : score >= 0.5 ? "partial" : "incorrect";

        return new EvaluationResult(
            score,
            verdict,
            matched,
            missed,
            score >= 1.0
                ? $"复杂度完全正确！时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}。"
                : $"参考最优复杂度：时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}。",
            null,
            FsrsScheduler.SuggestRating(score, hintUsedCount),
            UsedLlm: false);
    }

    public static string NormalizeBigO(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var s = raw.Trim().ToLowerInvariant();
        s = Regex.Replace(s, @"\s+", "");
        s = s.Replace("*", "").Replace("·", "").Replace("^", "^");
        if (!s.StartsWith("o(")) s = $"o({s.Trim('(', ')')})";
        return s;
    }

    public Task<string> BuildHintAsync(
        string title, string payloadJson, int level, IAiRouter aiRouter, CancellationToken ct = default)
    {
        var p = ModuleJson.DeserializeOrDefault<AlgorithmPayload>(payloadJson);
        var clamped = Math.Clamp(level, 1, 3);

        var hint = clamped switch
        {
            1 => $"套路类型：{p.Pattern}｜难度：{p.Difficulty}",
            2 => $"套路：{p.Pattern}｜目标复杂度：时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}",
            _ => $"边界条件：{string.Join("；", p.EdgeCases)}｜思路切入：{(p.CoreIdea.Length > 36 ? p.CoreIdea[..36] + "..." : p.CoreIdea)}"
        };

        return Task.FromResult(hint);
    }

    public IReadOnlyList<ChatMessageDto> BuildFollowupMessages(
        string title, string payloadJson, string userAnswer, EvaluationResult evaluation, IReadOnlyList<ChatMessageDto> history)
    {
        var p = ModuleJson.DeserializeOrDefault<AlgorithmPayload>(payloadJson);
        var messages = new List<ChatMessageDto>
        {
            new("system", $"你是算法面试导师“D老师”。题目：{title}（{p.Pattern}），核心思路：{p.CoreIdea}，时间 {p.TimeComplexity}，空间 {p.SpaceComplexity}。请用清晰简洁的语言解答追问并指出边界陷阱。"),
            new("user", $"我的作答：{userAnswer}"),
            new("assistant", $"初步得分 {evaluation.Score:P0}。{evaluation.Feedback}")
        };
        messages.AddRange(history);
        return messages;
    }

    public string NormalizeImportPayload(string rawJson)
    {
        var p = ModuleJson.DeserializeOrDefault<AlgorithmPayload>(rawJson);
        if (string.IsNullOrWhiteSpace(p.Name))
            throw new ArgumentException("算法题模块必须提供 name 字段。");
        return ModuleJson.Serialize(p);
    }
}
