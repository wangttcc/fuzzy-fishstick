using System.Text;

namespace DTeacher.Core.Services;

/// <summary>
/// Splits Markdown documents into chunks while preserving fenced code blocks intact.
/// </summary>
public static class MarkdownChunker
{
    public static IReadOnlyList<string> Split(string markdown, int maxCharsPerChunk = 3500)
    {
        if (string.IsNullOrWhiteSpace(markdown))
            return [];

        var limit = Math.Max(200, maxCharsPerChunk);
        var normalized = markdown.Replace("\r\n", "\n").Replace('\r', '\n').Trim();
        if (normalized.Length <= limit)
            return [normalized];

        var lines = normalized.Split('\n');
        var sections = SplitIntoSections(lines);
        var chunks = new List<string>();
        var current = new StringBuilder();

        foreach (var section in sections)
        {
            if (string.IsNullOrWhiteSpace(section))
                continue;

            if (section.Length > limit)
            {
                FlushCurrent(chunks, current);
                foreach (var sub in SplitLargeSectionByBlankLines(section, limit))
                {
                    if (!string.IsNullOrWhiteSpace(sub))
                        chunks.Add(sub.Trim());
                }
                continue;
            }

            if (current.Length > 0 && current.Length + 2 + section.Length > limit)
            {
                FlushCurrent(chunks, current);
            }

            if (current.Length > 0)
                current.Append("\n\n");
            current.Append(section);
        }

        FlushCurrent(chunks, current);
        return chunks;
    }

    private static List<string> SplitIntoSections(string[] lines)
    {
        var sections = new List<string>();
        var sb = new StringBuilder();
        string? activeFence = null;

        foreach (var line in lines)
        {
            var trimmed = line.TrimStart();
            if (activeFence is not null)
            {
                if (IsClosingFence(trimmed, activeFence))
                    activeFence = null;
            }
            else
            {
                var opening = GetOpeningFence(trimmed);
                if (opening is not null)
                {
                    activeFence = opening;
                }
                else if (IsHeadingLine(trimmed) && sb.Length > 0)
                {
                    var text = sb.ToString().Trim();
                    if (text.Length > 0)
                        sections.Add(text);
                    sb.Clear();
                }
            }

            if (sb.Length > 0)
                sb.Append('\n');
            sb.Append(line);
        }

        if (sb.Length > 0)
        {
            var text = sb.ToString().Trim();
            if (text.Length > 0)
                sections.Add(text);
        }

        return sections;
    }

    private static List<string> SplitLargeSectionByBlankLines(string section, int limit)
    {
        var lines = section.Split('\n');
        var blocks = new List<string>();
        var sb = new StringBuilder();
        string? activeFence = null;

        foreach (var line in lines)
        {
            var trimmed = line.TrimStart();
            if (activeFence is not null)
            {
                if (IsClosingFence(trimmed, activeFence))
                    activeFence = null;
                if (sb.Length > 0) sb.Append('\n');
                sb.Append(line);
                continue;
            }

            var opening = GetOpeningFence(trimmed);
            if (opening is not null)
            {
                activeFence = opening;
                if (sb.Length > 0) sb.Append('\n');
                sb.Append(line);
                continue;
            }

            if (string.IsNullOrWhiteSpace(line))
            {
                if (sb.Length > 0)
                {
                    blocks.Add(sb.ToString());
                    sb.Clear();
                }
            }
            else
            {
                if (sb.Length > 0) sb.Append('\n');
                sb.Append(line);
            }
        }

        if (sb.Length > 0)
            blocks.Add(sb.ToString());

        var result = new List<string>();
        var current = new StringBuilder();

        foreach (var block in blocks)
        {
            if (current.Length > 0 && current.Length + 2 + block.Length > limit)
            {
                result.Add(current.ToString().Trim());
                current.Clear();
            }

            if (current.Length > 0)
                current.Append("\n\n");
            current.Append(block);
        }

        if (current.Length > 0)
            result.Add(current.ToString().Trim());

        return result;
    }

    private static void FlushCurrent(List<string> chunks, StringBuilder current)
    {
        if (current.Length == 0) return;
        var text = current.ToString().Trim();
        if (text.Length > 0)
            chunks.Add(text);
        current.Clear();
    }

    private static bool IsHeadingLine(string trimmedStart)
    {
        return trimmedStart.StartsWith("# ", StringComparison.Ordinal)
            || trimmedStart.StartsWith("## ", StringComparison.Ordinal)
            || trimmedStart.StartsWith("### ", StringComparison.Ordinal);
    }

    private static string? GetOpeningFence(string trimmedStart)
    {
        if (trimmedStart.StartsWith("```", StringComparison.Ordinal))
        {
            var count = trimmedStart.TakeWhile(c => c == '`').Count();
            return new string('`', count);
        }
        if (trimmedStart.StartsWith("~~~", StringComparison.Ordinal))
        {
            var count = trimmedStart.TakeWhile(c => c == '~').Count();
            return new string('~', count);
        }
        return null;
    }

    private static bool IsClosingFence(string trimmedStart, string activeFence)
    {
        var ch = activeFence[0];
        if (trimmedStart.Length < activeFence.Length || trimmedStart[0] != ch)
            return false;
        var count = trimmedStart.TakeWhile(c => c == ch).Count();
        return count >= activeFence.Length && trimmedStart[count..].Trim().Length == 0;
    }
}
