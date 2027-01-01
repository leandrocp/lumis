import { renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { opened } from "./18-folds.js";
import { pair, PAIR_CSS, SCROLL_SCRIPT } from "./34-fixed-numbers.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

async function closedRows(options: RenderDiffOptions): Promise<string> {
  const files = commitDiffs().filter(({ name }) => name === NAME);
  const html = await renderDiff(files, {
    ...options,
    disableFileHeader: true,
    expandUnchanged: true,
    folds: [
      { side: "additions", lines: [3, 5], label: "imports" },
      { side: "additions", lines: [63, 65], label: "the end of a function" },
    ],
  });
  return opened(html, [2]);
}

export async function scrolledClosedRows(): Promise<string> {
  return proofPage(
    "Closed rows keep their label while the code scrolls",
    "expandUnchanged and two folds, the second one open. On the right, the code is scrolled by 90 pixels.",
    `<style>${DIFF_CSS}${PAIR_CSS}</style>
     ${pair("Unified", await closedRows({}))}
     ${pair("Split", await closedRows({ diffStyle: "split" }), "")}
     <script>${SCROLL_SCRIPT}</script>`,
  );
}
