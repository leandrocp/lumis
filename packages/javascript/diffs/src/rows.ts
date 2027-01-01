import { escape } from "@lumis-sh/lumis/formatters/html";
import type { ChangeContent, ContextContent, Hunk } from "./types.js";

/** The highlighted lines of both versions of a file. */
export interface HighlightedFile {
  deletionLines: readonly string[];
  additionLines: readonly string[];
}

export interface Row {
  kind: "context" | "added" | "removed" | "hunk" | "note" | "empty";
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
  empty: " ",
};

/** Rows that both versions share, or the two sides of a change. */
export type Block =
  | { type: "shared"; rows: Row[] }
  | { type: "change"; removed: Row[]; added: Row[] };

/** The line numbers a view has a column for. */
export type NumberColumn = "deletionNumber" | "additionNumber";

const NO_FINAL_NEWLINE: Row = { kind: "note", html: "No newline at end of file" };

export function hunkBlocks(hunk: Hunk, lines: HighlightedFile): Block[] {
  const context = hunk.hunkContext == null ? "" : ` ${escape(hunk.hunkContext)}`;
  const last = hunk.hunkContent.at(-1);
  return [
    { type: "shared", rows: [{ kind: "hunk", html: `${hunkRanges(hunk)}${context}` }] },
    ...hunk.hunkContent.map((content) =>
      content.type === "context"
        ? contextBlock(content, hunk, lines, content === last)
        : changeBlock(content, hunk, lines, content === last),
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

function contextBlock(
  content: ContextContent,
  hunk: Hunk,
  { additionLines }: HighlightedFile,
  isLast: boolean,
): Block {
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
  if (isLast && hunk.noEOFCRAdditions) rows.push(NO_FINAL_NEWLINE);
  return { type: "shared", rows };
}

function changeBlock(
  content: ChangeContent,
  hunk: Hunk,
  lines: HighlightedFile,
  isLast: boolean,
): Block {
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
  return { type: "change", removed, added };
}

/** The newline keeps a blank line when the reader copies rows. */
export function renderRow(row: Row, columns: readonly NumberColumn[]): string {
  const numbers = columns
    .map((column) => `<span class="lumis-diffs-number">${row[column] ?? ""}</span>`)
    .join("");
  return `<div class="lumis-diffs-row lumis-diffs-${row.kind}">${numbers}<span class="lumis-diffs-sign">${SIGNS[row.kind]}</span><span class="lumis-diffs-code">${row.html}\n</span></div>`;
}
