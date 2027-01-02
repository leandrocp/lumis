package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.approvaltests.Approvals;
import org.approvaltests.core.Options;
import org.junit.jupiter.api.Test;

/*
To update the results in approvals run with:
`APPROVAL_TESTS_USE_REPORTER=AutoApproveReporter`
*/
public class LumisTest {

    private static Options html() {
        return new Options().forFile().withExtension(".html");
    }

    private byte[] readCode(String fixture) throws Exception {
        return LumisTest.class.getResourceAsStream("/fixtures/" + fixture + "/code").readAllBytes();
    }

    // Poor man Sanity check: this should fail if we are not hitting the cache
    // without cache highlight takes seconds on the first iteration
    private long MAX_EXEC_TIME_MS = 500;

    private LumisResult highlight(Highlighter highlighter, byte[] code) {
        var before = System.nanoTime();
        var result = highlighter.highlight(code);
        var duration = (System.nanoTime() - before) / 1_000_000;

        // System.out.println("elapsed: " + duration);
        assertTrue(duration < MAX_EXEC_TIME_MS, "Highlighting took " + duration + " ms");
        return result;
    }

    @Test
    public void basicUsage() throws Exception {
        // Arrange
        var lumis = Lumis.builder().build().highlighter().withLang(Lang.JAVASCRIPT).build();
        var code = readCode("js");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void changeTheme() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.JAVASCRIPT)
                        .withTheme(Theme.BAMBOO_LIGHT)
                        .build();
        var code = readCode("bamboo");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void changeLang() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.RUST)
                        .withTheme(Theme.TOKYONIGHT_STORM)
                        .build();
        var code = readCode("rust");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void allDefaults() throws Exception {
        // Arrange
        var lumis = Lumis.builder().build().highlighter().build();
        var code = readCode("default");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void csv() throws Exception {
        // Arrange
        var lumis = Lumis.builder().build().highlighter().withLang("csv").build();
        var code = readCode("csv");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void java() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.JAVA)
                        .withTheme(Theme.AURA_SOFT_DARK)
                        .build();
        var code = readCode("java");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void inlineHtmlFormatter() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.JAVA)
                        .withTheme(Theme.CATPPUCCIN_FRAPPE)
                        .withFormatter(Formatter.HTML_INLINE)
                        .build();
        var code = readCode("java");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string(), html());
    }

    @Test
    public void linkedHtmlFormatter() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.RUST)
                        .withFormatter(Formatter.HTML_LINKED)
                        .build();
        var code = readCode("rust");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string(), html());
    }

    @Test
    public void bbcodeFormatter() throws Exception {
        // Arrange
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.RUST)
                        .withFormatter(Formatter.BBCODE)
                        .build();
        var code = readCode("rust");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void verifyKotlinLanguage() throws Exception {
        // Arrange
        var lumis = Lumis.builder().build().highlighter().withLang(Lang.KOTLIN).build();
        var code = readCode("kotlin");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void wat() throws Exception {
        // Arrange
        var lumis = Lumis.builder().build().highlighter().withLang(Lang.WAT).build();
        var code = readCode("wat");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void bbcodeFormatterRejectsTheme() {
        // Wrong condition: BBCODE with theme should throw
        var builder =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.RUST)
                        .withTheme(Theme.CATPPUCCIN_FRAPPE)
                        .withFormatter(Formatter.BBCODE);

        assertThrows(IllegalArgumentException.class, builder::build);
    }

    @Test
    public void bbcodeFormatterWithoutTheme() throws Exception {
        // Right condition: BBCODE without theme should work
        var lumis =
                Lumis.builder()
                        .build()
                        .highlighter()
                        .withLang(Lang.RUST)
                        .withFormatter(Formatter.BBCODE)
                        .build();
        var code = readCode("rust");

        // Act
        var result = highlight(lumis, code);

        // Assert
        assertTrue(result.success());
        Approvals.verify(result.string());
    }

    @Test
    public void builderCanBuildTwice() {
        var builder = Lumis.builder().build().highlighter().withFormatter(Formatter.BBCODE);

        builder.build();

        assertDoesNotThrow(builder::build);
    }

    @Test
    public void linesLeavesTheOtherLinesPlain() {
        try (var lumis = Lumis.builder().build()) {
            var source = "let a = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;";
            var plain = source.split("\n");
            var whole = rustLines(lumis, source, null);
            var one = List.of(LineRange.of(2));
            var overlapping = List.of(LineRange.of(4, 1_000_000), LineRange.of(1, 2), one.get(0));

            assertNotEquals(plain[3], whole[3]);
            assertArrayEquals(plain, rustLines(lumis, source, List.of()));
            assertArrayEquals(
                    new String[] {plain[0], whole[1], plain[2], plain[3]},
                    rustLines(lumis, source, one));
            assertArrayEquals(
                    new String[] {whole[0], whole[1], plain[2], whole[3]},
                    rustLines(lumis, source, overlapping));
        }
    }

    private static String[] rustLines(Lumis lumis, String source, List<LineRange> lines) {
        var highlighter =
                lumis.highlighter().withLang(Lang.RUST).withFormatter(Formatter.BBCODE).build();
        if (lines == null) {
            return highlighter.highlight(source).string().split("\n");
        }
        var options = HighlightOptions.builder().lines(lines).build();
        var result = highlighter.highlight(source, options).string();
        var bytes = source.getBytes(StandardCharsets.UTF_8);
        assertEquals(result, highlighter.highlight(bytes, options).string());
        return result.split("\n");
    }

    @Test
    public void optionsKeepTheLinesTheyWereBuiltWith() {
        var lines = new ArrayList<>(List.of(LineRange.of(2)));
        var options = HighlightOptions.builder().lines(lines).build();
        var before = options.encodeLines();
        lines.add(LineRange.of(3));

        assertArrayEquals(before, options.encodeLines());
    }

    @Test
    public void invalidUtf8IsAFailure() {
        var highlighter = Lumis.builder().build().highlighter().build();

        var result = highlighter.highlight(new byte[] {'o', 'k', (byte) 0xff});

        assertTrue(result.failure());
        assertTrue(result.error() instanceof IllegalArgumentException);
        assertEquals(
                "source is not valid UTF-8: invalid utf-8 sequence of 1 bytes from index 2",
                result.error().getMessage());
        assertTrue(highlighter.highlight("ok").success());
    }

    @Test
    public void unknownThemeIsAFailure() {
        var lumis = Lumis.builder().build();

        var result =
                lumis.highlight(
                        "ok".getBytes(StandardCharsets.UTF_8),
                        "draculaa".getBytes(StandardCharsets.UTF_8),
                        Lang.PLAINTEXT.value().getBytes(StandardCharsets.UTF_8),
                        null,
                        Formatter.TERMINAL.value());

        assertTrue(result.failure());
        assertEquals("theme 'draculaa' not found", result.error().getMessage());
        assertTrue(lumis.highlighter().build().highlight("ok").success());
    }

    @Test
    public void unknownFormatterIsAFailure() {
        var lumis = Lumis.builder().build();

        var result =
                lumis.highlight(
                        "ok".getBytes(StandardCharsets.UTF_8),
                        Theme.GITHUB_DARK.value().getBytes(StandardCharsets.UTF_8),
                        Lang.PLAINTEXT.value().getBytes(StandardCharsets.UTF_8),
                        null,
                        0);

        assertTrue(result.failure());
        assertEquals("invalid formatter type: 0", result.error().getMessage());
        assertTrue(lumis.highlighter().build().highlight("ok").success());
    }
}
