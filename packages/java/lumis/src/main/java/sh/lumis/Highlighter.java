package sh.lumis;

import java.nio.charset.StandardCharsets;
import java.util.List;

public final class Highlighter {
    private static final Theme DEFAULT_THEME = Theme.GITHUB_DARK;
    private static final Formatter DEFAULT_FORMATTER = Formatter.TERMINAL;

    private final Lumis lumis;

    private final Theme theme;
    private final Lang lang;
    private final Formatter formatter;
    private final List<LineRange> lines;

    private Highlighter(
            Lumis lumis, Theme theme, Lang lang, Formatter formatter, List<LineRange> lines) {
        this.lumis = lumis;

        this.theme = theme;
        this.lang = lang;
        this.formatter = formatter;
        this.lines = lines;
    }

    public LumisResult highlight(String code) {
        return run(code.getBytes(StandardCharsets.UTF_8));
    }

    public LumisResult highlight(byte[] code) {
        return run(code);
    }

    private LumisResult run(byte[] code) {
        return lumis.highlight(
                code,
                theme.value().getBytes(StandardCharsets.UTF_8),
                lang != null ? lang.value().getBytes(StandardCharsets.UTF_8) : new byte[0],
                lines != null ? LineRange.encode(lines) : null,
                formatter.value());
    }

    public static final class Builder {
        private final Lumis lumis;

        private Theme theme;
        private Lang lang;
        private Formatter formatter;
        private List<LineRange> lines;

        Builder(Lumis lumis) {
            this.lumis = lumis;
        }

        public Builder withTheme(String theme) {
            return withTheme(Theme.fromString(theme));
        }

        public Builder withTheme(Theme theme) {
            this.theme = theme;
            return this;
        }

        public Builder withLang(String lang) {
            return withLang(Lang.fromString(lang));
        }

        public Builder withLang(Lang lang) {
            this.lang = lang;
            return this;
        }

        public Builder withFormatter(Formatter formatter) {
            this.formatter = formatter;
            return this;
        }

        /**
         * Highlights only these lines and leaves the rest of the source plain. Every line is
         * highlighted when this is not called, and none when the list is empty.
         *
         * <p>Ranges may overlap and come in any order, and lines the source does not have are
         * ignored. The output still holds the whole source, and these lines come out as they do
         * when every line is highlighted.
         */
        public Builder withLines(List<LineRange> lines) {
            this.lines = List.copyOf(lines);
            return this;
        }

        public Highlighter build() {
            Formatter selected = formatter != null ? formatter : DEFAULT_FORMATTER;
            if (theme != null) {
                switch (selected) {
                    case HTML_LINKED:
                    case BBCODE:
                        throw new IllegalArgumentException(
                                "Theme is not supported by the selected formatter");
                }
            }
            return new Highlighter(
                    lumis, theme != null ? theme : DEFAULT_THEME, lang, selected, lines);
        }
    }
}
