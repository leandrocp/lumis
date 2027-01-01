import { execFileSync } from "node:child_process";
import { parsePatch } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { commitPatch, gitCases } from "../test/fixture.js";
import { pre, proofPage, table } from "./page.js";

/** One row per file, with the totals git prints last. */
export function fileTable(files: readonly FileDiffMetadata[]): string {
  const rows = files.map((file) => {
    const added = file.hunks.reduce((total, hunk) => total + hunk.additionLines, 0);
    const removed = file.hunks.reduce((total, hunk) => total + hunk.deletionLines, 0);
    return { name: file.name, type: file.type, hunks: file.hunks.length, added, removed };
  });
  const added = rows.reduce((total, row) => total + row.added, 0);
  const removed = rows.reduce((total, row) => total + row.removed, 0);

  return table(
    ["name", "type", "hunks", "+", "-"],
    [
      ...rows.map((row) => [
        row.name,
        row.type,
        ...[row.hunks, row.added, row.removed].map(String),
      ]),
      [`${rows.length} files`, "", "", String(added), String(removed)],
    ],
  );
}

const REPOSITORY = new URL("../../../../", import.meta.url);

/**
 * `git diff --stat` of a patch. `git apply --stat` prints it from the patch
 * alone, and skips paths outside the directory it runs in.
 */
export function diffStat(patch: string): string {
  return execFileSync("git", ["apply", "--stat"], {
    input: patch,
    cwd: REPOSITORY,
    encoding: "utf8",
  });
}

function section(title: string, patch: string): string {
  return `<h2>${title}</h2><div class="beside"><div>${fileTable(parsePatch(patch))}</div>${pre(diffStat(patch))}</div>`;
}

export function parsedPatches(): string {
  return proofPage(
    "parsePatch reads git patches",
    "Left: the data parsePatch returns. Right: git's diffstat of the same patch.",
    section("Lumis commit 605f3b65d", commitPatch) + section("One file of each kind", gitCases),
  );
}
