import type { Theme } from "@lumis-sh/lumis";
import { getThemeStyle, textDecoration } from "@lumis-sh/lumis/formatters/html";
import { tokenClass } from "./highlight.js";
import { ROW_COUNT_PARTS } from "./html.js";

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
 * The browser skips layout and paint for a file off screen and gives it the
 * height of its rows, which `rowCountRules` adds up.
 */
const LAYOUT = `[class^="lumis-diffs"] {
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
.lumis-diffs, .lumis-diffs-file, .lumis-diffs-header, .lumis-diffs-scroll, .lumis-diffs-lines { all: revert; }
.lumis-diffs {
  color: var(--lumis-diffs-fg);
  font: 12px/20px ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace;
  text-align: start;
}
.lumis-diffs-file {
  border: 1px solid var(--lumis-diffs-border);
  background-color: var(--lumis-diffs-bg);
  content-visibility: auto;
  contain-intrinsic-block-size: auto calc(1lh * (${ROW_COUNT_PARTS.map((part) => `var(--lumis-diffs-rows-${part}, 0)`).join(" + ")}));
}
.lumis-diffs-file + .lumis-diffs-file { margin-top: 16px; }
.lumis-diffs-header {
  display: flex;
  gap: 8px;
  padding: 8px 12px;
  background-color: var(--lumis-diffs-header-bg);
}
.lumis-diffs-name { flex: 1; overflow-wrap: anywhere; font-weight: bold; }
.lumis-diffs-notice { color: var(--lumis-diffs-muted); }
.lumis-diffs-scroll { overflow-x: auto; }
.lumis-diffs-header + * { border-top: 1px solid var(--lumis-diffs-border); }
.lumis-diffs-lines { width: max-content; min-width: 100%; }
.lumis-diffs-row { display: flex; }
.lumis-diffs-number, .lumis-diffs-sign, .lumis-diffs-hunk, .lumis-diffs-note, .lumis-diffs-empty {
  -webkit-user-select: none;
  user-select: none;
}
.lumis-diffs-number {
  flex: none;
  box-sizing: content-box;
  width: calc(var(--lumis-diffs-digits) * 1ch);
  padding: 0 8px;
  color: var(--lumis-diffs-muted);
  text-align: end;
}
.lumis-diffs-sign { flex: none; width: 1ch; padding: 0 8px; white-space: pre; }
.lumis-diffs-code { flex: 1; padding-inline-end: 12px; white-space: pre; }
.lumis-diffs-line > .lumis-diffs-code { padding-inline-start: 12px; }
.lumis-diffs-added { background-color: var(--lumis-diffs-added-bg); }
.lumis-diffs-removed { background-color: var(--lumis-diffs-removed-bg); }
.lumis-diffs-hunk, .lumis-diffs-empty { background-color: var(--lumis-diffs-header-bg); }
.lumis-diffs-hunk, .lumis-diffs-note { color: var(--lumis-diffs-muted); }
.lumis-diffs-count-added, .lumis-diffs-added > .lumis-diffs-sign { color: var(--lumis-diffs-added); }
.lumis-diffs-count-removed, .lumis-diffs-removed > .lumis-diffs-sign { color: var(--lumis-diffs-removed); }
.lumis-diffs-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.lumis-diffs-split > :last-child { border-inline-start: 1px solid var(--lumis-diffs-border); }
.lumis-diffs-wrap .lumis-diffs-lines { width: auto; }
.lumis-diffs-wrap .lumis-diffs-code { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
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
    (_, index) => `.lumis-diffs-digits-${index + 1} { --lumis-diffs-digits: ${index + 1}; }\n`,
  ).join("");
}

function rowCountRules(): string {
  return ROW_COUNT_PARTS.map(
    (part) => `.lumis-diffs-rows-${part} { --lumis-diffs-rows-${part}: ${part}; }\n`,
  ).join("");
}

function mix(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

/** Colors of changed rows. Themes set the text color of a change, its background, or both. */
function changeColors(theme: Theme, scope: string, fallback: string): [string, string] {
  const { fg, bg } = getThemeStyle(theme, scope) ?? {};
  const color = fg ?? bg ?? fallback;
  return [fg ?? "currentcolor", fg == null && bg != null ? bg : mix(color, 15)];
}

function variables(theme: Theme): Record<string, string> {
  const { fg = "currentcolor", bg = "transparent" } = getThemeStyle(theme, "normal") ?? {};
  const [added, addedBg] = changeColors(theme, "diff.plus", "green");
  const [removed, removedBg] = changeColors(theme, "diff.minus", "red");
  return {
    fg,
    bg,
    muted: getThemeStyle(theme, "line_number")?.fg ?? fg,
    border: mix(fg, 20),
    "header-bg": mix(fg, 6),
    added,
    "added-bg": addedBg,
    removed,
    "removed-bg": removedBg,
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
