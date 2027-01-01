import { diffFiles, renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation } from "../src/index.js";
import { DIFF_CSS, pre, proofPage } from "./page.js";

const NAME = "greet.ts";

const BEFORE = `export function greet(name: string): string {
  return "Hello, " + name;
}
`;

const AFTER = `export function greet(name: string): string {
  const text = "Hello, " + name;
  log("greeting");

  send(text);
  const face = "😀", other = face;
  return text;
}
`;

const STYLE = `
  .ldf-range.error { background: #ffd8b5; text-decoration: none; outline: 1px solid #bc4c00; }
  .ldf-range.hint { background: #ddf4ff; text-decoration: none; outline: 1px solid #0969da; }
`;

/** From the start of `first` on one line to the end of `last` on another. */
function annotation(
  side: DiffCodeAnnotation["side"],
  [startLine, first]: readonly [number, string],
  [endLine, last]: readonly [number, string],
  severity: "error" | "hint",
): DiffCodeAnnotation {
  const lines = (side === "deletions" ? BEFORE : AFTER).split("\n");
  const startColumn = lines[startLine - 1]?.indexOf(first) ?? -1;
  const endColumn = (lines[endLine - 1]?.indexOf(last) ?? -1) + last.length;
  return {
    side,
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
    class: severity,
    data: { severity },
  };
}

export async function annotatedRanges(): Promise<string> {
  const file = diffFiles({ name: NAME, contents: BEFORE }, { name: NAME, contents: AFTER });
  const annotations = [
    annotation("deletions", [2, '"Hello'], [2, "name"], "error"),
    annotation("additions", [2, '"Hello'], [2, "name"], "hint"),
    annotation("additions", [3, "eting"], [5, "send"], "error"),
    annotation("additions", [6, "other"], [6, "other"], "hint"),
  ];
  const html = await renderDiff(file, { annotations });
  const split = await renderDiff(file, { annotations, diffStyle: "split" });
  const [line = ""] =
    /<div class="ldf-row ldf-added">(?:(?!<\/div>).)*😀.*?<\/div>/su.exec(html) ?? [];
  return proofPage(
    "Annotations mark exact characters",
    "renderDiff with ranges as an editor reports them. The third one starts inside a string and ends two lines below.",
    `<style>${DIFF_CSS}${STYLE}</style>${html}
     <h2>The same in split view</h2>${split}
     <h2>The HTML of line 6, where the name is behind an emoji</h2>${pre(line)}`,
  );
}
