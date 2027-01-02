package sh.lumis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

public class LineRangeTest {
    @Test
    public void oneLineIsARangeThatEndsWhereItStarts() {
        var line = LineRange.of(2);

        assertEquals(2, line.first());
        assertEquals(2, line.last());
        assertEquals(LineRange.of(2, 2), line);
    }

    @Test
    public void rangesAreEqualWhenBothEndsAre() {
        var range = LineRange.of(120, 160);

        assertEquals(LineRange.of(120, 160), range);
        assertEquals(LineRange.of(120, 160).hashCode(), range.hashCode());
        assertNotEquals(LineRange.of(120, 161), range);
        assertNotEquals(LineRange.of(119, 160), range);
        assertEquals("LineRange[first=120, last=160]", range.toString());
    }

    @Test
    public void aRangeStartsAtLineOneOrLaterAndRunsForwards() {
        assertThrows(IllegalArgumentException.class, () -> LineRange.of(0));
        assertThrows(IllegalArgumentException.class, () -> LineRange.of(0, 2));
        assertThrows(IllegalArgumentException.class, () -> LineRange.of(3, 2));
    }
}
