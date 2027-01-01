import { parsePatch as parseUnifiedDiff, type StructuredPatch } from "diff";
import { layoutHunks } from "./hunks.js";
import type { ChangeTypes, FileDiffMetadata } from "./types.js";

const MISSING_FILE = "/dev/null";
const INDEX_LINE = /^index ([0-9a-f]+)\.\.([0-9a-f]+)(?: (\d+))?\r?$/u;

/**
 * Parses the output of `git diff` or `diff -u` into one entry per file.
 *
 * Text around the diffs, such as the message `git show` prints, is skipped. A
 * hunk whose line counts do not match its header throws.
 *
 * ```ts
 * const [file] = parsePatch(patch)
 * file.name                    // "src/index.ts"
 * file.hunks[0].additionLines  // 7
 * ```
 */
export function parsePatch(patch: string): FileDiffMetadata[] {
  const { hunkHeaders, indexLines } = readSkippedLines(patch);
  const files: FileDiffMetadata[] = [];

  for (const source of parseUnifiedDiff(patch)) {
    const headers = hunkHeaders.splice(0, source.hunks.length);
    const indexLine = source.isGit === true ? (indexLines.shift() ?? "") : "";
    // Text with no diff in it, such as a commit message, parses as a nameless file.
    const hasDiff = source.isGit === true || source.oldFileName != null || source.hunks.length > 0;
    if (!hasDiff) continue;
    files.push(readFile(source, headers, indexLine));
  }

  return files;
}

/**
 * The lines `diff` checks and then drops: the `@@` line of each hunk, which
 * carries git's heading, and the `index` line of each `diff --git` section, or
 * an empty string for a section without one. Every line inside a hunk starts
 * with its marker, so none of them can look like either.
 */
function readSkippedLines(patch: string): { hunkHeaders: string[]; indexLines: string[] } {
  const hunkHeaders: string[] = [];
  const indexLines: string[] = [];

  for (const line of patch.split("\n")) {
    if (/^@@\s/u.test(line)) {
      hunkHeaders.push(line);
    } else if (line.startsWith("diff --git ")) {
      indexLines.push("");
    } else if (indexLines.at(-1) === "" && INDEX_LINE.test(line)) {
      indexLines[indexLines.length - 1] = line;
    }
  }

  return { hunkHeaders, indexLines };
}

function readFile(
  source: StructuredPatch,
  headers: readonly string[],
  indexLine: string,
): FileDiffMetadata {
  const { oldName, newName } = readNames(source);
  if (source.isGit !== true && source.hunks.length === 0) {
    throw new Error(`The patch has a file header for ${newName} but no hunks`);
  }

  const type = changeType(source, oldName, newName);
  const deletionLines = sideLines(source, "+");
  const additionLines = sideLines(source, "-");

  return {
    name: type === "deleted" ? oldName : newName,
    ...(type === "rename-pure" || type === "rename-changed" ? { prevName: oldName } : {}),
    ...readGitDetails(source, indexLine),
    type,
    ...layoutHunks(source.hunks, headers),
    isPartial: true,
    deletionLines,
    additionLines,
    deletionCharacterCount: characterCount(deletionLines),
    additionCharacterCount: characterCount(additionLines),
  };
}

/** The two paths, without the `a/` and `b/` that git puts before them. */
function readNames(source: StructuredPatch): { oldName: string; newName: string } {
  const { oldFileName: oldName, newFileName: newName } = source;
  if (oldName == null || newName == null) {
    throw new Error("The patch has a section that does not name its files");
  }

  const isPrefixed =
    (oldName === MISSING_FILE || oldName.startsWith("a/")) &&
    (newName === MISSING_FILE || newName.startsWith("b/"));
  if (!isPrefixed) return { oldName, newName };
  return {
    oldName: oldName === MISSING_FILE ? oldName : oldName.slice(2),
    newName: newName === MISSING_FILE ? newName : newName.slice(2),
  };
}

function changeType(source: StructuredPatch, oldName: string, newName: string): ChangeTypes {
  if (source.isCreate === true || oldName === MISSING_FILE) return "new";
  if (source.isDelete === true || newName === MISSING_FILE) return "deleted";

  const isRename =
    source.isGit === true
      ? source.isRename === true || source.isCopy === true
      : oldName !== newName;
  if (!isRename) return "change";
  return source.hunks.length === 0 ? "rename-pure" : "rename-changed";
}

function readGitDetails(
  source: StructuredPatch,
  indexLine: string,
): Pick<FileDiffMetadata, "mode" | "prevMode" | "prevObjectId" | "newObjectId"> {
  const [, prevObjectId, newObjectId, indexMode] = INDEX_LINE.exec(indexLine) ?? [];
  const mode = source.newMode ?? source.oldMode ?? indexMode;
  return {
    ...(mode == null ? {} : { mode }),
    ...(source.oldMode == null || source.newMode == null ? {} : { prevMode: source.oldMode }),
    ...(prevObjectId == null ? {} : { prevObjectId }),
    ...(newObjectId == null ? {} : { newObjectId }),
  };
}

/** The lines one side of a patch shows: every line but the other side's. */
function sideLines(source: StructuredPatch, otherSide: "+" | "-"): string[] {
  return source.hunks.flatMap(({ lines }) =>
    lines.flatMap((line, index) => {
      if (line.startsWith(otherSide) || line.startsWith("\\")) return [];
      const ending = lines[index + 1]?.startsWith("\\") === true ? "" : "\n";
      return [`${lineText(line)}${ending}`];
    }),
  );
}

/** A blank context line can lack its leading space, when an editor trimmed it. */
function lineText(line: string): string {
  return line === "\r" ? line : line.slice(1);
}

function characterCount(lines: readonly string[]): number {
  return lines.reduce((total, line) => total + line.length, 0);
}
