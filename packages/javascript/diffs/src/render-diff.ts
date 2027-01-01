import type { Budget } from "@lumis-sh/lumis";
import { findChangedWords } from "./changed-words.js";
import type { ChangedWords } from "./changed-words.js";
import { highlightHunks, highlightLines, loadParsers } from "./highlight.js";
import type { HighlightedLines } from "./highlight.js";
import { renderFrame, renderHeader, renderRoot, renderRow, scrollable } from "./html.js";
import type { Colors, NumberColumn, RenderOptions, Row } from "./html.js";
import { lacksLines, loadFile } from "./load-files.js";
import type { FileDiffContentsLoader } from "./load-files.js";
import { hunkBlocks } from "./rows.js";
import type { Block, HighlightedFile } from "./rows.js";
import type { FileContents, FileDiffMetadata } from "./types.js";

const NO_WORDS: ChangedWords = { deletions: [], additions: [], isTimedOut: false };

const EMPTY_ROW: Row = { kind: "empty", html: "" };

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
}

/**
 * Renders a diff as HTML.
 *
 * The HTML is complete without a script and carries its colors as classes. Put
 * the CSS from `buildDiffCss` on the page once to style every diff on it.
 *
 * Each version of a file is highlighted in full. A changed file from
 * `parsePatch` holds only the lines its patch shows, so pass `loadDiffFiles` to
 * fetch the rest. Without it each hunk is highlighted on its own, which gives
 * some lines other colors, and the file's element gets
 * `data-lumis-diffs-colors="patch"`.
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
  const { loadDiffFiles } = options;
  const given = "hunks" in input ? [input] : input;
  const files =
    loadDiffFiles == null
      ? given
      : await Promise.all(given.map((file) => loadFile(file, loadDiffFiles)));
  await loadParsers(
    files
      .flatMap((file) => Object.values(shownVersions(file)))
      .filter((version) => version != null),
  );

  let html = "";
  for (const file of files)
    html += renderFileDiff(file, await highlightFile(file, options), options);
  return renderRoot(html, options);
}

/**
 * The versions of a file that rows come from. Context lines come from the new
 * one, so an old one that lost no line is not highlighted.
 */
function shownVersions(file: FileDiffMetadata): {
  old: FileContents | null;
  new: FileContents | null;
} {
  const lang = file.lang == null ? {} : { lang: file.lang };
  const isShown = (count: "deletionLines" | "additionCount"): boolean =>
    file.hunks.some((hunk) => hunk[count] > 0);
  return {
    old: isShown("deletionLines")
      ? { name: file.prevName ?? file.name, contents: file.deletionLines.join(""), ...lang }
      : null,
    new: isShown("additionCount")
      ? { name: file.name, contents: file.additionLines.join(""), ...lang }
      : null,
  };
}

/**
 * Highlights what the rows of a file show. When any part of that reaches the
 * time limit, the whole file loses its colors, so they never cover one side only.
 */
async function highlightFile(
  file: FileDiffMetadata,
  { lineDiffType = "word", budget = {} }: RenderDiffOptions,
): Promise<HighlightedFile & { colors: Colors }> {
  const words = lineDiffType === "word" ? await findChangedWords(file, budget) : NO_WORDS;
  const highlighted = await highlightVersions(file, budget, words);
  if (words.isTimedOut || highlighted.isTimedOut) {
    const plain = await highlightVersions({ ...file, lang: "plaintext" }, budget, words);
    return { ...plain, colors: "none" };
  }
  return { ...highlighted, colors: lacksLines(file) ? "patch" : "file" };
}

async function highlightVersions(
  file: FileDiffMetadata,
  budget: Budget,
  words: ChangedWords,
): Promise<HighlightedFile & { isTimedOut: boolean }> {
  const versions = shownVersions(file);
  const deletionCounts = file.hunks.map((hunk) => hunk.deletionCount);
  const additionCounts = file.hunks.map((hunk) => hunk.additionCount);
  const deletions = await highlightVersion(
    file,
    versions.old,
    deletionCounts,
    budget,
    words.deletions,
  );
  const additions = await highlightVersion(
    file,
    versions.new,
    additionCounts,
    budget,
    words.additions,
  );
  return {
    deletionLines: deletions.lines,
    additionLines: additions.lines,
    isTimedOut: deletions.isTimedOut || additions.isTimedOut,
  };
}

/** Colors one version from all of its code, or hunk by hunk when a patch is all there is. */
async function highlightVersion(
  file: FileDiffMetadata,
  version: FileContents | null,
  counts: readonly number[],
  budget: Budget,
  words: ChangedWords["deletions"],
): Promise<HighlightedLines> {
  if (version == null) return { lines: [], isTimedOut: false };
  return lacksLines(file)
    ? highlightHunks(version, counts, budget, words)
    : highlightLines(version, budget, words);
}

function renderFileDiff(
  file: FileDiffMetadata,
  lines: HighlightedFile & { colors: Colors },
  options: RenderDiffOptions,
): string {
  const header = options.disableFileHeader === true ? "" : renderDiffHeader(file, lines.colors);
  const blocks = file.hunks.flatMap((hunk) => hunkBlocks(hunk, lines));
  return renderFrame({
    header,
    rowCount: blocks.reduce((count, block) => count + blockHeight(block, options), 0),
    lastNumber: lastNumber(file),
    colors: lines.colors,
    body: blocks.length === 0 ? "" : renderBlocks(blocks, options),
  });
}

/** Rows a block takes from top to bottom. */
function blockHeight(block: Block, { diffStyle }: RenderDiffOptions): number {
  if (block.type === "shared") return block.rows.length;
  const { removed, added } = block;
  return diffStyle === "split"
    ? Math.max(removed.length, added.length)
    : removed.length + added.length;
}

function renderBlocks(blocks: readonly Block[], options: RenderDiffOptions): string {
  const numbers = (...columns: NumberColumn[]): NumberColumn[] =>
    options.disableLineNumbers === true ? [] : columns;

  if (options.diffStyle !== "split") {
    const columns = numbers("deletionNumber", "additionNumber");
    const rows = blocks.flatMap((block) =>
      block.type === "shared" ? block.rows : [...block.removed, ...block.added],
    );
    return scrollable(rows.map((row) => renderRow(row, columns)));
  }

  const pairs = blocks.flatMap((block) => splitRows(block));
  const left = pairs.map(([row]) => renderRow(row, numbers("deletionNumber")));
  const right = pairs.map(([, row]) => renderRow(row, numbers("additionNumber")));
  if (options.overflow === "wrap") {
    return scrollable(
      left.map((row, index) => `<div class="lumis-diffs-split">${row}${right[index] ?? ""}</div>`),
    );
  }
  return `<div class="lumis-diffs-split">${scrollable(left)}${scrollable(right)}</div>`;
}

/** The rows of a block side by side, with an empty one where a side is shorter. */
function splitRows(block: Block): [Row, Row][] {
  if (block.type === "shared") {
    return block.rows.map((row) => [row, row.kind === "hunk" ? { kind: "hunk", html: "" } : row]);
  }
  const { removed, added } = block;
  return Array.from({ length: Math.max(removed.length, added.length) }, (_, index) => [
    removed[index] ?? EMPTY_ROW,
    added[index] ?? EMPTY_ROW,
  ]);
}

/** The largest line number in a file's rows. */
function lastNumber(file: FileDiffMetadata): number {
  const ends = file.hunks.flatMap((hunk) => [
    hunk.deletionStart + hunk.deletionCount - 1,
    hunk.additionStart + hunk.additionCount - 1,
  ]);
  return Math.max(...ends, 1);
}

function renderDiffHeader(file: FileDiffMetadata, colors: Colors): string {
  const name = file.prevName == null ? file.name : `${file.prevName} → ${file.name}`;
  let added = 0;
  let removed = 0;
  for (const hunk of file.hunks) {
    added += hunk.additionLines;
    removed += hunk.deletionLines;
  }
  return renderHeader(
    name,
    colors,
    `<span class="lumis-diffs-count-added">+${added}</span><span class="lumis-diffs-count-removed">-${removed}</span>`,
  );
}
