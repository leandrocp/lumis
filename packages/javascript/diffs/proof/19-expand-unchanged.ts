import { renderDiff } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { opened } from "./18-folds.js";
import { DIFF_CSS, proofPage } from "./page.js";

const OPENED = "crates/lumis/examples/html_multi_themes_light_dark.rs";
const CLOSED = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

async function diff(name: string, diffStyle: "unified" | "split"): Promise<string> {
  return renderDiff(
    commitDiffs().filter((file) => file.name === name),
    { expandUnchanged: true, disableFileHeader: true, diffStyle },
  );
}

export async function expandedLines(): Promise<string> {
  return proofPage(
    "Unchanged lines between hunks open in place",
    "renderDiff with expandUnchanged. The page has no script.",
    `<style>${DIFF_CSS}</style>
     <h2>The first run open</h2>${opened(await diff(OPENED, "unified"), [0])}
     <h2>Two hunks in split view, with the runs between and behind them closed</h2>${await diff(CLOSED, "split")}`,
  );
}
