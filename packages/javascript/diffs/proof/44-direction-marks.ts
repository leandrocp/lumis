import { escape } from "@lumis-sh/lumis/formatters/html";
import { diffFiles, renderDiff } from "../src/index.js";
import { DIFF_CSS, proofPage } from "./page.js";

const CODE = [
  "x = \u200F10 - 3;",
  "x = \u061C10 - 3;",
  "if (a \u200F< 1 - 2) stop();",
  "// \u200Fשלום עולם\u200F 10 - 3",
  "// \u061Cملف جديد\u061C 10 - 3",
];

const PAIRS = [
  'f("שלום", 12);',
  'f("שלום\u200E", 12);',
  "/* ملف */ - 10 - 3;",
  "/* ملف\u200E */ - 10 - 3;",
];

export const PAIR_CSS = `
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .pair h2 { margin-top: 12px; }
  .pair pre { font: 12px/20px ui-monospace, "DejaVu Sans Mono", monospace; }
`;

export async function pair(name: string, lines: readonly string[]): Promise<string> {
  const contents = `${lines.join("\n")}\n`;
  const html = await renderDiff(diffFiles({ name, contents: "" }, { name, contents }));
  return `<div class="pair">
    <div><h2>As a browser draws the text</h2><pre>${escape(`${name}\n\n${contents}`)}</pre></div>
    <div><h2>renderDiff</h2>${html}</div>
  </div>`;
}

export async function directionMarks(): Promise<string> {
  return proofPage(
    "Invisible marks around numbers",
    "On the left, the first two lines read as 3 - 10. The code subtracts 3 from 10. Below, U+200E puts the code behind a word in order, and still does with a mark.",
    `<style>${DIFF_CSS}${PAIR_CSS}</style>${await pair("src/\u200F2026_01.ts", CODE)}
     ${await pair("src/mark.ts", PAIRS)}`,
  );
}
