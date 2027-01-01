import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { AFTER, BEFORE } from "../test/trojan-source.js";
import { DIFF_CSS, proofPage } from "./page.js";

const CSS = `[data-lumis-diffs-controls] { border-left: 4px solid #cf222e; }`;

function change(name: string, rest: string): FileDiffMetadata {
  return diffFiles(
    { name, contents: `const limit = 3;\n${rest}` },
    { name, contents: `const limit = 5;\n${rest}` },
  );
}

export async function controlNotice(): Promise<string> {
  const files = [
    diffFiles(BEFORE, AFTER),
    change("src/\u202Ecod.exe.ts", ""),
    change("src/line-not-shown.ts", `${"next();\n".repeat(20)}// \u202E\n`),
    change("src/plain.ts", ""),
  ];
  return proofPage(
    "A file says that it has characters which change the order of text",
    "The red edge comes from a rule of this page for the attribute of the file.",
    `<style>${DIFF_CSS}${CSS}</style>${await renderDiff(files)}`,
  );
}
