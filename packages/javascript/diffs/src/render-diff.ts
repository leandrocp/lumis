import { escape } from "@lumis-sh/lumis/formatters/html";
import { findChangedWords } from "./changed-words.js";
import { highlightLines, loadParsers } from "./highlight.js";
import type {
  ChangeContent,
  ContextContent,
  FileContents,
  FileDiffMetadata,
  Hunk,
} from "./types.js";

/** Options for {@link renderDiff}. */
export interface RenderDiffOptions {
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

/** The highlighted lines of both versions of a file. */
interface HighlightedFile {
  deletionLines: readonly string[];
  additionLines: readonly string[];
}

interface Row {
  kind: "context" | "added" | "removed" | "hunk" | "note";
  deletionNumber?: number;
  additionNumber?: number;
  /** Trusted HTML. */
  html: string;
}

const SIGNS: Readonly<Record<Row["kind"], string>> = {
  context: " ",
  added: "+",
  removed: "-",
  hunk: " ",
  note: " ",
};

const NO_FINAL_NEWLINE: Row = { kind: "note", html: "No newline at end of file" };

/**
 * Renders a diff as HTML, in one column with removed lines above added ones.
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
  const rows = file.hunks
    .flatMap((hunk) => hunkRows(hunk, lines))
    .map((row) => renderRow(row, options.disableLineNumbers !== true))
    .join("");
  const body =
    rows === ""
      ? ""
      : `<div class="lumis-diffs-scroll"><div class="lumis-diffs-lines">${rows}</div></div>`;
  return `<div class="lumis-diffs-file lumis-diffs-digits-${numberWidth(file)}">${header}${body}</div>`;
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

function hunkRows(hunk: Hunk, lines: HighlightedFile): Row[] {
  const context = hunk.hunkContext == null ? "" : ` ${escape(hunk.hunkContext)}`;
  const last = hunk.hunkContent.at(-1);
  return [
    { kind: "hunk", html: `${hunkRanges(hunk)}${context}` },
    ...hunk.hunkContent.flatMap((content) =>
      content.type === "context"
        ? contextRows(content, hunk, lines, content === last)
        : changeRows(content, hunk, lines, content === last),
    ),
  ];
}

/** The `@@ … @@` git writes for a hunk. It leaves out a count of 1. */
function hunkRanges(hunk: Hunk): string {
  const deletions = headerRange(hunk.deletionStart, hunk.deletionCount);
  return `@@ -${deletions} +${headerRange(hunk.additionStart, hunk.additionCount)} @@`;
}

function headerRange(start: number, count: number): string {
  return count === 1 ? String(start) : `${start},${count}`;
}

/** What to add to an index into a file's lines to get the number of that line. */
function numberOffsets(hunk: Hunk): { deletions: number; additions: number } {
  return {
    deletions: hunk.deletionStart - hunk.deletionLineIndex,
    additions: hunk.additionStart - hunk.additionLineIndex,
  };
}

function contextRows(
  content: ContextContent,
  hunk: Hunk,
  { additionLines }: HighlightedFile,
  isLast: boolean,
): Row[] {
  const { deletionLineIndex, additionLineIndex } = content;
  const offsets = numberOffsets(hunk);
  const rows: Row[] = additionLines
    .slice(additionLineIndex, additionLineIndex + content.lines)
    .map((html, index) => ({
      kind: "context",
      deletionNumber: deletionLineIndex + index + offsets.deletions,
      additionNumber: additionLineIndex + index + offsets.additions,
      html,
    }));
  return isLast && hunk.noEOFCRAdditions ? [...rows, NO_FINAL_NEWLINE] : rows;
}

function changeRows(
  content: ChangeContent,
  hunk: Hunk,
  lines: HighlightedFile,
  isLast: boolean,
): Row[] {
  const { deletionLineIndex, additionLineIndex, deletions, additions } = content;
  const offsets = numberOffsets(hunk);
  const removed: Row[] = lines.deletionLines
    .slice(deletionLineIndex, deletionLineIndex + deletions)
    .map((html, index) => ({
      kind: "removed",
      deletionNumber: deletionLineIndex + index + offsets.deletions,
      html,
    }));
  const added: Row[] = lines.additionLines
    .slice(additionLineIndex, additionLineIndex + additions)
    .map((html, index) => ({
      kind: "added",
      additionNumber: additionLineIndex + index + offsets.additions,
      html,
    }));
  if (isLast && hunk.noEOFCRDeletions) removed.push(NO_FINAL_NEWLINE);
  if (isLast && hunk.noEOFCRAdditions) added.push(NO_FINAL_NEWLINE);
  return [...removed, ...added];
}

/** The newline keeps a blank line when the reader copies rows. */
function renderRow(row: Row, hasNumbers: boolean): string {
  const numbers = hasNumbers
    ? [row.deletionNumber, row.additionNumber]
        .map((number) => `<span class="lumis-diffs-number">${number ?? ""}</span>`)
        .join("")
    : "";
  return `<div class="lumis-diffs-row lumis-diffs-${row.kind}">${numbers}<span class="lumis-diffs-sign">${SIGNS[row.kind]}</span><span class="lumis-diffs-code">${row.html}\n</span></div>`;
}
