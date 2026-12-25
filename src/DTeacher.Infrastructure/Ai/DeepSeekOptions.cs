namespace DTeacher.Infrastructure.Ai;

public sealed class DeepSeekOptions
{
    public string ApiKey { get; set; } = string.Empty;
    public string BaseUrl { get; set; } = "https://api.deepseek.com";
    public string ChatModel { get; set; } = "deepseek-chat";
    public string ReasonerModel { get; set; } = "deepseek-reasoner";
    public int TimeoutSeconds { get; set; } = 20;
}
