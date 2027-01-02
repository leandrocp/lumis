/**
 * Renders a hunk of a file of 10,591 lines with the default options and with
 * `wholeFileMaxLines: Infinity`, and writes the HTML to `60-long-file.json`. Takes the
 * path of a clone of microsoft/TypeScript with the tags v5.7.3 and v5.8.3.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffLoadedFiles } from "../src/index.js";

const NAME = "src/compiler/types.ts";

/** Line of the new version on which the hunk to show starts. It is inside of a comment. */
const START = 4893;

const [clone] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

function git(...args: readonly string[]): string {
  const options = { encoding: "utf8", maxBuffer: 2 ** 30 } as const;
  return execFileSync("git", ["-C", clone ?? "", ...args], options);
}

const diff = git("diff", "v5.7.3", "v5.8.3", "--", NAME);
const [file] = parsePatch(diff);
const [header = "", ...hunks] = diff.split(/^(?=@@ )/mu);
const index = file?.hunks.findIndex(({ additionStart }) => additionStart === START) ?? -1;
const hunk = hunks[index];
if (hunk == null) throw new Error(`No hunk starts on line ${START}`);
const patch = header + hunk;
const oldFile = { name: NAME, contents: git("show", `v5.7.3:${NAME}`) };
const newFile = { name: NAME, contents: git("show", `v5.8.3:${NAME}`) };
const loadDiffFiles = async (): Promise<FileDiffLoadedFiles> => ({ oldFile, newFile });
const page = {
  lines: newFile.contents.trimEnd().split("\n").length,
  byDefault: await renderDiff(parsePatch(patch), { loadDiffFiles }),
  whole: await renderDiff(parsePatch(patch), { loadDiffFiles, wholeFileMaxLines: Infinity }),
};
const PATCH_COLORS = 'data-lumis-diffs-colors="patch"';
if (!page.byDefault.includes(PATCH_COLORS) || page.whole.includes(PATCH_COLORS)) {
  throw new Error("The limit does not decide where the colors come from");
}
writeFileSync("proof/60-long-file.json", `${JSON.stringify(page, null, 2)}\n`);
