package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.lang.reflect.Modifier;
import java.nio.file.Path;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;

/*
Java's half of the cross-runtime highlight option check. fixtures/highlight-options.json
lists the options every runtime must accept. Java sets them on HighlightOptions.Builder.
*/
public class HighlightOptionsTest {
    @Test
    public void acceptsEveryOptionInTheManifestAndNoOther() throws IOException {
        var path = Path.of("../../../fixtures/highlight-options.json").toAbsolutePath().normalize();
        var manifest = new ObjectMapper().readTree(path.toFile());
        var expected = new TreeSet<String>();
        manifest.path("options")
                .forEach(option -> expected.add(setter(option.path("name").asText())));
        assertTrue(expected.size() > 4, "the manifest lists almost no options");

        var covered = new TreeSet<String>();
        for (var method : HighlightOptions.Builder.class.getDeclaredMethods()) {
            if (Modifier.isPublic(method.getModifiers()) && !method.getName().equals("build")) {
                covered.add(method.getName());
            }
        }
        manifest.path("waived")
                .path("java")
                .fieldNames()
                .forEachRemaining(
                        name ->
                                assertTrue(
                                        covered.add(setter(name)),
                                        name + " is accepted and waived; drop the waiver"));

        assertEquals(expected, covered);
    }

    private static String setter(String option) {
        var name = new StringBuilder();
        for (var part : option.split("_")) {
            name.append(name.length() == 0 ? part.charAt(0) : Character.toUpperCase(part.charAt(0)))
                    .append(part.substring(1));
        }
        return name.toString();
    }
}
