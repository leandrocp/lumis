import type { AnnotationSide } from "./annotations.js";
import { characterCount, splitLines } from "./hunks.js";
import type { FileContents, FileDiffMetadata, Hunk } from "./types.js";

/** Both versions of a file, in full. A rename without changes has no old one. */
export interface FileDiffLoadedFiles {
  oldFile: FileContents | null;
  newFile: FileContents;
}

/** Fetches both versions of a file that a patch shows in part. */
export type FileDiffContentsLoader = (fileDiff: FileDiffMetadata) => Promise<FileDiffLoadedFiles>;

/** One version of a file, with the lines that the data holds of it. */
export function versionOf(file: FileDiffMetadata, side: AnnotationSide): FileContents {
  const { name, prevName = name, lang, deletionLines, additionLines } = file;
  return {
    name: side === "deletions" ? prevName : name,
    contents: (side === "deletions" ? deletionLines : additionLines).join(""),
    ...(lang == null ? {} : { lang }),
  };
}

/**
 * Whether a file has lines that its patch leaves out. The patch of a new or a
 * deleted file shows all of it, and a file without hunks has no rows.
 */
export function lacksLines(file: FileDiffMetadata): boolean {
  return file.isPartial && file.hunks.length > 0 && file.type !== "new" && file.type !== "deleted";
}

/** Files with all of their lines, when there is a way to get them. */
export async function loadFiles(
  files: readonly FileDiffMetadata[],
  load: FileDiffContentsLoader | null,
): Promise<readonly FileDiffMetadata[]> {
  return load == null ? files : Promise.all(files.map((file) => loadFile(file, load)));
}

/** Puts both versions in full into a file that lacks lines, and keeps its hunks. */
async function loadFile(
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
    hunks: file.hunks.map((hunk) => moveHunk(hunk, hunk.deletionStart - 1, hunk.additionStart - 1)),
    deletionLines,
    additionLines,
    deletionCharacterCount: characterCount(deletionLines),
    additionCharacterCount: characterCount(additionLines),
  };
  checkLines(file, loaded);
  return loaded;
}

/**
 * Leaves only the lines that the hunks show, as in a file from a patch. A new or
 * a deleted file shows all of its lines and stays as it is.
 */
export function keepHunkLines(file: FileDiffMetadata): FileDiffMetadata {
  if (file.isPartial || file.type === "new" || file.type === "deleted") return file;
  const deletionLines = file.hunks.flatMap(({ deletionLineIndex: start, deletionCount }) =>
    file.deletionLines.slice(start, start + deletionCount),
  );
  const additionLines = file.hunks.flatMap(({ additionLineIndex: start, additionCount }) =>
    file.additionLines.slice(start, start + additionCount),
  );
  let deletions = 0;
  let additions = 0;
  const hunks = file.hunks.map((hunk) => {
    const moved = moveHunk(hunk, deletions, additions);
    deletions += hunk.deletionCount;
    additions += hunk.additionCount;
    return moved;
  });
  return {
    ...file,
    isPartial: true,
    hunks,
    deletionLines,
    additionLines,
    deletionCharacterCount: characterCount(deletionLines),
    additionCharacterCount: characterCount(additionLines),
  };
}

/** Points a hunk's indexes at the lines from these two on. */
function moveHunk(hunk: Hunk, deletionLineIndex: number, additionLineIndex: number): Hunk {
  const deletionShift = deletionLineIndex - hunk.deletionLineIndex;
  const additionShift = additionLineIndex - hunk.additionLineIndex;
  return {
    ...hunk,
    deletionLineIndex,
    additionLineIndex,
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
