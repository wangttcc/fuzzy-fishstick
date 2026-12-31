using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace DTeacher.Core.Modules;

public static class ModuleJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = false,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static T DeserializeOrDefault<T>(string json) where T : new()
    {
        if (string.IsNullOrWhiteSpace(json)) return new T();
        try
        {
            return JsonSerializer.Deserialize<T>(json, Options) ?? new T();
        }
        catch
        {
            return new T();
        }
    }

    public static string Serialize<T>(T value) => JsonSerializer.Serialize(value, Options);

    public static string StripCodeFences(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```")) return trimmed;

        var firstNewLine = trimmed.IndexOf('\n');
        if (firstNewLine < 0) return trimmed;
        var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
        if (lastFence <= firstNewLine) return trimmed[(firstNewLine + 1)..].Trim();
        return trimmed[(firstNewLine + 1)..lastFence].Trim();
    }

    public static string GetStringProp(JsonElement el, params string[] names)
    {
        foreach (var name in names)
        {
            if (el.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.String)
                return prop.GetString()?.Trim() ?? string.Empty;
        }
        return string.Empty;
    }

    public static double NormalizeScore(double raw)
    {
        if (raw > 1.0 && raw <= 100.0)
            raw /= 100.0;
        return Math.Round(Math.Clamp(raw, 0.0, 1.0), 2);
    }

    public static string NormalizeVerdict(string? rawVerdict, double score)
    {
        var normalized = (rawVerdict ?? string.Empty).Trim().ToLowerInvariant();
        if (normalized is "correct" or "partial" or "incorrect")
            return normalized;
        return score >= 0.75 ? "correct" : score >= 0.45 ? "partial" : "incorrect";
    }

    public static List<string> GetStringListProp(JsonElement el, params string[] names)
    {
        foreach (var name in names)
        {
            if (el.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.Array)
            {
                return prop.EnumerateArray()
                    .Where(x => x.ValueKind == JsonValueKind.String)
                    .Select(x => x.GetString()?.Trim() ?? string.Empty)
                    .Where(x => x.Length > 0)
                    .ToList();
            }
        }
        return [];
    }
}
