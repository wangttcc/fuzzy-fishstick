using System.Text.Json;
using System.Text.RegularExpressions;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;

namespace DTeacher.Core.Modules;

public sealed record VocabPayload
{
    public string Word { get; init; } = string.Empty;
    public string Phonetic { get; init; } = string.Empty;
    public string Pos { get; init; } = string.Empty;
    public string MeaningZh { get; init; } = string.Empty;
    public string RootsAffixes { get; init; } = string.Empty;
    public List<string> Examples { get; init; } = [];
    public List<string> Synonyms { get; init; } = [];
    public string Mnemonic { get; init; } = string.Empty;
}

public sealed class VocabModule : ILearningModule
{
    public string ModuleType => "vocab";
    public string DisplayName => "英语单词";
    public string Description => "支持拼写默写（纯规则零Token判分）、闪卡释义与造句语义评分";
    public IReadOnlyList<QuizType> SupportedQuizTypes => [QuizType.Spell, QuizType.Flashcard, QuizType.OpenQa];
    public QuizType DefaultQuizType => QuizType.Spell;

    public string GetPayloadSchemaJson() => """
    {
      "type": "object",
      "required": ["word", "meaningZh"],
      "properties": {
        "word": { "type": "string", "label": "英文单词" },
        "phonetic": { "type": "string", "label": "音标" },
        "pos": { "type": "string", "label": "词性" },
        "meaningZh": { "type": "string", "label": "中文释义" },
        "rootsAffixes": { "type": "string", "label": "词根词缀" },
        "examples": { "type": "array", "label": "例句" },
        "synonyms": { "type": "array", "label": "近义词" },
        "mnemonic": { "type": "string", "label": "助记提示" }
      }
    }
    """;

    public object GenerateQuiz(string title, string payloadJson, QuizType quizType)
    {
        var p = ModuleJson.DeserializeOrDefault<VocabPayload>(payloadJson);
        var word = string.IsNullOrWhiteSpace(p.Word) ? title.Trim() : p.Word.Trim();

        if (quizType == QuizType.Spell)
        {
            // NEVER leak target word in Spell mode
            var maskedExamples = p.Examples
                .Select(ex => MaskWord(ex, word))
                .ToList();

            return new
            {
                quizType = quizType.ToString(),
                prompt = "请根据中文释义与例句拼写出对应英文单词",
                meaningZh = p.MeaningZh,
                pos = p.Pos,
                phonetic = p.Phonetic,
                wordLength = word.Length,
                maskedExamples,
                rootsAffixes = string.Empty
            };
        }

        if (quizType == QuizType.Flashcard)
        {
            // NEVER leak meaningZh in Flashcard mode
            return new
            {
                quizType = quizType.ToString(),
                prompt = "请回忆该单词的中文释义",
                word,
                phonetic = p.Phonetic,
                pos = p.Pos,
                examples = p.Examples
            };
        }

        // OpenQa (sentence making)
        return new
        {
            quizType = quizType.ToString(),
            prompt = $"请用单词 \"{word}\" 造一个符合语义与语法的英文句子",
            word,
            phonetic = p.Phonetic,
            pos = p.Pos,
            meaningZh = p.MeaningZh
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
        var p = ModuleJson.DeserializeOrDefault<VocabPayload>(payloadJson);
        var word = string.IsNullOrWhiteSpace(p.Word) ? title.Trim() : p.Word.Trim();
        var answer = (userAnswer ?? string.Empty).Trim();

        if (quizType == QuizType.Spell)
            return EvaluateSpelling(word, p, answer, hintUsedCount);

        if (quizType == QuizType.Flashcard)
            return await EvaluateMeaningAsync(word, p, answer, hintUsedCount, aiRouter, ct);

        return await EvaluateSentenceAsync(word, p, answer, hintUsedCount, aiRouter, ct);
    }

    private static EvaluationResult EvaluateSpelling(
        string targetWord, VocabPayload p, string userAnswer, int hintUsedCount)
    {
        var normTarget = targetWord.Trim().ToLowerInvariant();
        var normAnswer = Regex.Replace(userAnswer.Trim().ToLowerInvariant(), @"\s+", " ");

        if (string.IsNullOrEmpty(normAnswer))
        {
            return new EvaluationResult(
                0.0, "incorrect", [], [$"正确拼写：{targetWord}"],
                $"未输入答案，正确拼写是 **{targetWord}**（{p.MeaningZh}）。",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                1, UsedLlm: false);
        }

        var dist = LevenshteinDistance(normTarget, normAnswer);
        if (dist == 0)
        {
            var rating = FsrsScheduler.SuggestRating(1.0, hintUsedCount);
            return new EvaluationResult(
                1.0, "correct", [$"拼写完全正确：{targetWord}"], [],
                $"拼写准确！释义：{p.MeaningZh}" + (p.Synonyms.Count > 0 ? $"｜近义词：{string.Join(", ", p.Synonyms)}" : ""),
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                rating, UsedLlm: false);
        }

        if (dist == 1)
        {
            var rating = FsrsScheduler.SuggestRating(0.6, hintUsedCount);
            return new EvaluationResult(
                0.6, "partial", ["主体拼写接近目标单词"], [$"拼写偏差 1 个字符，正确为：{targetWord}"],
                $"差一点！你输入的是 `{userAnswer}`，正确拼写是 **{targetWord}**。",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                rating, UsedLlm: false);
        }

        return new EvaluationResult(
            0.0, "incorrect", [], [$"正确拼写：{targetWord}"],
            $"拼写有误（你输入 `{userAnswer}`），正确拼写是 **{targetWord}**（{p.MeaningZh}）。",
            string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
            1, UsedLlm: false);
    }

    private static async Task<EvaluationResult> EvaluateMeaningAsync(
        string word, VocabPayload p, string userAnswer, int hintUsedCount, IAiRouter aiRouter, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(userAnswer))
        {
            return new EvaluationResult(
                0.0, "incorrect", [], [$"参考释义：{p.MeaningZh}"],
                $"未作答，参考释义：**{p.MeaningZh}**。",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                1, UsedLlm: false);
        }

        // Fast keyword overlap rule check
        var tokens = p.MeaningZh
            .Split(['；', ';', '，', ',', '、', '/', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(t => t.Length >= 2)
            .ToList();

        var matched = tokens.Where(t => userAnswer.Contains(t, StringComparison.OrdinalIgnoreCase)).ToList();
        var missed = tokens.Except(matched).ToList();

        if (tokens.Count > 0 && matched.Count == tokens.Count)
        {
            return new EvaluationResult(
                1.0, "correct", matched, [],
                $"释义命中完整！参考：{p.MeaningZh}",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                FsrsScheduler.SuggestRating(1.0, hintUsedCount), UsedLlm: false);
        }

        if (tokens.Count > 0 && matched.Count > 0)
        {
            var ratio = (double)matched.Count / tokens.Count;
            var score = Math.Round(0.5 + 0.45 * ratio, 2);
            return new EvaluationResult(
                score, score >= 0.75 ? "correct" : "partial", matched, missed,
                $"命中核心义项。完整参考：{p.MeaningZh}",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                FsrsScheduler.SuggestRating(score, hintUsedCount), UsedLlm: false);
        }

        // Ambiguous meaning: try LLM if configured, else self-eval fallback
        if (aiRouter.IsConfigured)
        {
            var messages = new List<ChatMessageDto>
            {
                new("system", "你是英语词义判分助手。请仅返回 JSON：{\"score\":0~1,\"verdict\":\"correct|partial|incorrect\",\"matchedPoints\":[],\"missedPoints\":[],\"feedback\":\"简短点评\"}。"),
                new("user", $"单词: {word}\n标准释义: {p.MeaningZh}\n用户回答: {userAnswer}")
            };

            var res = await aiRouter.CompleteJsonAsync(messages, useReasoner: false, ct, scene: "答题判分");
            if (res.Success && !string.IsNullOrWhiteSpace(res.RawJson))
            {
                var parsed = ParseEvaluationJson(res.RawJson, hintUsedCount, p.Mnemonic);
                if (parsed is not null) return parsed;
            }
        }

        return new EvaluationResult(
            0.5, "partial", [], [$"参考释义：{p.MeaningZh}"],
            $"当前进入自评模式，请对照参考释义：**{p.MeaningZh}**",
            string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
            FsrsScheduler.SuggestRating(0.5, hintUsedCount), UsedLlm: false, IsSelfEvalFallback: true);
    }

    private static async Task<EvaluationResult> EvaluateSentenceAsync(
        string word, VocabPayload p, string userAnswer, int hintUsedCount, IAiRouter aiRouter, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(userAnswer))
        {
            return new EvaluationResult(
                0.0, "incorrect", [], [$"请使用目标词 {word} 造句"],
                $"未作答。参考例句：{(p.Examples.Count > 0 ? p.Examples[0] : p.MeaningZh)}",
                string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
                1, UsedLlm: false);
        }

        if (aiRouter.IsConfigured)
        {
            var messages = new List<ChatMessageDto>
            {
                new("system", "你是英语造句批改老师。检查单词语义、词性和语法是否正确。请仅返回 JSON：{\"score\":0~1,\"verdict\":\"correct|partial|incorrect\",\"matchedPoints\":[],\"missedPoints\":[],\"feedback\":\"简明点评与地道改写\"}。"),
                new("user", $"目标单词: {word} ({p.Pos} {p.MeaningZh})\n用户造句: {userAnswer}")
            };

            var res = await aiRouter.CompleteJsonAsync(messages, useReasoner: false, ct, scene: "造句批改");
            if (res.Success && !string.IsNullOrWhiteSpace(res.RawJson))
            {
                var parsed = ParseEvaluationJson(res.RawJson, hintUsedCount, p.Mnemonic);
                if (parsed is not null) return parsed;
            }
        }

        var containsWord = userAnswer.Contains(word, StringComparison.OrdinalIgnoreCase);
        return new EvaluationResult(
            containsWord ? 0.6 : 0.3,
            containsWord ? "partial" : "incorrect",
            containsWord ? [$"句子中使用了 {word}"] : [],
            containsWord ? ["AI 暂不可用，请自评语法与语境准确性"] : [$"句子中未检测到目标词 {word}"],
            $"AI 暂不可用，已切换自评模式。参考例句：{(p.Examples.Count > 0 ? p.Examples[0] : p.MeaningZh)}",
            string.IsNullOrWhiteSpace(p.Mnemonic) ? null : p.Mnemonic,
            FsrsScheduler.SuggestRating(containsWord ? 0.6 : 0.3, hintUsedCount),
            UsedLlm: false, IsSelfEvalFallback: true);
    }

    private static EvaluationResult? ParseEvaluationJson(string rawJson, int hintUsedCount, string? fallbackMnemonic)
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
                string.IsNullOrWhiteSpace(mnemonic) ? (string.IsNullOrWhiteSpace(fallbackMnemonic) ? null : fallbackMnemonic) : mnemonic,
                FsrsScheduler.SuggestRating(score, hintUsedCount),
                UsedLlm: true);
        }
        catch
        {
            return null;
        }
    }

    public Task<string> BuildHintAsync(
        string title, string payloadJson, int level, IAiRouter aiRouter, CancellationToken ct = default)
    {
        var p = ModuleJson.DeserializeOrDefault<VocabPayload>(payloadJson);
        var word = string.IsNullOrWhiteSpace(p.Word) ? title.Trim() : p.Word.Trim();
        var clamped = Math.Clamp(level, 1, 3);

        var hint = string.IsNullOrEmpty(word)
            ? $"词性：{p.Pos}" + (string.IsNullOrWhiteSpace(p.RootsAffixes) ? "" : $"｜词根词缀：{p.RootsAffixes}")
            : clamped switch
            {
                1 => $"词性：{p.Pos}，字母长度：{word.Length}" +
                     (string.IsNullOrWhiteSpace(p.RootsAffixes) ? "" : $"｜词根词缀：{p.RootsAffixes}"),
                2 => word.Length <= 2
                    ? $"首字母：{word[0]}"
                    : $"拼写骨架：{word[0]}{new string('_', Math.Max(1, word.Length - 2))}{word[^1]}",
                _ => BuildPartialReveal(word) +
                     (string.IsNullOrWhiteSpace(p.Mnemonic) ? "" : $"｜助记：{p.Mnemonic}")
            };

        return Task.FromResult(hint);
    }

    public string NormalizeImportPayload(string rawJson)
    {
        var p = ModuleJson.DeserializeOrDefault<VocabPayload>(rawJson);
        if (string.IsNullOrWhiteSpace(p.Word))
            throw new ArgumentException("英语单词模块必须提供 word 字段。");
        return ModuleJson.Serialize(p);
    }

    private static string MaskWord(string sentence, string word)
    {
        if (string.IsNullOrWhiteSpace(sentence) || string.IsNullOrWhiteSpace(word)) return sentence;
        var pattern = Regex.Escape(word) + @"[a-zA-Z]*";
        return Regex.Replace(sentence, pattern, "____", RegexOptions.IgnoreCase);
    }

    private static string BuildPartialReveal(string word)
    {
        if (string.IsNullOrEmpty(word)) return "半答案提示：____";
        if (word.Length <= 3) return $"半答案提示：{word[0]}__";
        var keep = Math.Max(2, (int)Math.Ceiling(word.Length * 0.5));
        return $"半答案提示：{word[..keep]}{new string('_', word.Length - keep)}";
    }

    public static int LevenshteinDistance(string a, string b)
    {
        if (a == b) return 0;
        if (a.Length == 0) return b.Length;
        if (b.Length == 0) return a.Length;

        var dp = new int[b.Length + 1];
        for (var j = 0; j <= b.Length; j++) dp[j] = j;

        for (var i = 1; i <= a.Length; i++)
        {
            var prev = dp[0];
            dp[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                var temp = dp[j];
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                dp[j] = Math.Min(Math.Min(dp[j] + 1, dp[j - 1] + 1), prev + cost);
                prev = temp;
            }
        }
        return dp[b.Length];
    }
}
