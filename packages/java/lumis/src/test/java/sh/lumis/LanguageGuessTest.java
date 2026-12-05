package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

public class LanguageGuessTest {

    // withLang(String) resolves only ids and aliases, exactly as spelled, and throws on
    // anything else, where Rust's guess also takes paths, extensions and any case, and falls
    // back to the source. These close with #2174.
    private static final Set<String> WAIVED =
            Set.of(
                    "mixed-case-language-id",
                    "filename",
                    "extension",
                    "path-with-extension",
                    "filename-glob",
                    "hidden-filename-glob",
                    "unknown-input-falls-through-to-shebang",
                    "fallback-plaintext");

    private static final List<GuessCase> CASES = readCases();

    private static Lumis lumis;

    static final class GuessCase {
        public String name;
        public String input;
        public String source;
        public String expected;

        @Override
        public String toString() {
            return name;
        }
    }

    private static List<GuessCase> readCases() {
        var path = Path.of("../../../fixtures/language-guess-cases.json");
        try {
            return new ObjectMapper().readValue(path.toFile(), new TypeReference<>() {});
        } catch (IOException e) {
            throw new IllegalStateException("cannot read " + path.toAbsolutePath(), e);
        }
    }

    static Stream<GuessCase> supported() {
        return CASES.stream().filter(c -> !WAIVED.contains(c.name));
    }

    static Stream<GuessCase> waived() {
        return CASES.stream().filter(c -> WAIVED.contains(c.name));
    }

    @BeforeAll
    static void start() {
        lumis = Lumis.builder().build();
    }

    @AfterAll
    static void stop() {
        lumis.close();
    }

    @Test
    public void waiversNameFixtureCases() {
        var names = CASES.stream().map(c -> c.name).collect(Collectors.toSet());
        assertTrue(names.containsAll(WAIVED), "waived cases missing from the fixture");
        assertTrue(supported().count() >= 7, "too few cases run");
    }

    @ParameterizedTest
    @MethodSource("supported")
    public void detectsTheLanguage(GuessCase c) {
        var builder = lumis.highlighter().withFormatter(Formatter.HTML_INLINE);
        if (c.input != null) {
            builder.withLang(c.input);
        }

        var result = builder.build().highlight(c.source);

        assertTrue(result.success());
        assertEquals("language-" + c.expected, codeClass(result.string()));
    }

    @ParameterizedTest
    @MethodSource("waived")
    public void waivedInputIsStillRejected(GuessCase c) {
        var builder = lumis.highlighter();

        assertThrows(
                IllegalArgumentException.class,
                () -> builder.withLang(c.input),
                "withLang now accepts this input: drop the waiver");
    }

    @Test
    public void explicitPlaintextTurnsDetectionOff() {
        var source = "#!/usr/bin/env python\nprint(1)\n";
        var builder = lumis.highlighter().withFormatter(Formatter.HTML_INLINE);

        var detected = builder.build().highlight(source);
        var explicit = builder.withLang(Lang.PLAINTEXT).build().highlight(source);

        assertEquals("language-python", codeClass(detected.string()));
        assertEquals("language-plaintext", codeClass(explicit.string()));
    }

    private static String codeClass(String html) {
        var start = html.indexOf("<code class=\"") + "<code class=\"".length();
        return html.substring(start, html.indexOf('"', start));
    }
}
