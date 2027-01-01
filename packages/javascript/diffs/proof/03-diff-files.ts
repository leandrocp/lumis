import { diffFiles, parsePatch } from "../src/index.js";
import type { FileDiffMetadata, Hunk } from "../src/index.js";
import { commitFile, commitPatch } from "../test/fixture.js";
import { diffStat, fileTable } from "./02-parse-patch.js";
import { pre, proofPage, table } from "./page.js";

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

/** The hunks of each file with more than one, as `diffFiles` and git place them. */
function hunkTable(files: readonly FileDiffMetadata[]): string {
  const fromGit = parsePatch(commitPatch);
  const rows = files.flatMap((file, fileIndex) =>
    file.hunks.length === 1
      ? []
      : file.hunks.map((hunk, index) => {
          const gitHunk = fromGit[fileIndex]?.hunks[index];
          return [file.name, ranges(hunk), gitHunk == null ? "" : ranges(gitHunk)];
        }),
  );
  return table(["name", "diffFiles", "git's patch"], rows);
}

export function diffedFiles(): string {
  const files = commitDiffs();
  return proofPage(
    "diffFiles compares two versions of a file",
    "Left: the data diffFiles returns for the files of Lumis commit 605f3b65d, before and after it. Right: git's diffstat of that commit.",
    `<h2>Every file</h2><div class="beside"><div>${fileTable(files)}</div>${pre(diffStat(commitPatch))}</div>
     <h2>Hunks of the files with more than one</h2>${hunkTable(files)}`,
  );
}
