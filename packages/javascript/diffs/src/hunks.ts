import type { StructuredPatchHunk } from "diff";
import type { ContextContent, FileDiffMetadata, Hunk } from "./types.js";

/** The parts of a file diff that follow from its hunks. */
type HunkLayout = Pick<FileDiffMetadata, "hunks" | "splitLineCount" | "unifiedLineCount">;

const HUNK_HEADER = /^@@ -\S+ \+\S+ @@(?: (.*))?$/u;

/**
 * Places hunks in a file. `headers` holds the `@@` line of each hunk, when a
 * patch gives one. Line indexes point into the lines of the whole file, or, when
 * `isPartial`, into the lines the hunks show.
 */
export function layoutHunks(
  sources: readonly StructuredPatchHunk[],
  headers: readonly string[],
  isPartial: boolean,
): HunkLayout {
  const layout: HunkLayout = { hunks: [], splitLineCount: 0, unifiedLineCount: 0 };
  let deletionLineIndex = 0;
  let additionLineIndex = 0;
  let previousEnd = 0;

  for (const [index, source] of sources.entries()) {
    const hunk = isPartial
      ? readHunk(source, deletionLineIndex, additionLineIndex)
      : readHunk(
          source,
          headerStart(source.oldStart, source.oldLines) - 1,
          headerStart(source.newStart, source.newLines) - 1,
        );
    Object.assign(hunk, readHeader(headers[index] ?? writeHeader(hunk)));
    hunk.collapsedBefore = Math.max(source.newStart - 1 - previousEnd, 0);
    hunk.splitLineStart = layout.splitLineCount + hunk.collapsedBefore;
    hunk.unifiedLineStart = layout.unifiedLineCount + hunk.collapsedBefore;
    layout.splitLineCount = hunk.splitLineStart + hunk.splitLineCount;
    layout.unifiedLineCount = hunk.unifiedLineStart + hunk.unifiedLineCount;
    layout.hunks.push(hunk);

    previousEnd = source.newStart - 1 + source.newLines;
    deletionLineIndex += source.oldLines;
    additionLineIndex += source.newLines;
  }

  return layout;
}

function readHeader(header: string): Pick<Hunk, "hunkSpecs" | "hunkContext"> {
  const [, hunkContext] = HUNK_HEADER.exec(header.trimEnd()) ?? [];
  return { hunkSpecs: `${header}\n`, ...(hunkContext == null ? {} : { hunkContext }) };
}

/** The header of a hunk that no patch gives one, with both counts even when they are 1. */
function writeHeader(hunk: Hunk): string {
  const { deletionStart, deletionCount, additionStart, additionCount } = hunk;
  return `@@ -${deletionStart},${deletionCount} +${additionStart},${additionCount} @@`;
}

/** `diff` counts an empty side from the line after the hunk; headers name the line before. */
function headerStart(start: number, count: number): number {
  return count === 0 ? start - 1 : start;
}

function readHunk(
  source: StructuredPatchHunk,
  deletionLineIndex: number,
  additionLineIndex: number,
): Hunk {
  const hunk: Hunk = {
    collapsedBefore: 0,
    additionStart: headerStart(source.newStart, source.newLines),
    additionCount: source.newLines,
    additionLines: 0,
    additionLineIndex,
    deletionStart: headerStart(source.oldStart, source.oldLines),
    deletionCount: source.oldLines,
    deletionLines: 0,
    deletionLineIndex,
    hunkContent: [],
    splitLineStart: 0,
    splitLineCount: 0,
    unifiedLineStart: 0,
    unifiedLineCount: 0,
    noEOFCRDeletions: false,
    noEOFCRAdditions: false,
  };

  let previous = "";
  for (const line of source.lines) {
    if (line.startsWith("\\")) {
      hunk.noEOFCRDeletions ||= !previous.startsWith("+");
      hunk.noEOFCRAdditions ||= !previous.startsWith("-");
    } else if (line.startsWith("-") || line.startsWith("+")) {
      addChange(hunk, line.startsWith("-"));
    } else {
      addContext(hunk);
    }
    previous = line;
  }

  for (const content of hunk.hunkContent) {
    const [split, unified] =
      content.type === "context"
        ? [content.lines, content.lines]
        : [Math.max(content.deletions, content.additions), content.deletions + content.additions];
    hunk.splitLineCount += split;
    hunk.unifiedLineCount += unified;
  }

  return hunk;
}

/** Indexes of the next line on each side, given what the hunk holds so far. */
function nextLineIndexes(hunk: Hunk): { deletionLineIndex: number; additionLineIndex: number } {
  const last = hunk.hunkContent.at(-1);
  if (last == null) {
    const { deletionLineIndex, additionLineIndex } = hunk;
    return { deletionLineIndex, additionLineIndex };
  }
  const [deletions, additions] =
    last.type === "context" ? [last.lines, last.lines] : [last.deletions, last.additions];
  return {
    deletionLineIndex: last.deletionLineIndex + deletions,
    additionLineIndex: last.additionLineIndex + additions,
  };
}

function addContext(hunk: Hunk): void {
  const last = hunk.hunkContent.at(-1);
  if (last?.type === "context") {
    last.lines += 1;
  } else {
    hunk.hunkContent.push({ type: "context", lines: 1, ...nextLineIndexes(hunk) });
  }
}

function addChange(hunk: Hunk, isDeletion: boolean): void {
  let last = hunk.hunkContent.at(-1);
  if (last?.type !== "change") {
    last = { type: "change", deletions: 0, additions: 0, ...nextLineIndexes(hunk) };
    hunk.hunkContent.push(last);
  }
  if (isDeletion) {
    last.deletions += 1;
    hunk.deletionLines += 1;
  } else {
    last.additions += 1;
    hunk.additionLines += 1;
  }
}

/** Cuts text after each newline, so joining the lines gives the text back. */
export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
}

export function characterCount(lines: readonly string[]): number {
  return lines.reduce((total, line) => total + line.length, 0);
}

/**
 * The unchanged lines in front of each hunk and behind the last one, for a file
 * that holds all of its lines. Without hunks, or from a patch, there are none.
 */
export function unchangedGaps({
  isPartial,
  hunks,
  deletionLines,
  additionLines,
}: FileDiffMetadata): ContextContent[] {
  if (isPartial || hunks.length === 0) return [];
  const gaps: ContextContent[] = [];
  let deletionLineIndex = 0;
  let additionLineIndex = 0;
  for (const hunk of hunks) {
    // A hunk without lines on a side has the number of the line before it.
    const lines = hunk.additionStart - (hunk.additionCount === 0 ? 0 : 1) - additionLineIndex;
    gaps.push({ type: "context", lines, deletionLineIndex, additionLineIndex });
    deletionLineIndex += lines + hunk.deletionCount;
    additionLineIndex += lines + hunk.additionCount;
  }
  const lines = Math.min(
    deletionLines.length - deletionLineIndex,
    additionLines.length - additionLineIndex,
  );
  return [...gaps, { type: "context", lines, deletionLineIndex, additionLineIndex }];
}
