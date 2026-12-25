using DTeacher.Core.Services;

namespace DTeacher.Core.Tests;

public sealed class MarkdownChunkerTests
{
    [Fact]
    public void Split_ShortMarkdown_ReturnsSingleChunk()
    {
        var md = "# Title\n\nShort content here.";
        var chunks = MarkdownChunker.Split(md, maxCharsPerChunk: 500);

        Assert.Single(chunks);
        Assert.Equal(md, chunks[0]);
    }

    [Fact]
    public void Split_MultipleHeadings_SplitsUnderLimit()
    {
        var sec1 = "## Section 1\n" + new string('a', 180);
        var sec2 = "## Section 2\n" + new string('b', 180);
        var sec3 = "## Section 3\n" + new string('c', 180);
        var md = $"{sec1}\n\n{sec2}\n\n{sec3}";

        var chunks = MarkdownChunker.Split(md, maxCharsPerChunk: 260);

        Assert.Equal(3, chunks.Count);
        Assert.All(chunks, c => Assert.True(c.Length <= 260));
    }

    [Fact]
    public void Split_CodeFenceWithHashComments_KeepsBlockIntact()
    {
        var code = """
            ```python
            # This comment is NOT a markdown heading
            def hello():
                return "world"
            # Another comment
            print(hello())
            ```
            """;
        var md = $"## Intro\nSome intro text.\n\n{code}\n\n## Next\n{new string('x', 200)}";

        var chunks = MarkdownChunker.Split(md, maxCharsPerChunk: 260);

        Assert.True(chunks.Count >= 2);
        var codeChunk = chunks.Single(c => c.Contains("def hello():"));
        Assert.Contains("# This comment is NOT a markdown heading", codeChunk);
        Assert.Contains("print(hello())", codeChunk);
        // Ensure fence is balanced (opening + closing)
        var fenceCount = codeChunk.Split("```").Length - 1;
        Assert.Equal(2, fenceCount);
    }
}
