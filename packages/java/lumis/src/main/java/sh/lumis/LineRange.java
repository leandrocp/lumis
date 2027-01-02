package sh.lumis;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;

/** Lines of a source, counted from 1 and including both ends. */
public final class LineRange {
    private final int first;
    private final int last;

    private LineRange(int first, int last) {
        this.first = first;
        this.last = last;
    }

    /** One line. */
    public static LineRange of(int line) {
        return of(line, line);
    }

    /**
     * The lines from {@code first} to {@code last}.
     *
     * @throws IllegalArgumentException if {@code first} is less than 1 or greater than {@code last}
     */
    public static LineRange of(int first, int last) {
        if (first < 1 || first > last) {
            throw new IllegalArgumentException("Invalid line range: " + first + " to " + last);
        }
        return new LineRange(first, last);
    }

    static byte[] encode(List<LineRange> ranges) {
        var buffer =
                ByteBuffer.allocate(ranges.size() * 2 * Integer.BYTES)
                        .order(ByteOrder.LITTLE_ENDIAN);
        for (var range : ranges) {
            buffer.putInt(range.first).putInt(range.last);
        }
        return buffer.array();
    }
}
