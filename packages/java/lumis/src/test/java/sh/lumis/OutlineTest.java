package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/* `outline` against fixtures/outline.json, which every runtime that offers it reads. */
public class OutlineTest {
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static JsonNode fixture;
    private static Lumis lumis;

    @BeforeAll
    static void setUp() throws IOException {
        var path = Path.of("../../../fixtures/outline.json").toAbsolutePath().normalize();
        fixture = MAPPER.readTree(path.toFile());
        lumis = Lumis.builder().build();
    }

    @AfterAll
    static void tearDown() {
        lumis.close();
    }

    @Test
    public void matchesTheFixture() {
        var cases = fixture.path("cases");
        assertTrue(cases.size() >= 15, "outline.json lists almost no cases");

        for (var entry : cases) {
            var name = entry.path("name").asText();
            var lang = Lang.fromString(entry.path("language").asText());
            var result = lumis.outline(entry.path("source").asText(), lang);

            assertTrue(result.success(), () -> name + ": " + result.error());
            var definitions = result.definitions();
            var found = definitions.stream().map(OutlineTest::fields).collect(Collectors.toList());
            assertEquals(
                    MAPPER.convertValue(entry.path("definitions"), List.class),
                    found,
                    name + " (" + lang + ")");

            var paths = new ArrayList<List<String>>();
            for (var line = 1; line <= entry.path("paths").size(); line++) {
                paths.add(path(definitions, line));
            }
            assertEquals(MAPPER.convertValue(entry.path("paths"), List.class), paths, name);
            assertTrue(lumis.hasOutline(lang), name);
        }
    }

    @Test
    public void aLanguageWithoutAQueryIsAFailure() {
        for (var language : fixture.path("no_query")) {
            var lang = Lang.fromString(language.asText());
            var result = lumis.outline("{}", lang);

            assertTrue(result.failure(), lang.value());
            assertEquals(
                    "no outline query for language '" + lang.value() + "'",
                    result.error().getMessage());
            assertFalse(lumis.hasOutline(lang), lang.value());
        }
    }

    @Test
    public void aSourceWithoutDefinitionsIsAnEmptyList() {
        assertEquals(List.of(), lumis.outline("", Lang.JAVA).definitions());
    }

    // The module's snapshot holds the compiled queries. Without it this takes seconds.
    @Test
    public void theFirstOutlineDoesNotCompileItsQuery() {
        try (var fresh = Lumis.builder().build()) {
            var before = System.nanoTime();
            fresh.outline("", Lang.TYPESCRIPT);
            var duration = (System.nanoTime() - before) / 1_000_000;

            assertTrue(duration < 1_000, "Outlining took " + duration + " ms");
        }
    }

    @Test
    public void everyKindHasAConstant() {
        var kinds = new TreeSet<String>(List.of("unknown"));
        fixture.path("kinds").forEach(kind -> kinds.add(kind.asText()));
        var declared =
                Arrays.stream(DefinitionKind.values())
                        .map(DefinitionKind::value)
                        .collect(Collectors.toCollection(TreeSet::new));

        assertEquals(kinds, declared);
    }

    // A definition as the fixture writes it, which leaves out an absent container or doc_lines.
    private static Map<String, Object> fields(Definition definition) {
        var fields = new HashMap<String, Object>();
        fields.put("name", definition.name());
        fields.put("name_range", bytes(definition.nameRange()));
        fields.put("kind", definition.kind().value());
        fields.put("range", bytes(definition.range()));
        fields.put("lines", lines(definition.lines()));
        fields.put(
                "parent", definition.parent().isPresent() ? definition.parent().getAsInt() : null);
        fields.put("has_error", definition.hasError());
        definition.docLines().ifPresent(found -> fields.put("doc_lines", lines(found)));
        definition.container().ifPresent(found -> fields.put("container", found));
        return fields;
    }

    private static List<Integer> bytes(ByteRange range) {
        return List.of(range.start(), range.end());
    }

    private static List<Integer> lines(LineRange range) {
        return List.of(range.first(), range.last());
    }

    private static List<String> path(List<Definition> definitions, int line) {
        var path = new ArrayList<String>();
        var index = definitions.size() - 1;
        while (index >= 0 && !contains(definitions.get(index).lines(), line)) {
            index--;
        }
        while (index >= 0) {
            path.add(0, definitions.get(index).name());
            index = definitions.get(index).parent().orElse(-1);
        }
        return path;
    }

    private static boolean contains(LineRange lines, int line) {
        return lines.first() <= line && line <= lines.last();
    }
}
