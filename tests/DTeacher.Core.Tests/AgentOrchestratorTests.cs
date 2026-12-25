using DTeacher.Core.Agents;
using DTeacher.Core.Services;
using Xunit;

namespace DTeacher.Core.Tests;

public sealed class AgentOrchestratorTests
{
    private sealed class FakeAiRouter(Queue<AiToolTurnResult> turns) : IAiRouter
    {
        public bool IsConfigured => true;
        public List<IReadOnlyList<AgentMessage>> RecordedMessages { get; } = [];
        public List<int> RecordedToolCounts { get; } = [];

        public Task<AiJsonResult> CompleteJsonAsync(
            IReadOnlyList<ChatMessageDto> messages,
            bool useReasoner = false,
            CancellationToken ct = default,
            int? timeoutSeconds = null,
            string? modelOverride = null,
            string? scene = null)
            => Task.FromResult(new AiJsonResult(false, null, "unused"));

        public Task<AiTextResult> CompleteTextAsync(
            IReadOnlyList<ChatMessageDto> messages,
            bool useReasoner = false,
            CancellationToken ct = default,
            string? scene = null)
            => Task.FromResult(new AiTextResult(false, string.Empty, "unused"));

        public async IAsyncEnumerable<string> StreamChatAsync(
            IReadOnlyList<ChatMessageDto> messages,
            bool useReasoner = false,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default,
            string? scene = null)
        {
            await Task.CompletedTask;
            yield break;
        }

        public Task<AiConnectionTestResult> TestConnectionAsync(CancellationToken ct = default)
            => Task.FromResult(new AiConnectionTestResult(true, 1, "fake", "ok"));

        public Task<AiToolTurnResult> CompleteWithToolsAsync(
            IReadOnlyList<AgentMessage> messages,
            IReadOnlyList<AgentToolDefinition> tools,
            CancellationToken ct = default,
            string? scene = null)
        {
            RecordedMessages.Add(messages.ToList());
            RecordedToolCounts.Add(tools.Count);
            return Task.FromResult(turns.Count > 0
                ? turns.Dequeue()
                : new AiToolTurnResult(true, "默认收尾", [], null));
        }
    }

    private sealed class FakeTool(string name, string displayName, AgentToolExecutionResult result) : IAgentTool
    {
        public int ExecutionCount { get; private set; }
        public string Name => name;
        public string DisplayName => displayName;
        public string Description => "test tool";
        public string ParametersSchemaJson => """{"type":"object","properties":{}}""";

        public Task<AgentToolExecutionResult> ExecuteAsync(string argumentsJson, CancellationToken ct = default)
        {
            ExecutionCount++;
            return Task.FromResult(result);
        }
    }

    private static async Task<List<AgentStreamEvent>> CollectAsync(IAsyncEnumerable<AgentStreamEvent> stream)
    {
        var list = new List<AgentStreamEvent>();
        await foreach (var ev in stream) list.Add(ev);
        return list;
    }

    [Fact]
    public async Task DirectReply_WithoutToolCalls_EmitsDeltaAndDone()
    {
        var ai = new FakeAiRouter(new Queue<AiToolTurnResult>([
            new AiToolTurnResult(true, "你好，今天先复习待到期卡片。", [], null)
        ]));
        var registry = new AgentToolRegistry([]);
        var orchestrator = new AgentOrchestrator(ai, registry);

        var events = await CollectAsync(orchestrator.RunAsync([], "你好"));

        Assert.Equal(["delta", "done"], events.Select(e => e.Type).ToArray());
        Assert.Equal("你好，今天先复习待到期卡片。", events[0].Text);
        Assert.Single(ai.RecordedMessages);
    }

    [Fact]
    public async Task ToolCallFlow_ExecutesTool_ForwardsAction_AndFeedsResultBack()
    {
        var action = new AgentClientAction("navigate", "开始 5 题抽查", "/study/abc", "共 5 题");
        var tool = new FakeTool("start_study_or_review", "生成学习任务",
            new AgentToolExecutionResult("{\"ok\":true,\"count\":5}", action));

        var ai = new FakeAiRouter(new Queue<AiToolTurnResult>([
            new AiToolTurnResult(true, null, [new AgentToolCall("call-1", "start_study_or_review", "{\"limit\":5}")], null),
            new AiToolTurnResult(true, "已为你准备好 5 道抽查题。", [], null)
        ]));
        var registry = new AgentToolRegistry([tool]);
        var orchestrator = new AgentOrchestrator(ai, registry);

        var events = await CollectAsync(orchestrator.RunAsync([], "给我拉 5 道题"));

        Assert.Equal(1, tool.ExecutionCount);
        Assert.Equal(["tool_call", "tool_result", "action", "delta", "done"], events.Select(e => e.Type).ToArray());
        Assert.Equal("/study/abc", events[2].Action?.TargetPath);
        Assert.Equal(2, ai.RecordedMessages.Count);
        Assert.Contains(ai.RecordedMessages[1], m => m.Role == "tool" && m.ToolCallId == "call-1");
    }

    [Fact]
    public async Task DuplicateToolCall_IsBlocked_AndMaxStepsForcesFinalSummary()
    {
        var tool = new FakeTool("get_study_overview", "查询学习概览",
            new AgentToolExecutionResult("{\"dueToday\":3}"));

        var turns = new Queue<AiToolTurnResult>();
        for (var i = 0; i < AgentOrchestrator.MaxSteps; i++)
        {
            turns.Enqueue(new AiToolTurnResult(true, null,
                [new AgentToolCall($"call-{i}", "get_study_overview", "{}")], null));
        }
        turns.Enqueue(new AiToolTurnResult(true, "基于已有数据：你有 3 道待复习题。", [], null));

        var ai = new FakeAiRouter(turns);
        var registry = new AgentToolRegistry([tool]);
        var orchestrator = new AgentOrchestrator(ai, registry);

        var events = await CollectAsync(orchestrator.RunAsync([], "帮我查概览"));

        // Executed only once; subsequent identical calls were blocked by duplicate guard
        Assert.Equal(1, tool.ExecutionCount);
        // Final summary call must disable tools (count == 0)
        Assert.Equal(0, ai.RecordedToolCounts.Last());
        Assert.Contains(events, e => e.Type == "delta" && e.Text!.Contains("3 道待复习题"));
        Assert.Equal("done", events.Last().Type);
    }
}
