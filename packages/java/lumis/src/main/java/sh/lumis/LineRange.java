package sh.lumis;

import java.util.Objects;

/** Lines of a source, counted from 1 and including both ends. */
public final class LineRange {
    private final int first;
    private final int last;

    private LineRange(int first, int last) {
        this.first = first;
        this.last = last;
    }

    /**
     * One line.
     *
     * @throws IllegalArgumentException if {@code line} is less than 1
     */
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

    public int first() {
        return first;
    }

    public int last() {
        return last;
    }

    @Override
    public boolean equals(Object other) {
        return other instanceof LineRange
                && first == ((LineRange) other).first
                && last == ((LineRange) other).last;
    }

    @Override
    public int hashCode() {
        return Objects.hash(first, last);
    }

    @Override
    public String toString() {
        return "LineRange[first=" + first + ", last=" + last + "]";
    }
}
