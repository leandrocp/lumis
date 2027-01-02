import type { Budget } from "@lumis-sh/lumis";
import { diffMarks } from "./annotations.js";
import type { AnnotationSide, DiffCodeAnnotation, SideMarks } from "./annotations.js";
import { findChangedWords } from "./changed-words.js";
import type { ChangedWords } from "./changed-words.js";
import type { DefinitionData } from "./definition-lines.js";
import { hasControls } from "./controls.js";
import { highlightHunks, highlightLines, languageOf, loadParsers } from "./highlight.js";
import type { HighlightedLines } from "./highlight.js";
import { renderFrame, renderHeader, renderRoot } from "./html.js";
import type { Colors, FileNotes, RenderOptions } from "./html.js";
import { unchangedGaps } from "./hunks.js";
import { keepHunkLines, lacksLines, loadFiles, versionOf } from "./load-files.js";
import type { FileDiffContentsLoader } from "./load-files.js";
import { placeItems, UnresolvedPathError, versionsToRead } from "./paths.js";
import type { DiffPathAnnotation, DiffPathFold, UnresolvedPath } from "./paths.js";
import { gapBlock, hunkBlocks } from "./rows.js";
import type { HighlightedFile } from "./rows.js";
import { shownSpans } from "./symbols.js";
import type { HunkSymbols } from "./symbols.js";
import type { FileContents, FileDiffMetadata } from "./types.js";
import { foldItems, gapItems, renderItems, viewItems } from "./view.js";
import type { DiffFold, PlacedFold } from "./view.js";

const WHOLE_FILE_MAX_LINES = 10_000;

const NO_WORDS: ChangedWords = { deletions: [], additions: [], isTimedOut: false };

/** Options for {@link renderDiff}. */
export interface RenderDiffOptions extends RenderOptions {
  /**
   * One column with removed lines above added ones, or the old file beside the
   * new one. Defaults to `"unified"`.
   */
  diffStyle?: "unified" | "split";
  /**
   * What to mark inside a removed line and the added line that replaces it.
   * Defaults to `"word"`, the words that changed.
   */
  lineDiffType?: "word" | "none";
  /**
   * Fetches both versions of a file that `parsePatch` returned, so its colors
   * come from the whole file. Called for a changed file, and not for a new or
   * deleted one, which its patch shows in full. Throws when the versions do not
   * match the patch.
   */
  loadDiffFiles?: FileDiffContentsLoader;
  /**
   * The most lines that the longer version of a changed file can have to be
   * highlighted in full. Each hunk of a longer file is highlighted on its own,
   * as without `loadDiffFiles`. Does not apply to a file that is shown in full: a
   * new or a deleted one, and every file with `expandUnchanged`. Defaults to
   * 10,000, and `Infinity` sets no limit.
   */
  wholeFileMaxLines?: number;
  /**
   * Do not look for the definitions that the hunks are in, which takes a second
   * parse of each file. The header of a hunk then shows the text that git has there,
   * and each annotation or fold with a path is unresolved.
   */
  disableSymbols?: boolean;
  /**
   * Characters or definitions to put in a `<span>`. Characters on a line that the
   * diff does not show are left out.
   */
  annotations?: readonly (DiffCodeAnnotation | DiffPathAnnotation)[];
  /** Lines or definitions to show as one closed row each, which opens without a script. */
  folds?: readonly (DiffFold | DiffPathFold)[];
  /**
   * Gets the annotations and folds whose `path` names nothing to draw, each with the
   * reason, in one call before the diff is drawn without them. Not called when there
   * are none. Without this option, `renderDiff` throws an `UnresolvedPathError` for them.
   */
  onUnresolvedPaths?: (unresolved: readonly UnresolvedPath[]) => void;
  /**
   * Add the unchanged lines between hunks, each run of them as one closed row.
   * The HTML then holds the whole file. A file from a patch has them only with
   * `loadDiffFiles`, and is drawn as without this option otherwise.
   */
  expandUnchanged?: boolean;
}

/**
 * Renders a diff as HTML.
 *
 * The HTML is complete without a script and carries its colors as classes. Put
 * the CSS from `buildDiffCss` on the page once to style every diff on it.
 *
 * The lines of a diff get the colors that they have in the whole file. A changed file
 * from `parsePatch` holds only the lines its patch shows, so pass `loadDiffFiles` to
 * fetch the rest. Without it, or above `wholeFileMaxLines`, each hunk is
 * highlighted on its own, which gives some lines other colors, and the file's
 * element gets `data-lumis-diffs-colors="patch"`.
 *
 * The header of a hunk names the definitions around its first change inside of one,
 * such as `Store › load`, and its element has the same text in `data-lumis-diffs-symbol`.
 * A file without any says why in `data-lumis-diffs-no-symbols`, with one of
 * `NoSymbolsReason`.
 *
 * Throws for a language whose parser package is not installed.
 *
 * ```ts
 * const file = diffFiles(
 *   { name: "math.ts", contents: "const a = 1\n" },
 *   { name: "math.ts", contents: "const a = 2\n" },
 * )
 * const html = await renderDiff(file)
 * ```
 */
export async function renderDiff(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions = {},
): Promise<string> {
  const given = "hunks" in input ? [input] : input;
  const loaded = await loadFiles(given, options.loadDiffFiles ?? null);
  const jobs = await planFiles(loaded, options);
  let html = "";
  for (const job of jobs) html += renderFileDiff(job, await highlightFile(job, options), options);
  return renderRoot(html, options, options.diffStyle !== "split");
}

/** Loads the parsers of a diff, and finds what its rows show besides the code. */
async function planFiles(
  loaded: readonly FileDiffMetadata[],
  options: RenderDiffOptions,
): Promise<FileJob[]> {
  const { annotations = [], folds = [], expandUnchanged = false } = options;
  const isSplit = options.diffStyle === "split";
  const files = loaded.map((file): ShownFile => {
    const shown = fileToHighlight(file, options);
    return {
      file: shown,
      hasOldContext: isSplit && annotations.some(({ name }) => name == null || name === file.name),
      hasGaps: expandUnchanged && unchangedGaps(shown).some((gap) => gap.lines > 0),
    };
  });
  // Above `wholeFileMaxLines`, the files to show lack the lines that symbols need.
  const wanted = {
    annotations,
    folds,
    isSplit,
    expandUnchanged,
    disableSymbols: options.disableSymbols === true,
  };
  await loadParsers([
    ...files.flatMap((file) => Object.values(shownVersions(file)).filter((code) => code != null)),
    ...(await versionsToRead(loaded, wanted)),
  ]);

  const { places, unresolved } = await placeItems(loaded, wanted);
  if (unresolved.length > 0) {
    if (options.onUnresolvedPaths == null) throw new UnresolvedPathError(unresolved);
    options.onUnresolvedPaths(unresolved);
  }
  return files.map((file, index) => {
    const { annotations: marked, folds: closed, symbols, definitions } = places(index);
    return Object.assign(file, {
      marks: diffMarks(file.file, marked, !isSplit),
      folds: closed,
      symbols,
      definitions,
      hasControls: textsOf(loaded[index] ?? file.file).some((text) => hasControls(text)),
    });
  });
}

/** A file with the lines that its colors come from. */
function fileToHighlight(
  file: FileDiffMetadata,
  { wholeFileMaxLines = WHOLE_FILE_MAX_LINES, expandUnchanged = false }: RenderDiffOptions,
): FileDiffMetadata {
  return expandUnchanged || lineTotal(file) <= wholeFileMaxLines ? file : keepHunkLines(file);
}

/** Every text of a file that a diff can show. */
function textsOf({
  name,
  prevName,
  hunks,
  deletionLines,
  additionLines,
}: FileDiffMetadata): string[] {
  const headings = hunks.map((hunk) => hunk.hunkContext ?? "");
  return [name, prevName ?? "", ...headings, ...deletionLines, ...additionLines];
}

/** A file to render, and which of its lines have rows. */
interface ShownFile {
  file: FileDiffMetadata;
  /**
   * Whether an unchanged line comes from both versions. Otherwise both sides of
   * a split view show the new one.
   */
  hasOldContext: boolean;
  /** Whether the unchanged lines between hunks have rows. */
  hasGaps: boolean;
}

/** A file to render, and what to draw on it. */
interface FileJob extends ShownFile {
  marks: SideMarks;
  folds: readonly PlacedFold[];
  symbols: HunkSymbols;
  definitions: DefinitionData;
  /** Whether the file has characters that change the order of text, shown or not. */
  hasControls: boolean;
}

/**
 * The versions of a file that rows come from. An old one that lost no line and
 * has no rows of its own is not highlighted.
 */
function shownVersions({ file, hasOldContext, hasGaps }: ShownFile): {
  old: FileContents | null;
  new: FileContents | null;
} {
  const isShown = (count: "deletionLines" | "deletionCount" | "additionCount"): boolean =>
    file.hunks.some((hunk) => hunk[count] > 0);
  return {
    old: isShown(hasOldContext ? "deletionCount" : "deletionLines")
      ? versionOf(file, "deletions")
      : null,
    new: isShown("additionCount") || hasGaps ? versionOf(file, "additions") : null,
  };
}

/**
 * Highlights what the rows of a file show. When any part of that reaches the
 * time limit, the whole file loses its colors, so they never cover one side only.
 */
async function highlightFile(
  job: FileJob,
  { lineDiffType = "word", budget = {} }: RenderDiffOptions,
): Promise<HighlightedFile & { colors: Colors }> {
  const { file } = job;
  const words = lineDiffType === "word" ? await findChangedWords(file, budget) : NO_WORDS;
  // The first mark is the outermost one.
  const marks = {
    deletions: [...job.marks.deletions, ...words.deletions],
    additions: [...job.marks.additions, ...words.additions],
  };
  const highlighted = await highlightVersions({ ...job, marks }, budget);
  if (words.isTimedOut || highlighted.isTimedOut) {
    const plain = { ...job, marks, file: { ...file, lang: "plaintext" } };
    return { ...(await highlightVersions(plain, budget)), colors: "none" };
  }
  return { ...highlighted, colors: lacksLines(file) ? "patch" : "file" };
}

/**
 * Colors the lines of each version that have rows, from all of its code, or hunk by hunk
 * when a patch is all there is.
 */
async function highlightVersions(
  job: FileJob,
  budget: Budget,
): Promise<HighlightedFile & { isTimedOut: boolean }> {
  const { file, marks, hasOldContext, hasGaps } = job;
  const versions = shownVersions(job);
  const shown = { isSplit: hasOldContext, expandUnchanged: hasGaps };
  const highlightVersion = async (
    version: FileContents | null,
    side: AnnotationSide,
  ): Promise<HighlightedLines> => {
    if (version == null) return { lines: [], isTimedOut: false };
    if (!lacksLines(file)) {
      return highlightLines(version, budget, marks[side], shownSpans(file, side, shown));
    }
    const count = side === "deletions" ? "deletionCount" : "additionCount";
    return highlightHunks(
      version,
      file.hunks.map((hunk) => hunk[count]),
      budget,
      marks[side],
    );
  };
  const old = await highlightVersion(versions.old, "deletions");
  const now = await highlightVersion(versions.new, "additions");
  return {
    deletionLines: old.lines,
    additionLines: now.lines,
    hasOldContext,
    isTimedOut: old.isTimedOut || now.isTimedOut,
  };
}

function renderFileDiff(
  job: FileJob,
  lines: HighlightedFile & { colors: Colors },
  options: RenderDiffOptions,
): string {
  const { file, folds, symbols } = job;
  const notes = { colors: lines.colors, hasControls: job.hasControls, noSymbols: symbols.reason };
  const header = options.disableFileHeader === true ? "" : renderDiffHeader(file, notes);
  const isSplit = options.diffStyle === "split";
  const gaps = options.expandUnchanged === true ? unchangedGaps(file) : [];
  const gapRows = gaps.map((gap) => gapItems(gapBlock(gap, lines), isSplit));
  const items = foldItems(
    [
      ...file.hunks.flatMap((hunk, index) => [
        ...(gapRows[index] ?? []),
        ...hunkBlocks(hunk, symbols.hunks[index]?.symbol.path ?? null, lines).flatMap((block) =>
          viewItems(block, isSplit),
        ),
      ]),
      ...(gapRows[file.hunks.length] ?? []),
    ],
    folds,
  );
  const view = { isSplit, isWrapped: options.overflow === "wrap" };
  return renderFrame({
    name: file.name,
    language: languageOf(
      versionOf(file, file.additionLines.length > 0 ? "additions" : "deletions"),
    ),
    header,
    rowCount: items.length,
    lastNumber: gaps.length === 0 ? lastNumber(file) : lineTotal(file),
    ...notes,
    definitions: job.definitions,
    body: items.length === 0 ? "" : renderItems(items, view),
  });
}

/** Lines of the longer version, which is also the largest line number of a whole file. */
function lineTotal({ deletionLines, additionLines }: FileDiffMetadata): number {
  return Math.max(deletionLines.length, additionLines.length);
}

/** The largest line number in a file's rows. */
function lastNumber(file: FileDiffMetadata): number {
  const ends = file.hunks.flatMap((hunk) => [
    hunk.deletionStart + hunk.deletionCount - 1,
    hunk.additionStart + hunk.additionCount - 1,
  ]);
  return Math.max(...ends, 1);
}

function renderDiffHeader(file: FileDiffMetadata, notes: FileNotes): string {
  let added = 0;
  let removed = 0;
  for (const hunk of file.hunks) {
    added += hunk.additionLines;
    removed += hunk.deletionLines;
  }
  return renderHeader(
    file.name,
    notes,
    `<span class="ldf-count-added">+${added}</span><span class="ldf-count-removed">-${removed}</span>`,
    file.prevName,
  );
}
