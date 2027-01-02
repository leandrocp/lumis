package sh.lumis;

/**
 * Bytes of a source in UTF-8, counted from 0. {@link #end} is the first byte after the range.
 *
 * <p>These are not {@code String} indexes: a character outside ASCII takes more than one byte.
 */
public final class ByteRange {
    private final int start;
    private final int end;

    ByteRange(int start, int end) {
        this.start = start;
        this.end = end;
    }

    public int start() {
        return start;
    }

    public int end() {
        return end;
    }
}
