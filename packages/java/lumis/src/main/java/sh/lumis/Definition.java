package sh.lumis;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.OptionalInt;

/** One named definition that {@link Lumis#outline} found. */
public final class Definition {
    private final String name;
    private final ByteRange nameRange;
    private final DefinitionKind kind;
    private final ByteRange range;
    private final LineRange lines;
    private final LineRange docLines;
    private final int parent;
    private final String container;
    private final boolean hasError;

    private Definition(ByteBuffer fields) {
        this.name = string(fields);
        this.nameRange = new ByteRange(fields.getInt(), fields.getInt());
        this.kind = DefinitionKind.of(string(fields));
        this.range = new ByteRange(fields.getInt(), fields.getInt());
        this.lines = lineRange(fields);
        this.docLines = lineRange(fields);
        this.parent = fields.getInt();
        this.container = string(fields);
        this.hasError = fields.getInt() != 0;
    }

    /** Reads what {@code encode} in {@code wasm/src/lib.rs} writes. */
    static Definition read(ByteBuffer fields) {
        return new Definition(fields);
    }

    private static String string(ByteBuffer fields) {
        var length = fields.getInt();
        if (length < 0) {
            return null;
        }
        var bytes = new byte[length];
        fields.get(bytes);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static LineRange lineRange(ByteBuffer fields) {
        var first = fields.getInt();
        var last = fields.getInt();
        return first < 0 ? null : LineRange.of(first, last);
    }

    /** The name as the source spells it. */
    public String name() {
        return name;
    }

    /** The bytes the name covers, inside {@link #range}. */
    public ByteRange nameRange() {
        return nameRange;
    }

    public DefinitionKind kind() {
        return kind;
    }

    /** The bytes the whole definition covers, from its first annotation or its own first word. */
    public ByteRange range() {
        return range;
    }

    /** The lines the whole definition covers. */
    public LineRange lines() {
        return lines;
    }

    /**
     * The lines directly above {@link #lines} that hold only the definition's comments, or the
     * attributes of an Elixir definition.
     */
    public Optional<LineRange> docLines() {
        return Optional.ofNullable(docLines);
    }

    /** The index of the innermost definition around this one. */
    public OptionalInt parent() {
        return parent < 0 ? OptionalInt.empty() : OptionalInt.of(parent);
    }

    /**
     * The name of the type this definition belongs to, when the source declares it outside that
     * type: {@code ByAge} for the Go method {@code func (a *ByAge) Len()}.
     */
    public Optional<String> container() {
        return Optional.ofNullable(container);
    }

    /** Whether the definition contains a syntax error. Its range is then a guess. */
    public boolean hasError() {
        return hasError;
    }
}
