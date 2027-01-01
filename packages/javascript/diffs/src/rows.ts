import { escape } from "@lumis-sh/lumis/formatters/html";
import { textHtml } from "./controls.js";
import type { Row } from "./html.js";
import { INSIDE, pathText } from "./symbols.js";
import type { ChangeContent, ContextContent, Hunk } from "./types.js";

/** The highlighted lines of both versions of a file. */
export interface HighlightedFile {
  deletionLines: readonly string[];
  additionLines: readonly string[];
  /** Whether unchanged lines have HTML of their own on the old side. */
  hasOldContext: boolean;
}

/** Rows that both versions share, or the two sides of a change. */
export type Block =
  | { type: "shared"; rows: Row[] }
  | { type: "change"; removed: Row[]; added: Row[] };

const NO_FINAL_NEWLINE: Row = { kind: "note", html: "No newline at end of file" };

/**
 * The header and the lines of a hunk. `path` holds the names of the definitions
 * around what it changes. The header shows them, or else the text that git has there.
 */
export function hunkBlocks(
  hunk: Hunk,
  path: readonly string[] | null,
  lines: HighlightedFile,
): Block[] {
  const last = hunk.hunkContent.at(-1);
  return [
    { type: "shared", rows: [headerRow(hunk, path)] },
    ...hunk.hunkContent.map((content) =>
      content.type === "context"
        ? contextBlock(
            content,
            numberOffsets(hunk),
            lines,
            content === last && hunk.noEOFCRAdditions,
          )
        : changeBlock(content, hunk, lines, content === last),
    ),
  ];
}

function headerRow(hunk: Hunk, path: readonly string[] | null): Row {
  const ranges = hunkRanges(hunk);
  if (path == null) {
    const context = hunk.hunkContext == null ? "" : ` ${textHtml(hunk.hunkContext)}`;
    return { kind: "hunk", html: `${ranges}${context}` };
  }
  const names = path.map((name) => `<span class="ldf-path">${textHtml(name)}</span>`);
  return {
    kind: "hunk",
    html: `${ranges} ${names.join(INSIDE)}`,
    attributes: ` data-lumis-diffs-symbol="${escape(pathText(path))}"`,
  };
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

/** Unchanged lines of a file that holds all of its lines. */
export function gapBlock(gap: ContextContent, lines: HighlightedFile): Block {
  return contextBlock(gap, { deletions: 1, additions: 1 }, lines, false);
}

function contextBlock(
  content: ContextContent,
  offsets: { deletions: number; additions: number },
  { deletionLines, additionLines, hasOldContext }: HighlightedFile,
  endsWithoutNewline: boolean,
): Block {
  const { deletionLineIndex, additionLineIndex } = content;
  const rows: Row[] = additionLines
    .slice(additionLineIndex, additionLineIndex + content.lines)
    .map((html, index) => ({
      kind: "context",
      deletionNumber: deletionLineIndex + index + offsets.deletions,
      additionNumber: additionLineIndex + index + offsets.additions,
      html,
      deletionHtml: hasOldContext ? (deletionLines[deletionLineIndex + index] ?? html) : html,
    }));
  if (endsWithoutNewline) rows.push(NO_FINAL_NEWLINE);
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
