import { diffFiles, parsePatch } from "../src/index.js";
import type { FileDiffMetadata, Hunk } from "../src/index.js";
import { commitFile, commitPatch } from "../test/fixture.js";
import { diffStat, fileTable } from "./02-parse-patch.js";
import { pre, proofPage, table } from "./page.js";

/** The part of the commit that the picture shows. */
const DIRECTORY = "packages/javascript/";

/** Both versions of every file in the commit, compared by `diffFiles`. */
export function commitDiffs(): FileDiffMetadata[] {
  return parsePatch(commitPatch).map(({ name }) =>
    diffFiles(
      { name, contents: commitFile("before", name) },
      { name, contents: commitFile("after", name) },
    ),
  );
}

function ranges(hunk: Hunk): string {
  const { deletionStart, deletionCount, additionStart, additionCount } = hunk;
  return `@@ -${deletionStart},${deletionCount} +${additionStart},${additionCount} @@`;
}

/** The hunks of each file, as `diffFiles` and git place them. */
function hunkTable(files: readonly FileDiffMetadata[], fromGit: readonly FileDiffMetadata[]) {
  const rows = files.flatMap((file, fileIndex) =>
    file.hunks.map((hunk, index) => {
      const gitHunk = fromGit[fileIndex]?.hunks[index];
      return [
        file.name.replace(DIRECTORY, ""),
        ranges(hunk),
        gitHunk == null ? "" : ranges(gitHunk),
      ];
    }),
  );
  return table(["name", "diffFiles", "git's patch"], rows);
}

export function diffedFiles(): string {
  const patch = commitPatch
    .split(/^(?=diff --git )/mu)
    .filter((part) => part.startsWith(`diff --git a/${DIRECTORY}`))
    .join("");
  const files = commitDiffs()
    .filter((file) => file.name.startsWith(DIRECTORY))
    .map((file) => Object.assign(file, { name: file.name.replace(DIRECTORY, "") }));
  return proofPage(
    "diffFiles compares two versions of a file",
    `Left: the data diffFiles returns for the files of Lumis commit 605f3b65d in ${DIRECTORY}, before and after it. Right: git's diffstat of the same files.`,
    `<div class="beside"><div>${fileTable(files)}</div>${pre(diffStat(patch))}</div>
     <h2>Every hunk</h2>${hunkTable(files, parsePatch(patch))}`,
  );
}
