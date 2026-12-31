using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using DTeacher.Core.Agents;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DTeacher.Infrastructure.Ai;

public sealed class DeepSeekClient(
    IHttpClientFactory httpClientFactory,
    IOptions<DeepSeekOptions> options,
    IServiceScopeFactory scopeFactory,
    ILogger<DeepSeekClient> logger) : IAiRouter, IDeepSeekConfigService
{
    private const string SettingsKey = "deepseek_ai_config";
    private const string UsageSettingsKey = "deepseek_usage_logs";
    private const int MaxUsageLogs = 100;

    private sealed record StoredDeepSeekConfig(
        string? ApiKey,
        string? BaseUrl,
        string? ChatModel,
        string? ReasonerModel
    );

    private sealed record StoredUsageData(
        int TotalCalls,
        long TotalPromptTokens,
        long TotalCacheHitTokens,
        long TotalCompletionTokens,
        long TotalTokens,
        double EstimatedTotalCostCny,
        List<AiUsageRecord> RecentLogs
    );

    private sealed record EffectiveConfig(
        string ApiKey,
        bool HasCustomKey,
        string BaseUrl,
        string ChatModel,
        string ReasonerModel
    );

    private readonly DeepSeekOptions _options = options.Value;
    private readonly object _cacheGate = new();
    private readonly SemaphoreSlim _usageLock = new(1, 1);
    private volatile EffectiveConfig? _cachedConfig;

    public bool IsConfigured => IsValidKey(GetEffectiveConfig().ApiKey);

    public async Task<DeepSeekConfigSnapshot> GetPublicConfigAsync(CancellationToken ct = default)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        return ToSnapshot(cfg);
    }

    public async Task<DeepSeekConfigSnapshot> SaveConfigAsync(
        DeepSeekConfigUpdateRequest request, CancellationToken ct = default)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();

        var existing = await db.AppSettings.FindAsync([SettingsKey], ct);
        StoredDeepSeekConfig? current = null;
        if (existing is not null)
        {
            try
            {
                current = JsonSerializer.Deserialize<StoredDeepSeekConfig>(existing.ValueJson);
            }
            catch
            {
                current = null;
            }
        }

        string? newKey;
        if (request.ClearApiKey)
            newKey = null;
        else if (!string.IsNullOrWhiteSpace(request.ApiKey))
            newKey = request.ApiKey.Trim();
        else
            newKey = current?.ApiKey;

        var merged = new StoredDeepSeekConfig(
            ApiKey: newKey,
            BaseUrl: !string.IsNullOrWhiteSpace(request.BaseUrl)
                ? request.BaseUrl.Trim()
                : (current?.BaseUrl ?? _options.BaseUrl),
            ChatModel: !string.IsNullOrWhiteSpace(request.ChatModel)
                ? request.ChatModel.Trim()
                : (current?.ChatModel ?? _options.ChatModel),
            ReasonerModel: !string.IsNullOrWhiteSpace(request.ReasonerModel)
                ? request.ReasonerModel.Trim()
                : (current?.ReasonerModel ?? _options.ReasonerModel));

        var json = JsonSerializer.Serialize(merged);
        if (existing is null)
        {
            db.AppSettings.Add(new AppSetting
            {
                Key = SettingsKey,
                ValueJson = json,
                UpdatedAt = DateTimeOffset.UtcNow
            });
        }
        else
        {
            existing.ValueJson = json;
            existing.UpdatedAt = DateTimeOffset.UtcNow;
        }

        await db.SaveChangesAsync(ct);

        var eff = BuildEffectiveConfig(merged);
        lock (_cacheGate)
        {
            _cachedConfig = eff;
        }

        return ToSnapshot(eff);
    }

    public async Task<DeepSeekBalanceResult> GetBalanceAsync(CancellationToken ct = default)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        var now = DateTimeOffset.UtcNow;
        if (!IsValidKey(cfg.ApiKey))
        {
            return new DeepSeekBalanceResult(
                Ok: false,
                IsAvailable: false,
                Currency: "CNY",
                TotalBalance: "0.00",
                GrantedBalance: "0.00",
                ToppedUpBalance: "0.00",
                Message: "尚未配置有效的 DeepSeek API Key。",
                CheckedAt: now);
        }

        try
        {
            var client = httpClientFactory.CreateClient("DeepSeek");
            client.Timeout = TimeSpan.FromSeconds(15);

            var url = BuildBalanceUrl(cfg.BaseUrl);
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", cfg.ApiKey.Trim());

            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);

            if (!resp.IsSuccessStatusCode)
            {
                return new DeepSeekBalanceResult(
                    Ok: false,
                    IsAvailable: false,
                    Currency: "CNY",
                    TotalBalance: "0.00",
                    GrantedBalance: "0.00",
                    ToppedUpBalance: "0.00",
                    Message: $"查询余额失败（HTTP {(int)resp.StatusCode}），当前接口地址可能不支持余额查询。",
                    CheckedAt: now);
            }

            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            var isAvailable = root.TryGetProperty("is_available", out var av) && av.ValueKind == JsonValueKind.True;

            string currency = "CNY";
            string total = "0.00";
            string granted = "0.00";
            string toppedUp = "0.00";

            if (root.TryGetProperty("balance_infos", out var infos) && infos.ValueKind == JsonValueKind.Array && infos.GetArrayLength() > 0)
            {
                JsonElement chosen = infos[0];
                foreach (var item in infos.EnumerateArray())
                {
                    if (item.TryGetProperty("currency", out var cur) &&
                        string.Equals(cur.GetString(), "CNY", StringComparison.OrdinalIgnoreCase))
                    {
                        chosen = item;
                        break;
                    }
                }

                currency = GetString(chosen, "currency", "CNY");
                total = GetString(chosen, "total_balance", "0.00");
                granted = GetString(chosen, "granted_balance", "0.00");
                toppedUp = GetString(chosen, "topped_up_balance", "0.00");
            }

            return new DeepSeekBalanceResult(
                Ok: true,
                IsAvailable: isAvailable,
                Currency: currency,
                TotalBalance: total,
                GrantedBalance: granted,
                ToppedUpBalance: toppedUp,
                Message: isAvailable ? "账户余额查询成功" : "账户当前余额不足或不可用",
                CheckedAt: now);
        }
        catch (Exception ex)
        {
            logger.LogWarning("DeepSeek balance query failed: {ErrorType}", ex.GetType().Name);
            return new DeepSeekBalanceResult(
                Ok: false,
                IsAvailable: false,
                Currency: "CNY",
                TotalBalance: "0.00",
                GrantedBalance: "0.00",
                ToppedUpBalance: "0.00",
                Message: "查询余额超时或网络不可达。",
                CheckedAt: now);
        }
    }

    public async Task<AiUsageSummary> GetUsageSummaryAsync(CancellationToken ct = default)
    {
        await _usageLock.WaitAsync(ct);
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
            var data = await LoadUsageDataAsync(db, ct);
            return new AiUsageSummary(
                data.TotalCalls,
                data.TotalPromptTokens,
                data.TotalCacheHitTokens,
                data.TotalCompletionTokens,
                data.TotalTokens,
                Math.Round(data.EstimatedTotalCostCny, 6),
                data.RecentLogs);
        }
        finally
        {
            _usageLock.Release();
        }
    }

    public async Task ClearUsageLogsAsync(CancellationToken ct = default)
    {
        await _usageLock.WaitAsync(ct);
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
            var existing = await db.AppSettings.FindAsync([UsageSettingsKey], ct);
            if (existing is not null)
            {
                db.AppSettings.Remove(existing);
                await db.SaveChangesAsync(ct);
            }
        }
        finally
        {
            _usageLock.Release();
        }
    }

    public async Task<AiJsonResult> CompleteJsonAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        CancellationToken ct = default,
        int? timeoutSeconds = null,
        string? modelOverride = null,
        string? scene = null)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        if (!IsValidKey(cfg.ApiKey))
            return new AiJsonResult(false, null, "未配置有效的 DeepSeek API Key。");

        var effectiveScene = string.IsNullOrWhiteSpace(scene) ? "AI 调用" : scene.Trim();
        var model = !string.IsNullOrWhiteSpace(modelOverride) ? modelOverride.Trim() : SelectModel(cfg, useReasoner);
        var (ok, content, err) = await SendCompletionAsync(cfg, messages, model, expectJson: true, ct, timeoutSeconds, effectiveScene);
        if (!ok)
            return new AiJsonResult(false, null, err);

        var cleaned = StripCodeFences(content);
        if (IsValidJson(cleaned))
            return new AiJsonResult(true, cleaned, null);

        // One repair retry if LLM returned invalid JSON
        logger.LogWarning("DeepSeek returned non-JSON content; retrying once with repair prompt.");
        var repairMessages = new List<ChatMessageDto>(messages)
        {
            new("assistant", content),
            new("user", "上一次回复不是合法 JSON。请仅输出严格合法的 JSON 对象，不要包含任何 Markdown 代码块或多余说明文字。")
        };

        var (ok2, content2, err2) = await SendCompletionAsync(
            cfg, repairMessages, model, expectJson: true, ct, timeoutSeconds, $"{effectiveScene}(JSON修复重试)");
        if (!ok2)
            return new AiJsonResult(false, null, err2);

        var cleaned2 = StripCodeFences(content2);
        return IsValidJson(cleaned2)
            ? new AiJsonResult(true, cleaned2, null)
            : new AiJsonResult(false, null, "模型返回的 JSON 格式校验失败。");
    }

    public async Task<AiTextResult> CompleteTextAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        CancellationToken ct = default,
        string? scene = null)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        if (!IsValidKey(cfg.ApiKey))
            return new AiTextResult(false, string.Empty, "未配置有效的 DeepSeek API Key。");

        var effectiveScene = string.IsNullOrWhiteSpace(scene) ? "AI 文本生成" : scene.Trim();
        var (ok, content, err) = await SendCompletionAsync(
            cfg, messages, SelectModel(cfg, useReasoner), expectJson: false, ct, scene: effectiveScene);
        return new AiTextResult(ok, content, err);
    }

    public async Task<AiToolTurnResult> CompleteWithToolsAsync(
        IReadOnlyList<AgentMessage> messages,
        IReadOnlyList<AgentToolDefinition> tools,
        CancellationToken ct = default,
        string? scene = null)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        if (!IsValidKey(cfg.ApiKey))
            return new AiToolTurnResult(false, null, [], "未配置有效的 DeepSeek API Key，请在设置页填写保存。");

        var model = SelectModel(cfg, useReasoner: false);
        var effectiveScene = string.IsNullOrWhiteSpace(scene) ? "Agent 助教" : scene.Trim();

        var wireMessages = new List<object>(messages.Count);
        foreach (var m in messages)
        {
            if (m.Role == "assistant" && m.ToolCalls is { Count: > 0 })
            {
                wireMessages.Add(new
                {
                    role = "assistant",
                    content = string.IsNullOrEmpty(m.Content) ? null : m.Content,
                    tool_calls = m.ToolCalls.Select(tc => new
                    {
                        id = tc.Id,
                        type = "function",
                        function = new
                        {
                            name = tc.Name,
                            arguments = string.IsNullOrWhiteSpace(tc.ArgumentsJson) ? "{}" : tc.ArgumentsJson
                        }
                    }).ToArray()
                });
            }
            else if (m.Role == "tool")
            {
                wireMessages.Add(new
                {
                    role = "tool",
                    tool_call_id = m.ToolCallId ?? string.Empty,
                    name = m.Name ?? string.Empty,
                    content = m.Content ?? "{}"
                });
            }
            else
            {
                wireMessages.Add(new
                {
                    role = m.Role,
                    content = m.Content ?? string.Empty
                });
            }
        }

        var payloadDict = new Dictionary<string, object?>
        {
            ["model"] = model,
            ["temperature"] = 0.2,
            ["messages"] = wireMessages
        };

        if (tools.Count > 0)
        {
            var wireTools = new List<object>(tools.Count);
            foreach (var t in tools)
            {
                JsonElement schemaElement;
                try
                {
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(t.ParametersSchemaJson)
                        ? "{\"type\":\"object\",\"properties\":{}}"
                        : t.ParametersSchemaJson);
                    schemaElement = doc.RootElement.Clone();
                }
                catch
                {
                    using var doc = JsonDocument.Parse("{\"type\":\"object\",\"properties\":{}}");
                    schemaElement = doc.RootElement.Clone();
                }

                wireTools.Add(new
                {
                    type = "function",
                    function = new
                    {
                        name = t.Name,
                        description = t.Description,
                        parameters = schemaElement
                    }
                });
            }

            payloadDict["tools"] = wireTools;
            payloadDict["tool_choice"] = "auto";
        }

        var client = httpClientFactory.CreateClient("DeepSeek");
        client.Timeout = TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds * 2, 20, 90));

        for (var attempt = 0; attempt < 2; attempt++)
        {
            try
            {
                using var req = CreateRequest(cfg, payloadDict);
                using var resp = await client.SendAsync(req, ct);
                var body = await resp.Content.ReadAsStringAsync(ct);

                if (resp.IsSuccessStatusCode)
                {
                    var usage = ExtractUsage(body);
                    await RecordUsageAsync(
                        effectiveScene,
                        model,
                        usage.PromptTokens,
                        usage.CacheHitTokens,
                        usage.CompletionTokens,
                        usage.TotalTokens,
                        success: true);

                    return ParseToolTurnResponse(body);
                }

                var isTransient = resp.StatusCode == HttpStatusCode.TooManyRequests || (int)resp.StatusCode >= 500;
                if (isTransient && attempt == 0)
                {
                    logger.LogWarning("DeepSeek tool-call transient HTTP {Status}; retrying once.", (int)resp.StatusCode);
                    await Task.Delay(500, ct);
                    continue;
                }

                var errMsg = $"AI 服务返回 HTTP {(int)resp.StatusCode}";
                await RecordUsageAsync(effectiveScene, model, 0, 0, 0, 0, success: false, note: errMsg);
                return new AiToolTurnResult(false, null, [], errMsg);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return new AiToolTurnResult(false, null, [], "请求已取消。");
            }
            catch (Exception ex)
            {
                if (attempt == 0)
                {
                    logger.LogWarning("DeepSeek tool-call error ({ErrorType}); retrying once.", ex.GetType().Name);
                    await Task.Delay(400, ct);
                    continue;
                }
                const string errMsg = "Agent 请求超时或网络异常。";
                await RecordUsageAsync(effectiveScene, model, 0, 0, 0, 0, success: false, note: errMsg);
                return new AiToolTurnResult(false, null, [], errMsg);
            }
        }

        return new AiToolTurnResult(false, null, [], "Agent 请求失败。");
    }

    private static AiToolTurnResult ParseToolTurnResponse(string responseBody)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseBody);
            if (!doc.RootElement.TryGetProperty("choices", out var choices) || choices.GetArrayLength() == 0)
                return new AiToolTurnResult(false, null, [], "AI 未返回有效回复。");

            var message = choices[0].GetProperty("message");
            string? content = null;
            if (message.TryGetProperty("content", out var contentProp) && contentProp.ValueKind == JsonValueKind.String)
                content = contentProp.GetString();

            var calls = new List<AgentToolCall>();
            if (message.TryGetProperty("tool_calls", out var tcArray) && tcArray.ValueKind == JsonValueKind.Array)
            {
                foreach (var tc in tcArray.EnumerateArray())
                {
                    var id = tc.TryGetProperty("id", out var idProp) && idProp.ValueKind == JsonValueKind.String
                        ? (idProp.GetString() ?? Guid.NewGuid().ToString("N"))
                        : Guid.NewGuid().ToString("N");

                    if (!tc.TryGetProperty("function", out var fn) || fn.ValueKind != JsonValueKind.Object)
                        continue;

                    var name = fn.TryGetProperty("name", out var nameProp) && nameProp.ValueKind == JsonValueKind.String
                        ? (nameProp.GetString() ?? string.Empty)
                        : string.Empty;

                    var args = fn.TryGetProperty("arguments", out var argsProp) && argsProp.ValueKind == JsonValueKind.String
                        ? (argsProp.GetString() ?? "{}")
                        : "{}";

                    if (!string.IsNullOrWhiteSpace(name))
                        calls.Add(new AgentToolCall(id, name, args));
                }
            }

            return new AiToolTurnResult(true, content, calls, null);
        }
        catch (Exception ex)
        {
            return new AiToolTurnResult(false, null, [], $"解析工具调用响应失败：{ex.Message}");
        }
    }

    public async IAsyncEnumerable<string> StreamChatAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        [EnumeratorCancellation] CancellationToken ct = default,
        string? scene = null)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        if (!IsValidKey(cfg.ApiKey))
        {
            yield return "（提示：未配置有效的 DeepSeek API Key，请在设置页填写保存。）";
            yield break;
        }

        var client = httpClientFactory.CreateClient("DeepSeek");
        client.Timeout = TimeSpan.FromSeconds(Math.Max(20, _options.TimeoutSeconds * 2));

        var model = SelectModel(cfg, useReasoner);
        var effectiveScene = string.IsNullOrWhiteSpace(scene) ? "连环追问" : scene.Trim();
        var payload = new
        {
            model,
            stream = true,
            stream_options = new { include_usage = true },
            messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray()
        };

        using var req = CreateRequest(cfg, payload);
        HttpResponseMessage? response = null;
        string? errorNote = null;

        try
        {
            response = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!response.IsSuccessStatusCode)
            {
                errorNote = $"AI 服务返回状态码 {(int)response.StatusCode}，请稍后重试。";
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            yield break;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "DeepSeek stream request failed.");
            errorNote = "网络异常或请求超时，流式追问已中断。";
        }

        if (errorNote is not null || response is null)
        {
            response?.Dispose();
            await RecordUsageAsync(effectiveScene, model, 0, 0, 0, 0, success: false, note: errorNote);
            yield return errorNote ?? "请求未返回响应。";
            yield break;
        }

        int promptTokens = 0, cacheHitTokens = 0, completionTokens = 0, totalTokens = 0;
        var streamCompleted = false;

        try
        {
            using (response)
            {
                await using var stream = await response.Content.ReadAsStreamAsync(ct);
                using var reader = new StreamReader(stream, Encoding.UTF8);

                while (!ct.IsCancellationRequested)
                {
                    var line = await reader.ReadLineAsync(ct);
                    if (line is null) break;
                    if (string.IsNullOrWhiteSpace(line) || !line.StartsWith("data:", StringComparison.Ordinal))
                        continue;

                    var data = line["data:".Length..].Trim();
                    if (data == "[DONE]")
                    {
                        streamCompleted = true;
                        break;
                    }

                    var (delta, usage) = ExtractStreamDeltaAndUsage(data);
                    if (usage is { } u)
                    {
                        promptTokens = u.PromptTokens;
                        cacheHitTokens = u.CacheHitTokens;
                        completionTokens = u.CompletionTokens;
                        totalTokens = u.TotalTokens;
                    }
                    if (!string.IsNullOrEmpty(delta))
                        yield return delta;
                }
            }
        }
        finally
        {
            await RecordUsageAsync(
                effectiveScene,
                model,
                promptTokens,
                cacheHitTokens,
                completionTokens,
                totalTokens,
                success: streamCompleted || totalTokens > 0,
                note: streamCompleted || totalTokens > 0 ? null : "流式输出中断");
        }
    }

    public async Task<AiConnectionTestResult> TestConnectionAsync(CancellationToken ct = default)
    {
        var cfg = await GetEffectiveConfigAsync(ct);
        var model = cfg.ChatModel;
        if (!IsValidKey(cfg.ApiKey))
        {
            return new AiConnectionTestResult(
                false, 0, model, "尚未配置有效的 DeepSeek API Key（请在下方填写保存，或配置本地 .env 的 DEEPSEEK_API_KEY）。");
        }

        var sw = Stopwatch.StartNew();
        try
        {
            var client = httpClientFactory.CreateClient("DeepSeek");
            client.Timeout = TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 5, 30));

            var payload = new
            {
                model,
                max_tokens = 8,
                messages = new[] { new { role = "user", content = "Reply with OK" } }
            };

            using var req = CreateRequest(cfg, payload);
            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            sw.Stop();

            if (!resp.IsSuccessStatusCode)
            {
                await RecordUsageAsync("连通性测试", model, 0, 0, 0, 0, false, $"HTTP {(int)resp.StatusCode}");
                return new AiConnectionTestResult(
                    false,
                    sw.ElapsedMilliseconds,
                    model,
                    $"连接失败（HTTP {(int)resp.StatusCode}），请检查 API Key 或网络。");
            }

            var usage = ExtractUsage(body);
            await RecordUsageAsync(
                "连通性测试",
                model,
                usage.PromptTokens,
                usage.CacheHitTokens,
                usage.CompletionTokens,
                usage.TotalTokens,
                success: true);

            return new AiConnectionTestResult(
                true,
                sw.ElapsedMilliseconds,
                model,
                $"连接成功！延迟 {sw.ElapsedMilliseconds} ms。");
        }
        catch (Exception ex)
        {
            sw.Stop();
            logger.LogWarning("DeepSeek connectivity test failed: {ErrorType}", ex.GetType().Name);
            await RecordUsageAsync("连通性测试", model, 0, 0, 0, 0, false, "超时或网络不可达");
            return new AiConnectionTestResult(false, sw.ElapsedMilliseconds, model, "连接超时或网络不可达。");
        }
    }

    private async Task<(bool Ok, string Content, string? Error)> SendCompletionAsync(
        EffectiveConfig cfg,
        IReadOnlyList<ChatMessageDto> messages,
        string model,
        bool expectJson,
        CancellationToken ct,
        int? timeoutSeconds = null,
        string scene = "AI 调用")
    {
        var client = httpClientFactory.CreateClient("DeepSeek");
        client.Timeout = TimeSpan.FromSeconds(Math.Clamp(timeoutSeconds ?? _options.TimeoutSeconds, 5, 120));

        var isReasoner = model.Contains("reasoner", StringComparison.OrdinalIgnoreCase);
        object payload = expectJson
            ? (isReasoner
                ? new
                {
                    model,
                    response_format = new { type = "json_object" },
                    messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray()
                }
                : new
                {
                    model,
                    temperature = 0.2,
                    response_format = new { type = "json_object" },
                    messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray()
                })
            : (isReasoner
                ? new
                {
                    model,
                    messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray()
                }
                : new
                {
                    model,
                    temperature = 0.4,
                    messages = messages.Select(m => new { role = m.Role, content = m.Content }).ToArray()
                });

        for (var attempt = 0; attempt < 2; attempt++)
        {
            try
            {
                using var req = CreateRequest(cfg, payload);
                using var resp = await client.SendAsync(req, ct);
                var body = await resp.Content.ReadAsStringAsync(ct);

                if (resp.IsSuccessStatusCode)
                {
                    var usage = ExtractUsage(body);
                    await RecordUsageAsync(
                        scene,
                        model,
                        usage.PromptTokens,
                        usage.CacheHitTokens,
                        usage.CompletionTokens,
                        usage.TotalTokens,
                        success: true);

                    var content = ExtractChoiceContent(body);
                    return (true, content, null);
                }

                var isTransient = resp.StatusCode == HttpStatusCode.TooManyRequests || (int)resp.StatusCode >= 500;
                if (isTransient && attempt == 0)
                {
                    logger.LogWarning("DeepSeek transient HTTP {Status}; retrying once.", (int)resp.StatusCode);
                    await Task.Delay(500, ct);
                    continue;
                }

                var errMsg = $"AI 服务返回 HTTP {(int)resp.StatusCode}";
                await RecordUsageAsync(scene, model, 0, 0, 0, 0, success: false, note: errMsg);
                return (false, string.Empty, errMsg);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return (false, string.Empty, "请求已取消。");
            }
            catch (Exception ex)
            {
                if (attempt == 0)
                {
                    logger.LogWarning("DeepSeek request error ({ErrorType}); retrying once.", ex.GetType().Name);
                    await Task.Delay(400, ct);
                    continue;
                }
                const string errMsg = "AI 请求超时或网络异常。";
                await RecordUsageAsync(scene, model, 0, 0, 0, 0, success: false, note: errMsg);
                return (false, string.Empty, errMsg);
            }
        }

        await RecordUsageAsync(scene, model, 0, 0, 0, 0, success: false, note: "AI 请求失败。");
        return (false, string.Empty, "AI 请求失败。");
    }

    private async Task RecordUsageAsync(
        string scene,
        string model,
        int promptTokens,
        int cacheHitTokens,
        int completionTokens,
        int totalTokens,
        bool success,
        string? note = null)
    {
        var computedTotal = totalTokens > 0 ? totalTokens : promptTokens + completionTokens;
        var estimatedCost = EstimateCostCny(promptTokens, cacheHitTokens, completionTokens);
        var record = new AiUsageRecord(
            Id: Guid.NewGuid().ToString("N")[..12],
            Timestamp: DateTimeOffset.UtcNow,
            Scene: scene,
            Model: model,
            PromptTokens: promptTokens,
            CacheHitTokens: cacheHitTokens,
            CompletionTokens: completionTokens,
            TotalTokens: computedTotal,
            EstimatedCostCny: Math.Round(estimatedCost, 6),
            Success: success,
            Note: note);

        await _usageLock.WaitAsync();
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
            var data = await LoadUsageDataAsync(db, CancellationToken.None);

            var updatedLogs = new List<AiUsageRecord>(Math.Min(MaxUsageLogs, data.RecentLogs.Count + 1)) { record };
            foreach (var old in data.RecentLogs)
            {
                if (updatedLogs.Count >= MaxUsageLogs) break;
                updatedLogs.Add(old);
            }

            var updated = new StoredUsageData(
                TotalCalls: data.TotalCalls + 1,
                TotalPromptTokens: data.TotalPromptTokens + promptTokens,
                TotalCacheHitTokens: data.TotalCacheHitTokens + cacheHitTokens,
                TotalCompletionTokens: data.TotalCompletionTokens + completionTokens,
                TotalTokens: data.TotalTokens + computedTotal,
                EstimatedTotalCostCny: data.EstimatedTotalCostCny + estimatedCost,
                RecentLogs: updatedLogs);

            var json = JsonSerializer.Serialize(updated);
            var existing = await db.AppSettings.FindAsync([UsageSettingsKey]);
            if (existing is null)
            {
                db.AppSettings.Add(new AppSetting
                {
                    Key = UsageSettingsKey,
                    ValueJson = json,
                    UpdatedAt = DateTimeOffset.UtcNow
                });
            }
            else
            {
                existing.ValueJson = json;
                existing.UpdatedAt = DateTimeOffset.UtcNow;
            }

            await db.SaveChangesAsync();
        }
        catch (Exception ex)
        {
            logger.LogWarning("Failed to persist AI usage log: {ErrorType}", ex.GetType().Name);
        }
        finally
        {
            _usageLock.Release();
        }
    }

    private static async Task<StoredUsageData> LoadUsageDataAsync(DTeacherDbContext db, CancellationToken ct)
    {
        var entity = await db.AppSettings.FindAsync([UsageSettingsKey], ct);
        if (entity is null || string.IsNullOrWhiteSpace(entity.ValueJson))
            return new StoredUsageData(0, 0, 0, 0, 0, 0, []);

        try
        {
            var parsed = JsonSerializer.Deserialize<StoredUsageData>(entity.ValueJson);
            if (parsed is null) return new StoredUsageData(0, 0, 0, 0, 0, 0, []);
            return parsed with { RecentLogs = parsed.RecentLogs ?? [] };
        }
        catch
        {
            return new StoredUsageData(0, 0, 0, 0, 0, 0, []);
        }
    }

    // Approximate CNY cost estimate based on DeepSeek V3.2 public pricing (miss: ¥2/1M, hit: ¥0.2/1M, output: ¥3/1M)
    private static double EstimateCostCny(int promptTokens, int cacheHitTokens, int completionTokens)
    {
        var cacheMiss = Math.Max(0, promptTokens - cacheHitTokens);
        return (cacheMiss * 2.0 + cacheHitTokens * 0.2 + completionTokens * 3.0) / 1_000_000.0;
    }

    private HttpRequestMessage CreateRequest(EffectiveConfig cfg, object payload)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, BuildCompletionsUrl(cfg.BaseUrl));
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", cfg.ApiKey.Trim());
        req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        return req;
    }

    private static string SelectModel(EffectiveConfig cfg, bool useReasoner) =>
        useReasoner && !string.IsNullOrWhiteSpace(cfg.ReasonerModel)
            ? cfg.ReasonerModel
            : cfg.ChatModel;

    private EffectiveConfig GetEffectiveConfig()
    {
        var cached = _cachedConfig;
        if (cached is not null) return cached;

        lock (_cacheGate)
        {
            if (_cachedConfig is not null) return _cachedConfig;

            StoredDeepSeekConfig? stored = null;
            try
            {
                using var scope = scopeFactory.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
                var entity = db.AppSettings.Find(SettingsKey);
                if (entity is not null)
                    stored = JsonSerializer.Deserialize<StoredDeepSeekConfig>(entity.ValueJson);
            }
            catch
            {
                // Fall back to .env options if DB isn't ready yet
            }

            var eff = BuildEffectiveConfig(stored);
            _cachedConfig = eff;
            return eff;
        }
    }

    private async Task<EffectiveConfig> GetEffectiveConfigAsync(CancellationToken ct)
    {
        var cached = _cachedConfig;
        if (cached is not null) return cached;

        StoredDeepSeekConfig? stored = null;
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();
            var entity = await db.AppSettings.FindAsync([SettingsKey], ct);
            if (entity is not null)
                stored = JsonSerializer.Deserialize<StoredDeepSeekConfig>(entity.ValueJson);
        }
        catch
        {
            // Fall back to .env options if DB isn't ready yet
        }

        var eff = BuildEffectiveConfig(stored);
        lock (_cacheGate)
        {
            _cachedConfig = eff;
        }
        return eff;
    }

    private EffectiveConfig BuildEffectiveConfig(StoredDeepSeekConfig? stored)
    {
        var hasCustomKey = IsValidKey(stored?.ApiKey);
        var apiKey = hasCustomKey ? stored!.ApiKey!.Trim() : _options.ApiKey;
        var baseUrl = !string.IsNullOrWhiteSpace(stored?.BaseUrl) ? stored.BaseUrl.Trim() : _options.BaseUrl;
        var chatModel = !string.IsNullOrWhiteSpace(stored?.ChatModel) ? stored.ChatModel.Trim() : _options.ChatModel;
        var reasonerModel = !string.IsNullOrWhiteSpace(stored?.ReasonerModel) ? stored.ReasonerModel.Trim() : _options.ReasonerModel;

        return new EffectiveConfig(apiKey, hasCustomKey, baseUrl, chatModel, reasonerModel);
    }

    private static DeepSeekConfigSnapshot ToSnapshot(EffectiveConfig cfg) => new(
        Configured: IsValidKey(cfg.ApiKey),
        HasCustomKey: cfg.HasCustomKey,
        BaseUrl: cfg.BaseUrl,
        ChatModel: cfg.ChatModel,
        ReasonerModel: cfg.ReasonerModel);

    private static bool IsValidKey(string? key) =>
        !string.IsNullOrWhiteSpace(key) &&
        !key.Trim().Equals("your-deepseek-api-key", StringComparison.OrdinalIgnoreCase) &&
        !key.Trim().Equals("sk-your-deepseek-key", StringComparison.OrdinalIgnoreCase) &&
        !key.Trim().Equals("your-api-key", StringComparison.OrdinalIgnoreCase);

    private static string BuildCompletionsUrl(string baseUrl)
    {
        var trimmed = (string.IsNullOrWhiteSpace(baseUrl) ? "https://api.deepseek.com" : baseUrl).Trim().TrimEnd('/');
        if (trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
            return trimmed;
        return $"{trimmed}/chat/completions";
    }

    private static string BuildBalanceUrl(string baseUrl)
    {
        var trimmed = (string.IsNullOrWhiteSpace(baseUrl) ? "https://api.deepseek.com" : baseUrl).Trim().TrimEnd('/');
        if (trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
            trimmed = trimmed[..^"/chat/completions".Length].TrimEnd('/');
        if (trimmed.EndsWith("/v1", StringComparison.OrdinalIgnoreCase))
            trimmed = trimmed[..^"/v1".Length].TrimEnd('/');
        return $"{trimmed}/user/balance";
    }

    private static string ExtractChoiceContent(string responseBody)
    {
        using var doc = JsonDocument.Parse(responseBody);
        if (!doc.RootElement.TryGetProperty("choices", out var choices) || choices.GetArrayLength() == 0)
            return string.Empty;
        var msg = choices[0].GetProperty("message");
        return msg.TryGetProperty("content", out var content) ? content.GetString() ?? string.Empty : string.Empty;
    }

    private readonly record struct ParsedUsage(int PromptTokens, int CacheHitTokens, int CompletionTokens, int TotalTokens);

    private static ParsedUsage ExtractUsage(string responseBody)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseBody);
            return ExtractUsageFromElement(doc.RootElement);
        }
        catch
        {
            return default;
        }
    }

    private static ParsedUsage ExtractUsageFromElement(JsonElement root)
    {
        if (!root.TryGetProperty("usage", out var usage) || usage.ValueKind != JsonValueKind.Object)
            return default;

        var prompt = usage.TryGetProperty("prompt_tokens", out var p) && p.TryGetInt32(out var pv) ? pv : 0;
        var hit = usage.TryGetProperty("prompt_cache_hit_tokens", out var h) && h.TryGetInt32(out var hv) ? hv : 0;
        var completion = usage.TryGetProperty("completion_tokens", out var c) && c.TryGetInt32(out var cv) ? cv : 0;
        var total = usage.TryGetProperty("total_tokens", out var t) && t.TryGetInt32(out var tv) ? tv : prompt + completion;
        return new ParsedUsage(prompt, hit, completion, total);
    }

    private static (string Delta, ParsedUsage? Usage) ExtractStreamDeltaAndUsage(string jsonLine)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonLine);
            var root = doc.RootElement;

            ParsedUsage? usage = null;
            if (root.TryGetProperty("usage", out var uElem) && uElem.ValueKind == JsonValueKind.Object)
                usage = ExtractUsageFromElement(root);

            var deltaText = string.Empty;
            if (root.TryGetProperty("choices", out var choices) &&
                choices.ValueKind == JsonValueKind.Array &&
                choices.GetArrayLength() > 0)
            {
                var first = choices[0];
                if (first.TryGetProperty("delta", out var delta) &&
                    delta.TryGetProperty("content", out var content) &&
                    content.ValueKind == JsonValueKind.String)
                {
                    deltaText = content.GetString() ?? string.Empty;
                }
            }

            return (deltaText, usage);
        }
        catch
        {
            return (string.Empty, null);
        }
    }

    private static string GetString(JsonElement elem, string prop, string fallback) =>
        elem.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() ?? fallback
            : fallback;

    private static string StripCodeFences(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```")) return trimmed;
        var nl = trimmed.IndexOf('\n');
        if (nl < 0) return trimmed;
        var end = trimmed.LastIndexOf("```", StringComparison.Ordinal);
        return end <= nl ? trimmed[(nl + 1)..].Trim() : trimmed[(nl + 1)..end].Trim();
    }

    private static bool IsValidJson(string raw)
    {
        try
        {
            using var _ = JsonDocument.Parse(raw);
            return true;
        }
        catch
        {
            return false;
        }
    }
}
