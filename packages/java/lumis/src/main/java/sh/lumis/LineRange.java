package sh.lumis;

/** Lines of a source, counted from 1 and including both ends. */
public final class LineRange {
    private final int first;
    private final int last;

    LineRange(int first, int last) {
        this.first = first;
        this.last = last;
    }

    public int first() {
        return first;
    }

    public int last() {
        return last;
    }
}
