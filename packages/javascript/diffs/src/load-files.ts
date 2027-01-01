import { characterCount, splitLines } from "./hunks.js";
import type { FileContents, FileDiffMetadata, Hunk } from "./types.js";

/** Both versions of a file, in full. A rename without changes has no old one. */
export interface FileDiffLoadedFiles {
  oldFile: FileContents | null;
  newFile: FileContents;
}

/** Fetches both versions of a file that a patch shows in part. */
export type FileDiffContentsLoader = (fileDiff: FileDiffMetadata) => Promise<FileDiffLoadedFiles>;

/**
 * Whether a file has lines that its patch leaves out. The patch of a new or a
 * deleted file shows all of it, and a file without hunks has no rows.
 */
export function lacksLines(file: FileDiffMetadata): boolean {
  return file.isPartial && file.hunks.length > 0 && file.type !== "new" && file.type !== "deleted";
}

/** Puts both versions in full into a file that lacks lines, and keeps its hunks. */
export async function loadFile(
  file: FileDiffMetadata,
  load: FileDiffContentsLoader,
): Promise<FileDiffMetadata> {
  if (!lacksLines(file)) return file;
  const { oldFile, newFile } = await load(file);
  const deletionLines = splitLines(oldFile?.contents ?? "");
  const additionLines = splitLines(newFile.contents);
  const lang = file.lang ?? newFile.lang;
  const loaded: FileDiffMetadata = {
    ...file,
    ...(lang == null ? {} : { lang }),
    isPartial: false,
    hunks: file.hunks.map((hunk) => moveHunk(hunk)),
    deletionLines,
    additionLines,
    deletionCharacterCount: characterCount(deletionLines),
    additionCharacterCount: characterCount(additionLines),
  };
  checkLines(file, loaded);
  return loaded;
}

/** Points a hunk's indexes at the lines of whole files. */
function moveHunk(hunk: Hunk): Hunk {
  const deletionShift = hunk.deletionStart - 1 - hunk.deletionLineIndex;
  const additionShift = hunk.additionStart - 1 - hunk.additionLineIndex;
  return {
    ...hunk,
    deletionLineIndex: hunk.deletionLineIndex + deletionShift,
    additionLineIndex: hunk.additionLineIndex + additionShift,
    hunkContent: hunk.hunkContent.map((content) => ({
      ...content,
      deletionLineIndex: content.deletionLineIndex + deletionShift,
      additionLineIndex: content.additionLineIndex + additionShift,
    })),
  };
}

/** Throws when the patch was not made from the loaded versions. */
function checkLines(partial: FileDiffMetadata, loaded: FileDiffMetadata): void {
  for (const [index, hunk] of partial.hunks.entries()) {
    if (hunkText(partial, hunk) !== hunkText(loaded, loaded.hunks[index] ?? hunk)) {
      const place = (hunk.hunkSpecs ?? "").trimEnd();
      throw new Error(
        `loadDiffFiles returned versions of ${partial.name} that differ from the patch at ${place}`,
      );
    }
  }
}

function hunkText(file: FileDiffMetadata, hunk: Hunk): string {
  const { deletionLineIndex, deletionCount, additionLineIndex, additionCount } = hunk;
  return [
    ...file.deletionLines.slice(deletionLineIndex, deletionLineIndex + deletionCount),
    ...file.additionLines.slice(additionLineIndex, additionLineIndex + additionCount),
  ].join("");
}
