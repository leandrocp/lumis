import { parsePatch, renderDiff, summarize, summaryToMarkdown } from "../src/index.js";
import type { FileDiffContentsLoader } from "../src/index.js";
import { commitFile, patchOf } from "../test/fixture.js";
import { DIFF_CSS, pre, proofPage } from "./page.js";

const COMMIT = "bf430e6fb";

const STYLE = `
  .sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
  .sides .lumis-diffs, .sides pre { font-size: 9px; }
`;

const FILES = parsePatch(patchOf(COMMIT));

const loadDiffFiles: FileDiffContentsLoader = async ({ name }) => ({
  oldFile: { name, contents: commitFile("before", name, COMMIT) },
  newFile: { name, contents: commitFile("after", name, COMMIT) },
});

export async function summarized(): Promise<string> {
  const markdown = summaryToMarkdown(await summarize(FILES, { loadDiffFiles }));
  return proofPage(
    "summarize counts the changed lines of each definition",
    "Lumis commit bf430e6fb, and its summary from summaryToMarkdown.",
    `<style>${DIFF_CSS}${STYLE}</style><div class="sides">${await renderDiff(FILES, { loadDiffFiles, disableLineNumbers: true })}${pre(markdown)}</div>`,
  );
}

export async function summaryData(): Promise<string> {
  return proofPage(
    "The same summary as JSON",
    "What summarize returns. Every field is always there.",
    pre(JSON.stringify(await summarize(FILES, { loadDiffFiles }), null, 2)),
  );
}
