namespace DTeacher.Core.Services;

public sealed record DeepSeekConfigSnapshot(
    bool Configured,
    bool HasCustomKey,
    string BaseUrl,
    string ChatModel,
    string ReasonerModel
);

public sealed record DeepSeekConfigUpdateRequest(
    string? ApiKey,
    bool ClearApiKey = false,
    string? BaseUrl = null,
    string? ChatModel = null,
    string? ReasonerModel = null
);

public sealed record DeepSeekBalanceResult(
    bool Ok,
    bool IsAvailable,
    string Currency,
    string TotalBalance,
    string GrantedBalance,
    string ToppedUpBalance,
    string Message,
    DateTimeOffset CheckedAt
);

public sealed record AiUsageRecord(
    string Id,
    DateTimeOffset Timestamp,
    string Scene,
    string Model,
    int PromptTokens,
    int CacheHitTokens,
    int CompletionTokens,
    int TotalTokens,
    double EstimatedCostCny,
    bool Success,
    string? Note = null
);

public sealed record AiUsageSummary(
    int TotalCalls,
    long TotalPromptTokens,
    long TotalCacheHitTokens,
    long TotalCompletionTokens,
    long TotalTokens,
    double EstimatedTotalCostCny,
    IReadOnlyList<AiUsageRecord> RecentLogs
);

public interface IDeepSeekConfigService
{
    Task<DeepSeekConfigSnapshot> GetPublicConfigAsync(CancellationToken ct = default);

    Task<DeepSeekConfigSnapshot> SaveConfigAsync(DeepSeekConfigUpdateRequest request, CancellationToken ct = default);

    Task<DeepSeekBalanceResult> GetBalanceAsync(CancellationToken ct = default);

    Task<AiUsageSummary> GetUsageSummaryAsync(CancellationToken ct = default);

    Task ClearUsageLogsAsync(CancellationToken ct = default);
}
