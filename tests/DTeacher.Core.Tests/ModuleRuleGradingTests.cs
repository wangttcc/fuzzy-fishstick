using System.Runtime.CompilerServices;
using System.Text.Json;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;

namespace DTeacher.Core.Tests;

public sealed class ModuleRuleGradingTests
{
    private sealed class OfflineAiRouter : IAiRouter
    {
        public bool IsConfigured => false;

        public Task<AiJsonResult> CompleteJsonAsync(IReadOnlyList<ChatMessageDto> messages, bool useReasoner = false, CancellationToken ct = default, int? timeoutSeconds = null, string? modelOverride = null, string? scene = null)
            => Task.FromResult(new AiJsonResult(false, null, "offline"));

        public Task<AiTextResult> CompleteTextAsync(IReadOnlyList<ChatMessageDto> messages, bool useReasoner = false, CancellationToken ct = default, string? scene = null)
            => Task.FromResult(new AiTextResult(false, string.Empty, "offline"));

        public async IAsyncEnumerable<string> StreamChatAsync(
            IReadOnlyList<ChatMessageDto> messages,
            bool useReasoner = false,
            [EnumeratorCancellation] CancellationToken ct = default,
            string? scene = null)
        {
            await Task.CompletedTask;
            yield break;
        }

        public Task<AiConnectionTestResult> TestConnectionAsync(CancellationToken ct = default)
            => Task.FromResult(new AiConnectionTestResult(false, 0, "offline", "offline"));
    }

    private readonly IAiRouter _offlineAi = new OfflineAiRouter();

    [Fact]
    public void ModuleRegistry_ResolvesAllFiveModulesCaseInsensitively()
    {
        var registry = new ModuleRegistry([
            new VocabModule(),
            new JavaQaModule(),
            new AlgorithmModule(),
            new CSharpQaModule(),
            new CustomGenericModule()
        ]);

        Assert.Equal(5, registry.All.Count);
        Assert.Equal("vocab", registry.Get("VOCAB").ModuleType);
        Assert.Equal("java_qa", registry.Get("Java_Qa").ModuleType);
        Assert.Equal("algorithm", registry.Get("ALGORITHM").ModuleType);
        Assert.Equal("csharp_qa", registry.Get("csharp_qa").ModuleType);
        Assert.Equal("custom_generic", registry.Get("Custom_Generic").ModuleType);
        Assert.Throws<KeyNotFoundException>(() => registry.Get("unknown_mod"));
    }

    [Fact]
    public void VocabModule_GenerateQuiz_NeverLeaksAnswers()
    {
        var module = new VocabModule();
        var payload = JsonSerializer.Serialize(new VocabPayload
        {
            Word = "idempotent",
            MeaningZh = "幂等的",
            Pos = "adj.",
            Examples = ["PUT requests should be idempotent in REST APIs."]
        });

        var spellQuiz = JsonSerializer.Serialize(module.GenerateQuiz("idempotent", payload, QuizType.Spell));
        Assert.DoesNotContain("idempotent", spellQuiz, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("____", spellQuiz);

        var flashQuiz = JsonSerializer.Serialize(module.GenerateQuiz("idempotent", payload, QuizType.Flashcard));
        Assert.DoesNotContain("幂等的", flashQuiz);
        Assert.Contains("idempotent", flashQuiz);
    }

    [Fact]
    public async Task VocabModule_SpellEvaluation_UsesPureRules()
    {
        var module = new VocabModule();
        var payload = JsonSerializer.Serialize(new VocabPayload
        {
            Word = "concurrency",
            MeaningZh = "并发性",
            Pos = "n."
        });

        var exact = await module.EvaluateAsync("concurrency", payload, QuizType.Spell, "  ConCurrency ", 0, _offlineAi);
        Assert.Equal(1.0, exact.Score);
        Assert.Equal("correct", exact.Verdict);
        Assert.False(exact.UsedLlm);

        var oneTypo = await module.EvaluateAsync("concurrency", payload, QuizType.Spell, "concurrencx", 0, _offlineAi);
        Assert.Equal(0.6, oneTypo.Score);
        Assert.Equal("partial", oneTypo.Verdict);
        Assert.False(oneTypo.UsedLlm);

        var wrong = await module.EvaluateAsync("concurrency", payload, QuizType.Spell, "banana", 0, _offlineAi);
        Assert.Equal(0.0, wrong.Score);
        Assert.Equal("incorrect", wrong.Verdict);
        Assert.False(wrong.UsedLlm);
    }

    [Fact]
    public async Task AlgorithmModule_ComplexityEvaluation_NormalizesBigO()
    {
        var module = new AlgorithmModule();
        var payload = JsonSerializer.Serialize(new AlgorithmPayload
        {
            Name = "Merge Sort",
            Pattern = "分治",
            CoreIdea = "递归拆分并归并",
            TimeComplexity = "O(n log n)",
            SpaceComplexity = "O(n)"
        });

        var exact = await module.EvaluateAsync("Merge Sort", payload, QuizType.Complexity, "O(N*logN), O(N)", 0, _offlineAi);
        Assert.Equal(1.0, exact.Score);
        Assert.Equal("correct", exact.Verdict);
        Assert.False(exact.UsedLlm);

        var partial = await module.EvaluateAsync("Merge Sort", payload, QuizType.Complexity, "O(nlogn), O(1)", 0, _offlineAi);
        Assert.Equal(0.5, partial.Score);
        Assert.Equal("partial", partial.Verdict);

        var wrong = await module.EvaluateAsync("Merge Sort", payload, QuizType.Complexity, "O(n^2), O(n^2)", 0, _offlineAi);
        Assert.Equal(0.0, wrong.Score);
        Assert.Equal("incorrect", wrong.Verdict);
    }

    [Fact]
    public async Task QaModules_OfflineFallback_SetsFlagAndHidesAnswers()
    {
        var java = new JavaQaModule();
        var csharp = new CSharpQaModule();
        var payload = JsonSerializer.Serialize(new RubricQaPayload
        {
            Question = "解释 DI 三种生命周期",
            AnswerSummary = "SECRET_ANSWER_SUMMARY",
            Mnemonic = "SECRET_MNEMONIC",
            RubricPoints = [new("三种生命周期", "Transient Scoped Singleton", 1.0)],
            Pitfalls = ["SECRET_PITFALL"]
        });

        var javaQuiz = JsonSerializer.Serialize(java.GenerateQuiz("DI", payload, QuizType.OpenQa));
        Assert.DoesNotContain("SECRET_ANSWER_SUMMARY", javaQuiz);
        Assert.DoesNotContain("SECRET_MNEMONIC", javaQuiz);
        Assert.DoesNotContain("SECRET_PITFALL", javaQuiz);

        var csharpEval = await csharp.EvaluateAsync("DI", payload, QuizType.OpenQa, "my answer", 0, _offlineAi);
        Assert.True(csharpEval.IsSelfEvalFallback);
        Assert.False(csharpEval.UsedLlm);
    }

    [Fact]
    public void QaAndGenericModules_NormalizePayload_PreservesMnemonicAndBackwardCompatible()
    {
        var java = new JavaQaModule();
        var generic = new CustomGenericModule();

        var jsonOpts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };

        var javaWithMnemonic = java.NormalizeImportPayload("""{"question":"如何保证线程安全？","answerSummary":"核心结论\n1. **断共享**","mnemonic":"三条件破其一"}""");
        var javaParsed = JsonSerializer.Deserialize<RubricQaPayload>(javaWithMnemonic, jsonOpts)!;
        Assert.Equal("三条件破其一", javaParsed.Mnemonic);

        var oldJava = java.NormalizeImportPayload("""{"question":"旧题","answerSummary":"旧答案"}""");
        var oldJavaParsed = JsonSerializer.Deserialize<RubricQaPayload>(oldJava, jsonOpts)!;
        Assert.Equal(string.Empty, oldJavaParsed.Mnemonic);

        var genericWithMnemonic = generic.NormalizeImportPayload("""{"prompt":"问","answer":"答","mnemonic":"口诀"}""");
        var genericParsed = JsonSerializer.Deserialize<GenericPayload>(genericWithMnemonic, jsonOpts)!;
        Assert.Equal("口诀", genericParsed.Mnemonic);

        var oldGeneric = generic.NormalizeImportPayload("""{"prompt":"旧问","answer":"旧答"}""");
        var oldGenericParsed = JsonSerializer.Deserialize<GenericPayload>(oldGeneric, jsonOpts)!;
        Assert.Equal(string.Empty, oldGenericParsed.Mnemonic);
    }

    [Fact]
    public async Task VocabModule_BuildHint_EmptyWordAndTitle_DoesNotThrow()
    {
        var module = new VocabModule();
        var emptyPayload = JsonSerializer.Serialize(new VocabPayload
        {
            Word = "",
            MeaningZh = "测试",
            Pos = "n."
        });

        for (var level = 1; level <= 3; level++)
        {
            var hint = await module.BuildHintAsync("", emptyPayload, level, _offlineAi);
            Assert.False(string.IsNullOrWhiteSpace(hint));
        }
    }

    [Fact]
    public void ModuleJson_Serialize_KeepsChineseUnescaped()
    {
        var payload = new RubricQaPayload
        {
            Question = "大对象堆是什么？",
            AnswerSummary = "弱分代假设与>=85KB大对象直接进入LOH"
        };

        var json = ModuleJson.Serialize(payload);
        Assert.Contains("大对象堆是什么？", json);
        Assert.Contains("弱分代假设", json);
        Assert.DoesNotContain("\\u", json);
    }
}
