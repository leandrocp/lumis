import { highlight } from "@lumis-sh/lumis";
import type { Annotation, Budget, HighlightEvent } from "@lumis-sh/lumis";
import type { Formatter } from "@lumis-sh/lumis/formatters";
import { diff } from "@lumis-sh/wasm-diff";
import type { Mark } from "./highlight.js";
import type { FileDiffMetadata } from "./types.js";

/** The side of a diff a changed word is on, as Lumis names it. */
export type WordKind = "removed" | "added";

/** Changed words in the lines of both sides, for the highlight of each side. */
export interface ChangedWords {
  deletions: Annotation<Mark>[];
  additions: Annotation<Mark>[];
  /** Whether the comparison reached its time limit and found nothing. */
  isTimedOut: boolean;
}

/** A row of the diff that Lumis compares. */
interface Row {
  /** Index of the line in its side of the file. */
  line: number;
  text: string;
}

interface WordRange {
  kind: WordKind;
  start: number;
  end: number;
}

/**
 * Finds the words that differ between removed lines and the added lines that
 * replace them.
 *
 * Lumis pairs the lines and compares their words when it highlights a `diff`
 * document, so this writes one that holds only the changed lines. A blank row
 * keeps the runs of changes apart. The markers are `<` and `>`, because `-` in
 * front of a removed `-- comment` would read as a file header.
 */
export async function findChangedWords(
  file: FileDiffMetadata,
  budget: Budget,
): Promise<ChangedWords> {
  const words: ChangedWords = { deletions: [], additions: [], isTimedOut: false };
  const rows = changedRows(file);
  if (rows.length === 0) return words;

  const formatter: Formatter = {
    language: diff,
    render(_source, events, exhausted) {
      words.isTimedOut = exhausted === "time";
      addWords(words, rows, wordRanges(events));
      return "";
    },
  };
  await highlight(rows.map((row) => `${row.text}\n`).join(""), formatter, {
    wordDiff: true,
    budget,
  });
  return words;
}

function changedRows(file: FileDiffMetadata): Row[] {
  const rows: Row[] = [];
  for (const content of file.hunks.flatMap((hunk) => hunk.hunkContent)) {
    if (content.type === "context" || content.deletions === 0 || content.additions === 0) continue;
    rows.push(
      ...markedRows("<", file.deletionLines, content.deletionLineIndex, content.deletions),
      ...markedRows(">", file.additionLines, content.additionLineIndex, content.additions),
      { line: -1, text: "" },
    );
  }
  return rows;
}

function markedRows(marker: string, lines: readonly string[], start: number, count: number): Row[] {
  return lines.slice(start, start + count).map((line, index) => ({
    line: start + index,
    text: `${marker}${line.replace(/\r?\n$/u, "")}`,
  }));
}

/** Byte ranges that Lumis marked in the diff document, in order. */
function wordRanges(events: readonly HighlightEvent[]): WordRange[] {
  const ranges: WordRange[] = [];
  let isOpen = false;
  for (const event of events) {
    if (event.type === "decorationStart" && event.decoration.type === "diffWord") {
      ranges.push({ kind: event.decoration.kind, start: -1, end: -1 });
      isOpen = true;
    } else if (event.type === "decorationEnd") {
      isOpen = false;
    } else if (event.type === "source" && isOpen) {
      const range = ranges.at(-1);
      if (range == null) continue;
      range.start = range.start === -1 ? event.start : range.start;
      range.end = event.end;
    }
  }
  return ranges;
}

/** Moves ranges in the diff document to the lines of each side. */
function addWords(words: ChangedWords, rows: readonly Row[], ranges: readonly WordRange[]): void {
  const starts = rowStarts(rows);
  let index = 0;
  for (const { kind, start, end } of ranges) {
    while ((starts[index + 1] ?? Infinity) <= start) index += 1;
    const line = rows[index]?.line ?? 0;
    // The marker is the first byte of the row and no part of the line.
    const lineStart = (starts[index] ?? 0) + 1;
    words[kind === "removed" ? "deletions" : "additions"].push({
      range: {
        type: "position",
        start: { line, column: start - lineStart },
        end: { line, column: end - lineStart },
      },
      data: { type: "word", kind },
    });
  }
}

function rowStarts(rows: readonly Row[]): number[] {
  const encoder = new TextEncoder();
  let start = 0;
  return rows.map(({ text }) => {
    const rowStart = start;
    start += encoder.encode(text).length + 1;
    return rowStart;
  });
}
