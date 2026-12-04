package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/*
Java's half of the cross-runtime API check. fixtures/api.json lists the capabilities
every runtime offers; this reads it and reflects on every public class in sh.lumis,
in both directions: a capability Java lacks fails unless it is waived, and a public
method or field the manifest does not account for fails too.
*/
public class ApiParityTest {
    private static final String RUNTIME = "java";
    private static final String PACKAGE = "sh.lumis";

    private static JsonNode manifest;
    private static Set<String> surface;

    @BeforeAll
    static void scan() throws IOException, ClassNotFoundException {
        var path = Path.of("../../../fixtures/api.json").toAbsolutePath().normalize();
        manifest = new ObjectMapper().readTree(path.toFile());
        surface = publicMembers();
    }

    @Test
    public void everyCapabilityIsSpelledOrWaived() {
        var waived = names(manifest.path("waived").path(RUNTIME));
        var problems = new ArrayList<String>();
        var capabilities = new TreeSet<String>();
        for (var capability : manifest.path("capabilities")) {
            var name = capability.path("name").asText();
            var spelled = !javaSpellings(capability).isEmpty();
            capabilities.add(name);
            if (spelled && waived.contains(name)) {
                problems.add(name + " has a Java spelling and a waiver; drop the waiver");
            } else if (!spelled && !waived.contains(name)) {
                problems.add(name + " has no Java spelling and no waiver");
            }
        }
        waived.removeAll(capabilities);
        waived.forEach(
                name ->
                        problems.add(
                                "waived."
                                        + RUNTIME
                                        + " names "
                                        + name
                                        + ", which is not a capability"));

        assertTrue(capabilities.size() > 5, "api.json lists almost no capabilities");
        assertEquals(List.of(), problems);
    }

    @Test
    public void everySpellingResolves() {
        var missing = new TreeSet<>(spellings());
        missing.removeAll(surface);

        assertEquals(
                Set.of(), missing, "spelled in fixtures/api.json but not public in " + PACKAGE);
    }

    @Test
    public void everyPublicMemberIsAccountedFor() {
        var unaccounted = new TreeSet<>(surface);
        unaccounted.removeAll(spellings());
        unaccounted.removeAll(names(manifest.path("runtime_only").path(RUNTIME)));
        unaccounted.removeAll(names(manifest.path("deprecated").path(RUNTIME)));

        assertEquals(
                Set.of(),
                unaccounted,
                "public in "
                        + PACKAGE
                        + " but not in fixtures/api.json. Add a capability and offer it in the"
                        + " other runtimes, or classify it under runtime_only or deprecated");
    }

    @Test
    public void everyRuntimeOnlyEntryStillExists() {
        var gone = names(manifest.path("runtime_only").path(RUNTIME));
        gone.removeAll(surface);

        assertEquals(Set.of(), gone, "runtime_only." + RUNTIME + " names members that are gone");
    }

    @Test
    public void noWaiverOutlivesItsReason() {
        var members =
                surface.stream()
                        .map(name -> name.substring(name.lastIndexOf('.') + 1))
                        .collect(Collectors.toSet());
        var stale =
                names(manifest.path("waived").path(RUNTIME)).stream()
                        .filter(name -> members.contains(lowerCamel(name)))
                        .collect(Collectors.toCollection(TreeSet::new));

        assertEquals(Set.of(), stale, "waived." + RUNTIME + " lists capabilities Java now has");
    }

    @Test
    public void everyDeprecatedAliasIsTheConstantItNames() throws ReflectiveOperationException {
        var aliases = manifest.path("deprecated").path(RUNTIME);
        var checked = 0;
        for (var name : names(aliases)) {
            var alias = field(name);
            var replacement = field(aliases.path(name).asText());

            assertTrue(alias.isAnnotationPresent(Deprecated.class), name + " is not @Deprecated");
            assertFalse(replacement.isAnnotationPresent(Deprecated.class), replacement + " is");
            assertSame(replacement.get(null), alias.get(null), name);
            checked++;
        }

        assertTrue(checked > 0, "deprecated." + RUNTIME + " is empty");
    }

    private static Set<String> spellings() {
        var spellings = new TreeSet<String>();
        manifest.path("capabilities")
                .forEach(capability -> spellings.addAll(javaSpellings(capability)));
        return spellings;
    }

    // A spelling is one name or a list of them. An empty list would count a capability as
    // spelled while resolving no member, so it is rejected rather than read as no spelling.
    private static List<String> javaSpellings(JsonNode capability) {
        var spelling = capability.path("spelling").path(RUNTIME);
        var names = new ArrayList<String>();
        if (spelling.isMissingNode()) {
            return names;
        }
        Iterable<JsonNode> nodes = spelling.isArray() ? spelling : List.of(spelling);
        for (var node : nodes) {
            assertTrue(
                    node.isTextual() && !node.asText().isEmpty(),
                    capability.path("name").asText()
                            + " has a malformed Java spelling: "
                            + spelling);
            names.add(node.asText());
        }
        assertFalse(
                names.isEmpty(), capability.path("name").asText() + " has an empty Java spelling");
        return names;
    }

    private static Set<String> names(JsonNode section) {
        var names = new TreeSet<String>();
        section.fieldNames().forEachRemaining(names::add);
        names.removeIf(name -> name.startsWith("$"));
        return names;
    }

    private static String lowerCamel(String snakeCase) {
        var parts = snakeCase.split("_");
        return parts[0]
                + Stream.of(parts)
                        .skip(1)
                        .map(part -> Character.toUpperCase(part.charAt(0)) + part.substring(1))
                        .collect(Collectors.joining());
    }

    private static Field field(String qualified) throws ReflectiveOperationException {
        var dot = qualified.lastIndexOf('.');
        var owner = PACKAGE + "." + qualified.substring(0, dot).replace('.', '$');
        return Class.forName(owner).getField(qualified.substring(dot + 1));
    }

    // Every public method and field of every public class written in src/main/java, nested
    // classes included, as `Class.member`. The classes Endive generates from the module
    // are public because its runtime needs them to be, and change with every build.
    private static Set<String> publicMembers() throws IOException, ClassNotFoundException {
        var sources = Path.of("src/main/java").resolve(PACKAGE.replace('.', '/'));
        var queue = new ArrayList<Class<?>>();
        try (var files = Files.list(sources)) {
            for (var file :
                    files.map(Path::getFileName).map(Path::toString).toArray(String[]::new)) {
                if (file.endsWith(".java")) {
                    queue.add(Class.forName(PACKAGE + "." + file.substring(0, file.length() - 5)));
                }
            }
        }

        var members = new TreeSet<String>();
        var classes = 0;
        while (!queue.isEmpty()) {
            var type = queue.remove(queue.size() - 1);
            queue.addAll(List.of(type.getDeclaredClasses()));
            if (reachable(type)) {
                classes++;
                members.addAll(publicMembers(type));
            }
        }

        assertTrue(classes >= 8, "found only " + classes + " public classes in " + sources);
        assertTrue(members.size() > 20, "found only " + members.size() + " public members");
        return members;
    }

    private static List<String> publicMembers(Class<?> type) {
        var prefix = type.getName().substring(PACKAGE.length() + 1).replace('$', '.') + ".";
        var members = new ArrayList<String>();
        for (var method : type.getDeclaredMethods()) {
            if (exposed(method) && !compilerGenerated(type, method) && !overridesObject(method)) {
                members.add(prefix + method.getName());
            }
        }
        for (var field : type.getDeclaredFields()) {
            if (Modifier.isPublic(field.getModifiers())
                    && !field.isSynthetic()
                    && !field.isEnumConstant()) {
                members.add(prefix + field.getName());
            }
        }
        return members;
    }

    private static boolean reachable(Class<?> type) {
        var enclosing = type.getEnclosingClass();
        return Modifier.isPublic(type.getModifiers())
                && !type.isSynthetic()
                && !type.isAnonymousClass()
                && (enclosing == null || reachable(enclosing));
    }

    private static boolean exposed(Method method) {
        return Modifier.isPublic(method.getModifiers())
                && !method.isSynthetic()
                && !method.isBridge();
    }

    private static boolean compilerGenerated(Class<?> type, Method method) {
        var signature = method.getName() + Arrays.toString(method.getParameterTypes());
        return type.isEnum()
                && Modifier.isStatic(method.getModifiers())
                && (signature.equals("values[]")
                        || signature.equals("valueOf[class java.lang.String]"));
    }

    private static boolean overridesObject(Method method) {
        try {
            Object.class.getMethod(method.getName(), method.getParameterTypes());
            return true;
        } catch (NoSuchMethodException e) {
            return false;
        }
    }
}
