import { escape } from "@lumis-sh/lumis/formatters/html";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import { buildDiffCss, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";

/** A new file and a file with two hunks. */
export const HUNKS: ReadonlySet<string> = new Set([
  "packages/javascript/lumis/src/core/light-dark.ts",
  "packages/javascript/lumis/src/formatter/html-multi-themes.ts",
]);

/** Lines of prose that are wider than the page. */
export const LONG_LINES: ReadonlySet<string> = new Set([
  "docs/content/formatters/html-multi-themes.mdx",
]);

const POLICY = "default-src 'none'; style-src 'nonce-proof'";

/** Rules a real page could have for its own elements. None of them may reach the diff. */
const HOST_CSS = `
  html { background: Canvas; color: CanvasText; }
  body { margin: 0; padding: 24px; font: 14px/1.5 system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  div { letter-spacing: 1px; text-align: center; }
  span { padding: 2px 6px; border: 1px dashed crimson; color: crimson; text-transform: uppercase; }
  p { margin: 0 0 16px; }
`;

/** A page with its own styles and a strict policy, around the diff of some files. */
export async function renderedDiff(
  colorScheme: "light" | "dark",
  names: ReadonlySet<string>,
  options: RenderDiffOptions = {},
): Promise<string> {
  const files = commitDiffs().filter((file) => names.has(file.name));
  const css = buildDiffCss({ light: githubLight, dark: githubDark });
  const call = `renderDiff(files, ${JSON.stringify(options)}) with color-scheme: ${colorScheme}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>renderDiff</title>
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<style nonce="proof">:root { color-scheme: ${colorScheme}; }${HOST_CSS}</style>
<style nonce="proof">${css}</style></head>
<body><h1>${escape(call)}</h1>
<p>Policy: ${escape(POLICY)}. The page's own CSS makes every <span>span look like this</span>, and the diff ignores it.</p>
${await renderDiff(files, options)}</body></html>`;
}
