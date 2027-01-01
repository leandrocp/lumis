import { escape } from "@lumis-sh/lumis/formatters/html";
import { findChangedWords } from "./changed-words.js";
import { highlightLines, loadParsers } from "./highlight.js";
import { hunkBlocks, renderRow } from "./rows.js";
import type { Block, HighlightedFile, NumberColumn, Row } from "./rows.js";
import type { FileContents, FileDiffMetadata } from "./types.js";

const EMPTY_ROW: Row = { kind: "empty", html: "" };

/** Options for {@link renderDiff}. */
export interface RenderDiffOptions {
  /**
   * One column with removed lines above added ones, or the old file beside the
   * new one. Defaults to `"unified"`.
   */
  diffStyle?: "unified" | "split";
  /** Leave out the bar with the file name and the line counts. */
  disableFileHeader?: boolean;
  /** Leave out both columns of line numbers. */
  disableLineNumbers?: boolean;
  /**
   * What to mark inside a removed line and the added line that replaces it.
   * Defaults to `"word"`, the words that changed.
   */
  lineDiffType?: "word" | "none";
  /** What a line wider than the page does. Defaults to `"scroll"`. */
  overflow?: "scroll" | "wrap";
}

/**
 * Renders a diff as HTML.
 *
 * The HTML is complete without a script and carries its colors as classes. Put
 * the CSS from `buildDiffCss` on the page once to style every diff on it.
 *
 * Each version of a file is highlighted in full, so the input has to come from
 * `diffFiles`. Throws for a file that `parsePatch` returned, which holds only the
 * lines its patch shows, and for a language whose parser package is not
 * installed.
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
  const files = "hunks" in input ? [input] : input;
  const partial = files.find((file) => file.isPartial);
  if (partial != null) {
    throw new Error(
      `${partial.name} holds only the lines of a patch, and its colors need the whole file. Pass both versions to diffFiles instead`,
    );
  }
  await loadParsers(files.flatMap((file) => Object.values(shownVersions(file))));

  let html = "";
  for (const file of files) html += renderFile(file, await highlightFile(file, options), options);
  const wrap = options.overflow === "wrap" ? " lumis-diffs-wrap" : "";
  return `<div class="lumis-diffs${wrap}">${html}</div>`;
}

/**
 * The versions of a file that rows come from. Context lines come from the new
 * one, so an old one that lost no line is not highlighted.
 */
function shownVersions(file: FileDiffMetadata): { old?: FileContents; new?: FileContents } {
  const lang = file.lang == null ? {} : { lang: file.lang };
  const old = {
    name: file.prevName ?? file.name,
    contents: file.deletionLines.join(""),
    ...lang,
  };
  return {
    ...(file.hunks.some((hunk) => hunk.deletionLines > 0) ? { old } : {}),
    ...(file.hunks.some((hunk) => hunk.additionCount > 0)
      ? { new: { name: file.name, contents: file.additionLines.join(""), ...lang } }
      : {}),
  };
}

async function highlightFile(
  file: FileDiffMetadata,
  { lineDiffType = "word" }: RenderDiffOptions,
): Promise<HighlightedFile> {
  const versions = shownVersions(file);
  const words =
    lineDiffType === "word" ? await findChangedWords(file) : { deletions: [], additions: [] };
  return {
    deletionLines: versions.old == null ? [] : await highlightLines(versions.old, words.deletions),
    additionLines: versions.new == null ? [] : await highlightLines(versions.new, words.additions),
  };
}

function renderFile(
  file: FileDiffMetadata,
  lines: HighlightedFile,
  options: RenderDiffOptions,
): string {
  const header = options.disableFileHeader === true ? "" : renderHeader(file);
  const blocks = file.hunks.flatMap((hunk) => hunkBlocks(hunk, lines));
  const body = blocks.length === 0 ? "" : renderBlocks(blocks, options);
  return `<div class="lumis-diffs-file lumis-diffs-digits-${numberWidth(file)}">${header}${body}</div>`;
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

function scrollable(rows: readonly string[]): string {
  return `<div class="lumis-diffs-scroll"><div class="lumis-diffs-lines">${rows.join("")}</div></div>`;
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

/** Digits of the largest line number in a file's rows. */
function numberWidth(file: FileDiffMetadata): number {
  const ends = file.hunks.flatMap((hunk) => [
    hunk.deletionStart + hunk.deletionCount - 1,
    hunk.additionStart + hunk.additionCount - 1,
  ]);
  return String(Math.max(...ends, 1)).length;
}

function renderHeader(file: FileDiffMetadata): string {
  const name = file.prevName == null ? file.name : `${file.prevName} → ${file.name}`;
  let added = 0;
  let removed = 0;
  for (const hunk of file.hunks) {
    added += hunk.additionLines;
    removed += hunk.deletionLines;
  }
  const counts = [
    `<span class="lumis-diffs-count-added">+${added}</span>`,
    `<span class="lumis-diffs-count-removed">-${removed}</span>`,
  ];
  return `<div class="lumis-diffs-header"><span class="lumis-diffs-name">${escape(name)}</span>${counts.join("")}</div>`;
}
