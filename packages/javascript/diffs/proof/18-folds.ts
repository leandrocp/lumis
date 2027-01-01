import { renderDiff } from "../src/index.js";
import type { DiffFold } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

const FOLDS: readonly DiffFold[] = [
  { side: "additions", lines: [3, 5], label: "imports" },
  { side: "additions", lines: [59, 63], label: "the end of a function" },
];

const CLOSED = "<details ";

/** The page after the reader opened some of its folds, by their index from the top. */
export function opened(html: string, folds: readonly number[]): string {
  return html
    .split(CLOSED)
    .reduce(
      (page, part, index) =>
        `${page}${folds.includes(index - 1) ? "<details open " : CLOSED}${part}`,
    );
}

export async function foldedLines(): Promise<string> {
  const files = commitDiffs().filter(({ name }) => name === NAME);
  const html = await renderDiff(files, { folds: FOLDS });
  const split = await renderDiff(files, { folds: FOLDS, diffStyle: "split" });
  return proofPage(
    "Folds open in place",
    "renderDiff with a fold on lines 3 to 5 and one on lines 59 to 63 of the new file. The page has no script.",
    `<style>${DIFF_CSS}</style>
     <h2>The first fold closed and the second one open</h2>${opened(html, [1])}
     <h2>Split view with both open</h2>${opened(split, [0, 1])}`,
  );
}
