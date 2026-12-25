using System.Runtime.CompilerServices;
using System.Text.Json;
using DTeacher.Core.Services;

namespace DTeacher.Core.Agents;

public sealed class AgentOrchestrator(IAiRouter aiRouter, AgentToolRegistry registry)
{
    public const int MaxSteps = 5;
    private const int MaxHistoryMessages = 10;

    private const string SystemPrompt =
        """
        你是「D老师学习助教」，内置于 D老师学习助手中的学习规划与诊断 Agent。
        行为准则：
        1. 涉及用户的复习进度、卡组、知识点、错题、薄弱点时，必须先调用工具查询真实数据，严禁凭空编造。
        2. 当用户希望开始复习或抽查（如“帮我拉 10 道最该复习的题”、“把错题开一轮速览”），调用 `start_study_or_review` 工具生成可直接点击的行动卡。
        3. 严禁在回复中输出 sessionId、deckId、itemId 等任何内部 ID 字符串，也不要复述原始 JSON。
        4. 调用 `start_study_or_review` 后，界面会自动在下方渲染可点击的按钮，不要再手写类似“👉 开始 XX 抽查（会话 ID：...）”的重复链接文案，只需简短提示“点击下方按钮即可开始”。
        5. 输出简洁直给、易于扫读：优先用短句和 3~5 条精炼要点表达，仅在确实需要数据对比时使用简短表格。
        """;

    public async IAsyncEnumerable<AgentStreamEvent> RunAsync(
        IReadOnlyList<ChatMessageDto> history,
        string userMessage,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(userMessage))
        {
            yield return new AgentStreamEvent("error", Error: "请输入你的问题。");
            yield break;
        }

        var messages = new List<AgentMessage>
        {
            new("system", SystemPrompt)
        };

        var recentHistory = history
            .Where(m => m.Role is "user" or "assistant" && !string.IsNullOrWhiteSpace(m.Content))
            .TakeLast(MaxHistoryMessages);

        foreach (var msg in recentHistory)
        {
            messages.Add(new AgentMessage(msg.Role, msg.Content));
        }

        messages.Add(new AgentMessage("user", userMessage.Trim()));

        var calledSignatures = new HashSet<string>(StringComparer.Ordinal);
        var definitions = registry.Definitions;

        for (var step = 0; step < MaxSteps; step++)
        {
            ct.ThrowIfCancellationRequested();

            var turn = await aiRouter.CompleteWithToolsAsync(messages, definitions, ct, scene: "Agent 助教");
            if (!turn.Success)
            {
                yield return new AgentStreamEvent("error", Error: turn.ErrorMessage ?? "Agent 调用失败。");
                yield break;
            }

            if (turn.ToolCalls.Count == 0)
            {
                if (!string.IsNullOrWhiteSpace(turn.Content))
                    yield return new AgentStreamEvent("delta", Text: turn.Content);

                yield return new AgentStreamEvent("done");
                yield break;
            }

            messages.Add(new AgentMessage("assistant", turn.Content, ToolCalls: turn.ToolCalls));

            foreach (var call in turn.ToolCalls)
            {
                ct.ThrowIfCancellationRequested();

                var normalizedArgs = string.IsNullOrWhiteSpace(call.ArgumentsJson) ? "{}" : call.ArgumentsJson.Trim();
                var signature = $"{call.Name.Trim().ToLowerInvariant()}::{normalizedArgs}";

                if (!registry.TryGet(call.Name, out var tool) || tool is null)
                {
                    var unknownJson = JsonSerializer.Serialize(new { error = $"未找到工具: {call.Name}" });
                    yield return new AgentStreamEvent(
                        "tool_call",
                        ToolName: call.Name,
                        ToolLabel: call.Name,
                        ArgumentsJson: normalizedArgs);
                    yield return new AgentStreamEvent(
                        "tool_result",
                        ToolName: call.Name,
                        ToolLabel: call.Name,
                        ResultJson: unknownJson);
                    messages.Add(new AgentMessage("tool", unknownJson, ToolCallId: call.Id, Name: call.Name));
                    continue;
                }

                yield return new AgentStreamEvent(
                    "tool_call",
                    ToolName: tool.Name,
                    ToolLabel: tool.DisplayName,
                    ArgumentsJson: normalizedArgs);

                AgentToolExecutionResult result;
                if (!calledSignatures.Add(signature))
                {
                    var dupJson = JsonSerializer.Serialize(new
                    {
                        warning = "本轮已使用相同参数调用过该工具，请勿重复调用，请直接基于已有结果回复用户。"
                    });
                    result = new AgentToolExecutionResult(dupJson);
                }
                else
                {
                    try
                    {
                        result = await tool.ExecuteAsync(normalizedArgs, ct);
                    }
                    catch (OperationCanceledException) when (ct.IsCancellationRequested)
                    {
                        throw;
                    }
                    catch (Exception ex)
                    {
                        var errJson = JsonSerializer.Serialize(new { error = ex.Message });
                        result = new AgentToolExecutionResult(errJson);
                    }
                }

                yield return new AgentStreamEvent(
                    "tool_result",
                    ToolName: tool.Name,
                    ToolLabel: tool.DisplayName,
                    ResultJson: result.OutputJson);

                if (result.Action is not null)
                {
                    yield return new AgentStreamEvent("action", Action: result.Action);
                }

                messages.Add(new AgentMessage("tool", result.OutputJson, ToolCallId: call.Id, Name: tool.Name));
            }
        }

        // Max steps reached: force one final text summary without tools
        messages.Add(new AgentMessage(
            "system",
            "工具调用次数已达上限。请不要再请求工具，直接基于已获取的数据给出简洁总结与建议。"));

        var finalTurn = await aiRouter.CompleteWithToolsAsync(messages, [], ct, scene: "Agent 助教(收尾)");
        if (!finalTurn.Success)
        {
            yield return new AgentStreamEvent("error", Error: finalTurn.ErrorMessage ?? "Agent 总结失败。");
            yield break;
        }

        if (!string.IsNullOrWhiteSpace(finalTurn.Content))
            yield return new AgentStreamEvent("delta", Text: finalTurn.Content);

        yield return new AgentStreamEvent("done");
    }
}
