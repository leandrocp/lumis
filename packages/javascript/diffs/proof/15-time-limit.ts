import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { DIFF_CSS, proofPage } from "./page.js";

/** 100,000 lines take longer than 20 ms on any machine, and one line does not. */
const LINES = "let x = f(1);\n".repeat(100_000);
const BUDGET = { timeLimit: 20 };

function change(name: string, lines: string): FileDiffMetadata {
  return diffFiles(
    { name, contents: `${lines}let total = sum(1, 2);\n` },
    { name, contents: `${lines}let total = sum(1, 3);\n` },
  );
}

export async function timeLimit(): Promise<string> {
  const html = await renderDiff([change("slow.rs", LINES), change("fast.rs", "")], {
    budget: BUDGET,
    wholeFileMaxLines: Infinity,
  });
  if (html.split('data-lumis-diffs-colors="none"').length !== 2) {
    throw new Error("Not exactly one file reached the time limit");
  }
  return proofPage(
    "A file that reaches the time limit is drawn without colors",
    `One call, renderDiff([slow, fast], { budget: ${JSON.stringify(BUDGET)} }). The first file has 100,001 lines.`,
    `<style>${DIFF_CSS}</style>${html}`,
  );
}
