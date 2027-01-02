package sh.lumis;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;

/** Options for one {@link Highlighter#highlight(String, HighlightOptions)} call. */
public final class HighlightOptions {
    static final HighlightOptions DEFAULT = builder().build();

    private final List<LineRange> lines;

    private HighlightOptions(Builder builder) {
        this.lines = builder.lines;
    }

    public static Builder builder() {
        return new Builder();
    }

    /** The lines as {@code highlight} in {@code wasm/src/lib.rs} reads them, or null for all. */
    byte[] encodeLines() {
        if (lines == null) {
            return null;
        }
        var buffer =
                ByteBuffer.allocate(lines.size() * 2 * Integer.BYTES)
                        .order(ByteOrder.LITTLE_ENDIAN);
        for (var range : lines) {
            buffer.putInt(range.first()).putInt(range.last());
        }
        return buffer.array();
    }

    public static final class Builder {
        private List<LineRange> lines;

        private Builder() {}

        /**
         * Highlights only these lines and leaves the rest of the source plain. Every line is
         * highlighted when this is not called, and none when the list is empty.
         *
         * <p>Ranges may overlap and come in any order, and lines the source does not have are
         * ignored. The output still holds the whole source, and these lines come out as they do
         * when every line is highlighted.
         */
        public Builder lines(List<LineRange> lines) {
            this.lines = List.copyOf(lines);
            return this;
        }

        public HighlightOptions build() {
            return new HighlightOptions(this);
        }
    }
}
