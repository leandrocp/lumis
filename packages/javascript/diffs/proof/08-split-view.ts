import { renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage } from "./page.js";

/** A file of the commit with only its last hunk. */
function lastHunk(name: string): FileDiffMetadata {
  const file = commitDiffs().find((candidate) => candidate.name === name);
  if (file == null) throw new Error(`The commit has no ${name}`);
  file.hunks = file.hunks.slice(-1);
  return file;
}

export async function splitView(): Promise<string> {
  const code = lastHunk("packages/javascript/lumis/src/formatter/html.ts");
  const prose = lastHunk("crates/lumis/examples/html_multi_themes_light_dark.rs");
  return proofPage(
    "Split view puts the old file beside the new one",
    "The shorter side of a change gets empty rows, so both sides stay level.",
    `<style>${DIFF_CSS}</style>
     <h2>Each side scrolls on its own</h2>${await renderDiff(code, { diffStyle: "split" })}
     <h2>With overflow: "wrap", a wrapped line makes its row taller on both sides</h2>
     ${await renderDiff(prose, { diffStyle: "split", overflow: "wrap" })}`,
  );
}
