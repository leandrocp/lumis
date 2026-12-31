import { mergeAttrs } from "../core/attr-merge.js";
import { lightDark } from "../core/light-dark.js";
import type {
  BudgetExhausted,
  HighlightEvent,
  HighlightSpan,
  HtmlMultiThemesFormatter,
} from "../types.js";
import {
  budgetAttrs,
  type HtmlAttrs,
  closingTags,
  formatHtmlLines,
  getThemeStyle,
  openCodeTag,
  openMultiThemesPreTag,
  openSpanTag,
  spanMultiThemesAttrs,
  styleToCss,
  wrapWithHeader,
} from "./html.js";
import { formatHtmlSpans, isInlineStructure } from "./html-structure.js";

function spanAttrs(span: HighlightSpan, formatter: HtmlMultiThemesFormatter): HtmlAttrs {
  return spanMultiThemesAttrs({
    language: span.language,
    scope: span.scope,
    themes: formatter.themes,
    defaultTheme: formatter.defaultTheme,
    cssVariablePrefix: formatter.cssVariablePrefix,
    italic: formatter.italic,
    includeHighlights: formatter.includeHighlights,
  });
}

function highlightLineStyle(formatter: HtmlMultiThemesFormatter): string | undefined {
  const highlightLines = formatter.highlightLines;

  // Explicit `null` opts out of the inline style entirely, leaving the class to
  // do the highlighting. Absent still means the theme's `highlighted` style.
  if (highlightLines?.style === null) return undefined;
  if (highlightLines?.style && highlightLines.style !== "theme") return highlightLines.style;

  return themeHighlightStyle(formatter);
}

function themeHighlightStyle(formatter: HtmlMultiThemesFormatter): string | undefined {
  if (!formatter.defaultTheme) return undefined;
  if (formatter.defaultTheme === "light-dark()") return lightDarkHighlightStyle(formatter);

  const style = getThemeStyle(formatter.themes[formatter.defaultTheme], "highlighted");
  return styleToCss(style, { italic: formatter.italic }) || undefined;
}

function lightDarkHighlightStyle(formatter: HtmlMultiThemesFormatter): string | undefined {
  const light = getThemeStyle(formatter.themes.light, "highlighted");
  const dark = getThemeStyle(formatter.themes.dark, "highlighted");
  if (!light?.bg || !dark?.bg) {
    return undefined;
  }

  return lightDark("background-color", light.bg, dark.bg);
}

function lineNumberAttrs(formatter: HtmlMultiThemesFormatter, highlighted: boolean): HtmlAttrs {
  return mergeAttrs(
    { style: "-webkit-user-select: none; user-select: none;" },
    spanMultiThemesAttrs({
      scope: highlighted ? "line_number.highlighted" : "line_number",
      themes: formatter.themes,
      defaultTheme: formatter.defaultTheme,
      cssVariablePrefix: formatter.cssVariablePrefix,
      italic: formatter.italic,
    }),
  );
}

export function formatHtmlMultiThemes(
  source: string,
  events: readonly HighlightEvent[],
  formatter: HtmlMultiThemesFormatter,
  budget?: BudgetExhausted,
): string {
  const theme = formatter.defaultTheme ? formatter.themes[formatter.defaultTheme] : undefined;
  const openSpan = (span: HighlightSpan): string => openSpanTag(spanAttrs(span, formatter));
  if (isInlineStructure(formatter.structure)) {
    return formatHtmlSpans(source, events, {
      language: formatter.language,
      theme,
      openSpan,
    });
  }

  const lineLayout = "display: inline-block; width: 100%; min-height: 1lh; vertical-align: top;";
  const highlightStyle = highlightLineStyle(formatter);
  const body = formatHtmlLines(source, events, {
    language: formatter.language,
    theme,
    lines: formatter.highlightLines?.lines,
    lineNumbers: formatter.lineNumbers,
    lineNumberAttrs: {
      regular: lineNumberAttrs(formatter, false),
      highlighted: lineNumberAttrs(formatter, true),
    },
    highlightedAttrs: {
      className: formatter.highlightLines?.class,
      style: `${lineLayout}${highlightStyle ? ` ${highlightStyle}` : ""}`,
    },
    emptyStyle: lineLayout,
    openSpan,
  });

  const pre = openMultiThemesPreTag({
    preClass: formatter.preClass,
    themes: formatter.themes,
    defaultTheme: formatter.defaultTheme,
    cssVariablePrefix: formatter.cssVariablePrefix,
    attrs: budgetAttrs(formatter.preAttrs, budget),
  });
  const attrs = formatter.highlightLines
    ? mergeAttrs(
        { style: "display: block; width: fit-content; min-width: 100%; overflow-wrap: anywhere;" },
        formatter.codeAttrs,
      )
    : formatter.codeAttrs;
  const code = openCodeTag(formatter.language, attrs);

  return wrapWithHeader(`${pre}${code}${body}${closingTags()}`, formatter.header);
}
