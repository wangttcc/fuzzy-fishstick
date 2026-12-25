using System.Runtime.CompilerServices;
using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;

namespace DTeacher.Core.Tests;

public sealed class MistakePolicyTests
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

    private readonly DateTimeOffset _baseTime = new(2026, 12, 24, 8, 0, 0, TimeSpan.Zero);

    [Fact]
    public void NewCleanItem_IsNotActiveMistake()
    {
        var status = MistakePolicy.Evaluate(MemoryStage.New, 0, []);

        Assert.False(status.IsActiveMistake);
        Assert.Equal(0, status.ConsecutiveMasteryCount);
        Assert.Equal(2, status.RequiredConsecutiveMasteries);
    }

    [Fact]
    public void SingleFailure_EntersMistakesBook()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 1, Score: 0.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Relearning, 1, logs);

        Assert.True(status.IsActiveMistake);
        Assert.Equal(0, status.ConsecutiveMasteryCount);
        Assert.Equal(1, status.HistoricalMistakeCount);
        Assert.Equal(0.0, status.LastScore);
    }

    [Fact]
    public void OneMasteryPassAfterFailure_StaysInMistakesBookWithProgressOneOfTwo()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(10)),
            new(FinalRating: 1, Score: 0.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Review, 1, logs);

        Assert.True(status.IsActiveMistake);
        Assert.Equal(1, status.ConsecutiveMasteryCount);
        Assert.Equal(1.0, status.LastScore);
    }

    [Fact]
    public void TwoConsecutiveMasteryPasses_GraduatesOutOfMistakesBook()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(20)),
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(10)),
            new(FinalRating: 1, Score: 0.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Review, 1, logs);

        Assert.False(status.IsActiveMistake);
        Assert.Equal(2, status.ConsecutiveMasteryCount);
        Assert.Equal(1.0, status.LastScore);
    }

    [Fact]
    public void GraduatedItem_MissedAgain_ReentersMistakesBook()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 1, Score: 0.2, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(30)),
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(20)),
            new(FinalRating: 3, Score: 0.9, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(10)),
            new(FinalRating: 1, Score: 0.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Relearning, 2, logs);

        Assert.True(status.IsActiveMistake);
        Assert.Equal(0, status.ConsecutiveMasteryCount);
    }

    [Fact]
    public void InterleavedFailPassFailPass_DoesNotGraduate()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(30)),
            new(FinalRating: 2, Score: 0.5, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(20)),
            new(FinalRating: 4, Score: 1.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime.AddMinutes(10)),
            new(FinalRating: 1, Score: 0.0, IsSelfEvalFallback: false, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Review, 1, logs);

        Assert.True(status.IsActiveMistake);
        Assert.Equal(1, status.ConsecutiveMasteryCount);
    }

    [Fact]
    public void SelfEvalFallback_RatedGoodAndEasyTwice_Graduates()
    {
        var logs = new List<ReviewHistoryEntry>
        {
            new(FinalRating: 4, Score: 0.5, IsSelfEvalFallback: true, ReviewedAt: _baseTime.AddMinutes(20)),
            new(FinalRating: 3, Score: 0.5, IsSelfEvalFallback: true, ReviewedAt: _baseTime.AddMinutes(10)),
            new(FinalRating: 1, Score: 0.5, IsSelfEvalFallback: true, ReviewedAt: _baseTime)
        };

        var status = MistakePolicy.Evaluate(MemoryStage.Review, 1, logs);

        Assert.False(status.IsActiveMistake);
        Assert.Equal(2, status.ConsecutiveMasteryCount);
    }

    [Theory]
    [InlineData("{\"Score\":1,\"IsSelfEvalFallback\":false}", 1.0, false)]
    [InlineData("{\"score\":0.85,\"isSelfEvalFallback\":true}", 0.85, true)]
    [InlineData("{\"score\":95}", 0.95, false)]
    public void ParseEvaluationSummary_HandlesPascalCamelAndPercentage(string json, double expectedScore, bool expectedFallback)
    {
        var (score, isFallback) = MistakePolicy.ParseEvaluationSummary(json);

        Assert.NotNull(score);
        Assert.Equal(expectedScore, score!.Value, 4);
        Assert.Equal(expectedFallback, isFallback);
    }

    [Fact]
    public async Task BlankOpenQaAnswers_ReturnIncorrectZeroScore()
    {
        var offline = new OfflineAiRouter();

        var generic = new CustomGenericModule();
        var genericPayload = JsonSerializer.Serialize(new GenericPayload { Prompt = "Q", Answer = "A" });
        var genericRes = await generic.EvaluateAsync("Q", genericPayload, QuizType.OpenQa, "   ", 0, offline);
        Assert.Equal(0.0, genericRes.Score);
        Assert.Equal("incorrect", genericRes.Verdict);
        Assert.Equal(1, genericRes.SuggestedRating);
        Assert.False(genericRes.UsedLlm);

        var vocab = new VocabModule();
        var vocabPayload = JsonSerializer.Serialize(new VocabPayload { Word = "resilient", MeaningZh = "有韧性的", Pos = "adj." });
        var vocabRes = await vocab.EvaluateAsync("resilient", vocabPayload, QuizType.OpenQa, "", 0, offline);
        Assert.Equal(0.0, vocabRes.Score);
        Assert.Equal("incorrect", vocabRes.Verdict);
        Assert.Equal(1, vocabRes.SuggestedRating);
        Assert.False(vocabRes.UsedLlm);
    }
}
