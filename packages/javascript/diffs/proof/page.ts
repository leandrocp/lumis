import { escape } from "@lumis-sh/lumis/formatters/html";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import { buildDiffCss } from "../src/index.js";

/** The CSS for the output of `renderDiff`, in GitHub's themes. */
export const DIFF_CSS = buildDiffCss({ light: githubLight, dark: githubDark });

const STYLE = `
  body { margin: 0; padding: 24px; font: 14px/1.5 system-ui, sans-serif; color: #1f2328; background: #fff; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 24px 0 8px; font-size: 15px; }
  p { margin: 0 0 12px; color: #57606a; }
  pre, code, td.mono { font: 12px/1.5 ui-monospace, "DejaVu Sans Mono", monospace; }
  pre { margin: 0; padding: 12px; background: #f6f8fa; border: 1px solid #d0d7de; white-space: pre-wrap; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 4px 10px; border: 1px solid #d0d7de; text-align: left; vertical-align: top; }
  th { background: #f6f8fa; }
  .beside { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 24px; align-items: start; }
`;

/** A proof page around `body`, which is trusted HTML. */
export function proofPage(title: string, note: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title>
<style>${STYLE}</style></head><body><h1>${escape(title)}</h1><p>${escape(note)}</p>${body}</body></html>`;
}

/** A table whose cells are plain text. */
export function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const header = head.map((cell) => `<th>${escape(cell)}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td class="mono">${escape(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

export function pre(text: string): string {
  return `<pre>${escape(text)}</pre>`;
}
