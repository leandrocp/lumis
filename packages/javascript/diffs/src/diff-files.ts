import { structuredPatch, type StructuredPatchHunk } from "diff";
import { characterCount, layoutHunks, splitLines } from "./hunks.js";
import type { ChangeTypes, FileContents, FileDiffMetadata } from "./types.js";

/** Unchanged lines around a change, as many as `git diff` shows. */
const CONTEXT_LINES = 3;

/**
 * Compares two versions of a file, line by line.
 *
 * The result holds both files in full, so {@link FileDiffMetadata.isPartial} is
 * false. An empty old file reads as a new file, and an empty new file as a
 * deleted one.
 *
 * ```ts
 * const file = diffFiles(
 *   { name: "math.ts", contents: "const a = 1\n" },
 *   { name: "math.ts", contents: "const a = 2\n" },
 * )
 * file.hunks[0].hunkSpecs  // "@@ -1 +1 @@"
 * ```
 */
export function diffFiles(oldFile: FileContents, newFile: FileContents): FileDiffMetadata {
  const { hunks } = structuredPatch(
    oldFile.name,
    newFile.name,
    oldFile.contents,
    newFile.contents,
    "",
    "",
    { context: CONTEXT_LINES },
  );
  const deletionLines = splitLines(oldFile.contents);
  const additionLines = splitLines(newFile.contents);
  const layout = layoutHunks(
    hunks,
    hunks.map((hunk) => hunkHeader(hunk)),
    false,
  );

  const last = layout.hunks.at(-1);
  const linesAfter =
    last == null ? 0 : additionLines.length - last.additionLineIndex - last.additionCount;
  const type = changeType(oldFile, newFile);
  const lang = newFile.lang ?? oldFile.lang;

  return {
    name: type === "deleted" ? oldFile.name : newFile.name,
    ...(type === "rename-pure" || type === "rename-changed" ? { prevName: oldFile.name } : {}),
    ...(lang == null ? {} : { lang }),
    type,
    hunks: layout.hunks,
    splitLineCount: layout.splitLineCount + linesAfter,
    unifiedLineCount: layout.unifiedLineCount + linesAfter,
    isPartial: false,
    deletionLines,
    additionLines,
    deletionCharacterCount: characterCount(deletionLines),
    additionCharacterCount: characterCount(additionLines),
  };
}

function changeType(oldFile: FileContents, newFile: FileContents): ChangeTypes {
  if (oldFile.contents === newFile.contents) {
    return oldFile.name === newFile.name ? "change" : "rename-pure";
  }
  if (oldFile.contents === "") return "new";
  if (newFile.contents === "") return "deleted";
  return oldFile.name === newFile.name ? "change" : "rename-changed";
}

/** The `@@` line git writes for a hunk. It leaves out a count of 1. */
function hunkHeader({ oldStart, oldLines, newStart, newLines }: StructuredPatchHunk): string {
  return `@@ -${headerRange(oldStart, oldLines)} +${headerRange(newStart, newLines)} @@`;
}

function headerRange(start: number, count: number): string {
  if (count === 1) return String(start);
  return `${count === 0 ? start - 1 : start},${count}`;
}
