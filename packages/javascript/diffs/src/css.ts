import type { Theme } from "@lumis-sh/lumis";
import { getThemeStyle, textDecoration } from "@lumis-sh/lumis/formatters/html";
import { ROW_COUNT_PARTS } from "./html.js";
import { tokenClass } from "./token-class.js";

/** A theme for each color scheme. Use one theme twice for a diff that never changes. */
export interface DiffThemes {
  light: Theme;
  dark: Theme;
}

type Style = NonNullable<ReturnType<typeof getThemeStyle>>;

/** The scopes that no token has. */
const PAGE_SCOPES: ReadonlySet<string> = new Set([
  "normal",
  "line_number",
  "line_number.highlighted",
]);

/** Lumis themes have no color for it. This one shows on the red and green of changed rows. */
const SELECTED_COLOR = "#bf8700";

/** Widest line number that `LAYOUT` has a column for, in digits. */
const MAX_DIGITS = 8;

/**
 * The first two rules drop what the page's own rules for bare elements, such as
 * `span { color: red }`, do to a diff. They come first, so every later rule
 * wins over them.
 *
 * Rows and tokens get a short list instead of `all`. When a reader copies,
 * Chromium writes the matched rules into a `style` on every copied element, and
 * `all` stands for hundreds of properties, so 11,000 rows crashed the tab.
 *
 * The gutter of a row stays in place while the code scrolls under it, so each
 * row has an opaque color for it to inherit. It begins 2px early, because on a
 * screen with a scale such as 125% Chromium can draw it a pixel off. It ends
 * 3px before the code, for the outline of a range in the first column.
 *
 * Code reads from left to right, also in a page that does not. A file name or a
 * label with Arabic or Hebrew letters keeps the text beside it in order. What the
 * page puts into a comment row has the direction of the page.
 *
 * A control character that changes the order of the text behind it ends with the
 * block that it is in, so it gets an inline block. In an element that has only
 * `unicode-bidi: isolate`, U+2066 takes the end of that element for its own, and
 * the rest of the line is still in the wrong order.
 *
 * U+200E stays in its line and keeps its effect. It only ever draws code nearer to the order of
 * the source, such as a number behind a Hebrew word, and without it the number moves.
 *
 * A token with Hebrew or Arabic words gets `embed`. With `isolate`, each part of a token that a mark
 * cuts would have its own order, and the words of a comment would change places.
 *
 * The browser skips layout and paint for a file off screen and gives it the
 * height of its rows, which `rowCountRules` adds up.
 */
const LAYOUT = `.lumis-diffs, [class^="ldf-"] {
  display: revert;
  margin: revert;
  padding: revert;
  border: revert;
  color: revert;
  background: revert;
  font: revert;
  letter-spacing: revert;
  text-align: revert;
  text-decoration: revert;
  text-transform: revert;
}
.lumis-diffs, .ldf-file, .ldf-header, .ldf-scroll, .ldf-lines { all: revert; }
.lumis-diffs {
  color: var(--lumis-diffs-fg);
  font: 12px/20px ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace;
  text-align: start;
  direction: ltr;
}
.lumis-diffs { --lumis-diffs-columns: 1; }
.ldf-unified { --lumis-diffs-columns: 2; }
.ldf-no-numbers { --lumis-diffs-columns: 0; }
.ldf-file {
  --lumis-diffs-number: calc(var(--lumis-diffs-digits) * 1ch + 16px);
  --lumis-diffs-sign: calc(1ch + 16px);
  --lumis-diffs-gutter: calc(var(--lumis-diffs-columns) * var(--lumis-diffs-number) + var(--lumis-diffs-sign));
  border: 1px solid var(--lumis-diffs-border);
  background-color: var(--lumis-diffs-bg);
  content-visibility: auto;
  contain-intrinsic-block-size: auto calc(1lh * (${ROW_COUNT_PARTS.map((part) => `var(--lumis-diffs-rows-${part}, 0)`).join(" + ")}));
}
.ldf-file + .ldf-file { margin-top: 16px; }
.ldf-header {
  display: flex;
  gap: 8px;
  padding: 8px 12px;
  background-color: var(--lumis-diffs-header-bg);
}
.ldf-name { flex: 1; overflow-wrap: anywhere; font-weight: bold; }
.ldf-path, .ldf-label { unicode-bidi: isolate; }
.ldf-notice { color: var(--lumis-diffs-muted); }
.ldf-scroll { overflow-x: auto; }
.ldf-header + * { border-top: 1px solid var(--lumis-diffs-border); }
.ldf-lines { width: max-content; min-width: 100%; }
.ldf-row { display: flex; background-color: var(--lumis-diffs-bg); }
.ldf-gutter {
  position: sticky;
  inset-inline-start: -2px;
  flex: none;
  box-sizing: border-box;
  width: calc(var(--lumis-diffs-gutter) - 1px);
  margin-inline-start: -2px;
  padding-inline-start: 2px;
  background: inherit;
  white-space: nowrap;
}
.ldf-line > .ldf-gutter { width: auto; }
.ldf-gutter, .ldf-hunk, .ldf-note, .ldf-empty {
  -webkit-user-select: none;
  user-select: none;
}
.ldf-number {
  display: inline-block;
  box-sizing: border-box;
  width: var(--lumis-diffs-number);
  padding: 0 8px;
  color: var(--lumis-diffs-muted);
  text-align: end;
}
.ldf-no-numbers .ldf-number { display: none; }
.ldf-unified .ldf-added .ldf-number { margin-inline-start: var(--lumis-diffs-number); }
.ldf-unified .ldf-removed .ldf-number { margin-inline-end: var(--lumis-diffs-number); }
.ldf-sign { display: inline-block; box-sizing: border-box; width: calc(var(--lumis-diffs-sign) - 3px); padding-inline: 8px 5px; }
.ldf-code { flex: 1; padding-inline: 3px 12px; white-space: pre; }
.ldf-line > .ldf-code { padding-inline-start: 12px; }
.ldf-range { text-decoration: underline 2px var(--lumis-diffs-muted); text-underline-offset: 3px; }
.ldf-definition { background: color-mix(in srgb, var(--lumis-diffs-muted) 18%, transparent); text-decoration: none; }
.ldf-range[tabindex] { scroll-margin-inline-start: var(--lumis-diffs-gutter); }
.ldf-range[tabindex]:focus-visible { outline: 2px solid var(--lumis-diffs-fg); }
.ldf-message {
  inset: auto;
  box-sizing: border-box;
  width: max-content;
  max-width: min(60ch, 100vw - 16px);
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--lumis-diffs-border);
  border-radius: 6px;
  background-color: var(--lumis-diffs-bg);
  box-shadow: 0 4px 12px rgb(0 0 0 / 20%);
  color: var(--lumis-diffs-fg);
  overflow-wrap: anywhere;
  white-space: pre-line;
  unicode-bidi: plaintext;
}
.ldf-range:empty::before { content: " "; }
[data-lumis-diffs-ltr~="apart"] { unicode-bidi: embed; direction: ltr; }
[data-lumis-diffs-ltr~="start"]::before, [data-lumis-diffs-ltr~="end"]::after { content: "\\200E"; }
.ldf-control { display: inline-block; line-height: 14px; vertical-align: 1px; }
.ldf-control[aria-label="U+200E"] { display: inline; }
.ldf-control::before {
  content: attr(aria-label);
  display: inline-block;
  padding: 0 3px;
  border: 1px solid;
  border-radius: 3px;
  color: var(--lumis-diffs-fg);
  font: bold 10px/12px ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace;
}
.ldf-added { background-color: var(--lumis-diffs-added-bg); }
.ldf-removed { background-color: var(--lumis-diffs-removed-bg); }
.ldf-hunk, .ldf-empty { background-color: var(--lumis-diffs-header-bg); }
.ldf-hunk, .ldf-note { color: var(--lumis-diffs-muted); }
.ldf-count-added, .ldf-added .ldf-sign { color: var(--lumis-diffs-added); }
.ldf-count-removed, .ldf-removed .ldf-sign { color: var(--lumis-diffs-removed); }
.ldf-summary {
  display: block;
  box-sizing: border-box;
  padding: 0 12px;
  background-color: var(--lumis-diffs-header-bg);
  color: var(--lumis-diffs-muted);
  cursor: pointer;
  list-style: none;
  -webkit-user-select: none;
  user-select: none;
}
.ldf-summary::-webkit-details-marker { display: none; }
.ldf-summary::before { content: "▸"; content: "▸" / ""; display: inline-block; width: 2ch; }
.ldf-fold[open] > .ldf-summary::before { content: "▾"; content: "▾" / ""; }
.ldf-label { color: var(--lumis-diffs-fg); }
.ldf-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ldf-split > :last-child { border-inline-start: 1px solid var(--lumis-diffs-border); }
.ldf-selected {
  background-image: linear-gradient(var(--lumis-diffs-selected-bg), var(--lumis-diffs-selected-bg));
  box-shadow: inset 3px 0 var(--lumis-diffs-selected);
}
.ldf-selected > .ldf-gutter { box-shadow: inset 5px 0 var(--lumis-diffs-selected); }
.lumis-diffs-selectable .ldf-number { cursor: pointer; }
.lumis-diffs-selectable .ldf-number:hover { color: var(--lumis-diffs-fg); }
.ldf-number:focus-visible { outline: 2px solid var(--lumis-diffs-fg); outline-offset: -2px; }
.ldf-scroll { container-type: inline-size; }
.ldf-comments { overflow-x: auto; }
.ldf-comments:dir(rtl) { direction: rtl; }
.ldf-scroll .ldf-comments, .ldf-scroll .ldf-summary { position: sticky; left: 0; width: 100cqi; }
.ldf-wrap .ldf-lines { width: auto; }
.ldf-wrap .ldf-code { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

/**
 * Builds the CSS for the HTML of `renderDiff` and `renderFile`: the layout, and the colors of two
 * Lumis themes.
 *
 * Colors follow the page's `color-scheme`, through `light-dark()`. A page that
 * sets none gets the light theme, and so does a browser without that function.
 * Bold, italic and underlines apply when both themes agree on them, because
 * `light-dark()` covers colors only.
 *
 * ```ts
 * import githubDark from "@lumis-sh/themes/github_dark"
 * import githubLight from "@lumis-sh/themes/github_light"
 *
 * const css = buildDiffCss({ light: githubLight, dark: githubDark })
 * ```
 */
export function buildDiffCss(themes: DiffThemes): string {
  return [LAYOUT, digitRules(), rowCountRules(), variableRules(themes), tokenRules(themes)].join(
    "",
  );
}

function digitRules(): string {
  return Array.from(
    { length: MAX_DIGITS },
    (_, index) => `.ldf-digits-${index + 1} { --lumis-diffs-digits: ${index + 1}; }\n`,
  ).join("");
}

function rowCountRules(): string {
  return ROW_COUNT_PARTS.map(
    (part) => `.ldf-rows-${part} { --lumis-diffs-rows-${part}: ${part}; }\n`,
  ).join("");
}

function mix(color: string, percent: number, base = "var(--lumis-diffs-bg)"): string {
  return `color-mix(in srgb, ${color} ${percent}%, ${base})`;
}

/** Colors of changed rows. Themes set the text color of a change, its background, or both. */
function changeColors(theme: Theme, scope: string, fallback: string): [string, string] {
  const { fg, bg } = getThemeStyle(theme, scope) ?? {};
  const color = fg ?? bg ?? fallback;
  return [fg ?? "currentcolor", fg == null && bg != null ? bg : mix(color, 15)];
}

function variables(theme: Theme): Record<string, string> {
  // The color of the page, since the line numbers have to cover the code that scrolls under them.
  const { fg = "currentcolor", bg = "Canvas" } = getThemeStyle(theme, "normal") ?? {};
  const [added, addedBg] = changeColors(theme, "diff.plus", "green");
  const [removed, removedBg] = changeColors(theme, "diff.minus", "red");
  return {
    fg,
    bg,
    muted: getThemeStyle(theme, "line_number")?.fg ?? fg,
    border: mix(fg, 20, "transparent"),
    "header-bg": mix(fg, 6),
    added,
    "added-bg": addedBg,
    removed,
    "removed-bg": removedBg,
    selected: SELECTED_COLOR,
    "selected-bg": mix(SELECTED_COLOR, 25, "transparent"),
  };
}

/**
 * The plain values come first, because a browser without `light-dark()` accepts
 * it in a variable and then draws no color where the variable is used.
 */
function variableRules({ light, dark }: DiffThemes): string {
  const darkValues = variables(dark);
  const plain: string[] = [];
  const both: string[] = [];
  for (const [name, value] of Object.entries(variables(light))) {
    plain.push(`  --lumis-diffs-${name}: ${value};\n`);
    both.push(`    --lumis-diffs-${name}: light-dark(${value}, ${darkValues[name] ?? value});\n`);
  }
  return `.lumis-diffs {\n${plain.join("")}}
@supports (color: light-dark(red, red)) {\n  .lumis-diffs {\n${both.join("")}  }\n}\n`;
}

function tokenRules({ light, dark }: DiffThemes): string {
  const scopes = new Set([...Object.keys(light.highlights), ...Object.keys(dark.highlights)]);
  return [...scopes]
    .filter((scope) => !PAGE_SCOPES.has(scope))
    .toSorted()
    .map((scope) => {
      const css = tokenCss(getThemeStyle(light, scope) ?? {}, getThemeStyle(dark, scope) ?? {});
      return css === "" ? "" : `.${tokenClass(scope)} {${css} }\n`;
    })
    .join("");
}

/** What one scope looks like in both themes. */
function tokenCss(light: Style, dark: Style): string {
  const decoration = textDecoration(light);
  return [
    colorCss("color", "currentcolor", light.fg, dark.fg),
    colorCss("background-color", "transparent", light.bg, dark.bg),
    light.bold === true && dark.bold === true ? " font-weight: bold;" : "",
    light.italic === true && dark.italic === true ? " font-style: italic;" : "",
    decoration !== "none" && decoration === textDecoration(dark)
      ? ` text-decoration: ${decoration};`
      : "",
  ].join("");
}

/** `unset` is the value for a theme that leaves the property alone. */
function colorCss(property: string, unset: string, light = unset, dark = unset): string {
  if (light === dark) return light === unset ? "" : ` ${property}: ${light};`;
  return ` ${property}: ${light}; ${property}: light-dark(${light}, ${dark});`;
}
