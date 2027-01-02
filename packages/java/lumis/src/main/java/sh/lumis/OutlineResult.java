package sh.lumis;

import java.util.List;

/** What {@link Lumis#outline} found, or why it failed. */
public final class OutlineResult {
    private final List<Definition> definitions;
    private final Throwable error;

    OutlineResult(List<Definition> definitions) {
        this.definitions = definitions;
        this.error = null;
    }

    OutlineResult(Throwable error) {
        this.definitions = null;
        this.error = error;
    }

    /** The definitions in source order, or {@code null} after a failure. */
    public List<Definition> definitions() {
        return definitions;
    }

    public boolean success() {
        return error == null;
    }

    public boolean failure() {
        return error != null;
    }

    /** The reason for a failure, or {@code null} after a success. */
    public Throwable error() {
        return error;
    }
}
