import type { Annotation } from "@lumis-sh/lumis";
import { escape } from "@lumis-sh/lumis/formatters/html";
import type { Mark } from "./highlight.js";
import { unchangedGaps } from "./hunks.js";
import type { CodeRange } from "./symbols.js";
import type { FileDiffMetadata } from "./types.js";

/** The old file or the new one. */
export type AnnotationSide = "deletions" | "additions";

/** A place between two characters, as editors and language servers count it. */
export interface CodePosition {
  /** Counted from 1. */
  line: number;
  /** UTF-16 code units in front of the place, so 0 is the start of the line. */
  column: number;
}

/** Characters of a file to put in a `<span>`. */
export interface CodeAnnotation {
  start: CodePosition;
  /** The place behind the last character. */
  end: CodePosition;
  /** Classes for the span. */
  class?: string;
  /** Values for `data-` attributes, by name without `data-`. */
  data?: Readonly<Record<string, string>>;
  /** Text that `attach` shows while the mouse or the focus is on the range. */
  message?: string;
}

/** Characters of one side of a diff to put in a `<span>`. */
export interface DiffCodeAnnotation extends CodeAnnotation {
  side: AnnotationSide;
  /** Name of the file. A diff of one file does not need it. */
  name?: string;
}

/** An annotation with the characters that it covers in each version. */
export interface PlacedAnnotation extends Omit<CodeAnnotation, "start" | "end"> {
  ranges: readonly (CodeRange & { side: AnnotationSide })[];
}

/** Annotations of both versions of a file, by index into their lines. */
export interface SideMarks {
  deletions: Annotation<Mark>[];
  additions: Annotation<Mark>[];
}

/**
 * Marks for the lines that an annotation covers. `id` tells it from the others
 * of its file, and `indexOf` gives null for an unknown line.
 */
export function annotationMarks(
  annotation: CodeAnnotation,
  id: number,
  lines: readonly string[],
  indexOf: (line: number) => number | null = (line) => line - 1,
): Annotation<Mark>[] {
  const { start, end } = annotation;
  checkPositions(annotation);
  const data: Mark = { type: "range", attributes: attributesOf(annotation, id) };
  const marks: Annotation<Mark>[] = [];
  // A range that ends in front of a line has no character of it.
  const last = end.column === 0 && end.line > start.line ? end.line - 1 : end.line;
  for (let number = start.line; number <= last; number++) {
    const line = indexOf(number);
    if (line == null) continue;
    const text = codeOn(lines, line, number);
    const [from, to] = columnsOn(annotation, number, text.length);
    // Between lines, a range can hold nothing but the line break.
    if (from === to && text !== "" && start.line !== end.line) continue;
    marks.push({
      range: {
        type: "position",
        start: { line, column: byteColumn(text, from) },
        end: { line, column: byteColumn(text, to) },
      },
      data,
    });
  }
  return marks;
}

function codeOn(lines: readonly string[], index: number, number: number): string {
  const line = lines[index];
  if (line == null) {
    throw new RangeError(`An annotation is on line ${number}, and the file has ${lines.length}`);
  }
  return line.replace(/\r?\n$/u, "");
}

/** The columns an annotation covers on one of its lines. */
function columnsOn({ start, end }: CodeAnnotation, line: number, length: number): [number, number] {
  return [
    line === start.line ? Math.min(start.column, length) : 0,
    line === end.line ? Math.min(end.column, length) : length,
  ];
}

function checkPositions({ start, end }: CodeAnnotation): void {
  const isValid = [start, end].every(
    ({ line, column }) =>
      Number.isInteger(line) && line >= 1 && Number.isInteger(column) && column >= 0,
  );
  const isForward =
    end.line > start.line || (end.line === start.line && end.column >= start.column);
  if (!isValid || !isForward) {
    throw new RangeError(
      `An annotation from ${start.line}:${start.column} to ${end.line}:${end.column} is no range`,
    );
  }
}

function attributesOf({ class: classes, data = {}, message }: CodeAnnotation, id: number): string {
  const names = classes == null ? "ldf-range" : `ldf-range ${escape(classes)}`;
  const values = Object.entries(data).map(([name, value]) => {
    if (!/^[a-z][a-z0-9-]*$/u.test(name)) {
      throw new Error(`data-${name} is no attribute. Use lowercase letters, digits and hyphens`);
    }
    return ` data-${name}="${escape(value)}"`;
  });
  const text =
    message == null
      ? ""
      : ` data-lumis-diffs-range="${id}" data-lumis-diffs-message="${escape(message)}"`;
  return `class="${names}"${values.join("")}${text}`;
}

/** The UTF-8 bytes in front of a UTF-16 column. */
function byteColumn(text: string, column: number): number {
  const front = text.slice(0, column);
  if (!front.isWellFormed() && text.isWellFormed()) {
    throw new RangeError(`An annotation at column ${column} splits a character of: ${text}`);
  }
  return new TextEncoder().encode(front).length;
}

/**
 * Marks for both sides of a diff. In the unified view an unchanged line is one
 * row that shows the new file, so what the old file marks there moves to it.
 */
export function diffMarks(
  file: FileDiffMetadata,
  annotations: readonly PlacedAnnotation[],
  isUnified: boolean,
): SideMarks {
  const marks: SideMarks = { deletions: [], additions: [] };
  const moved = isUnified ? unchangedLines(file) : new Map<number, number>();
  for (const [id, { ranges, ...look }] of annotations.entries()) {
    const marksOn = (side: AnnotationSide): Annotation<Mark>[] =>
      ranges
        .filter((range) => range.side === side)
        .flatMap((range) =>
          annotationMarks(
            { ...look, ...range },
            id,
            side === "deletions" ? file.deletionLines : file.additionLines,
            (line) => lineIndex(file, side, line),
          ),
        );
    const added = marksOn("additions");
    marks.additions.push(...added);
    const markedLines = new Set(added.map((mark) => lineOf(mark)));
    for (const mark of marksOn("deletions")) {
      const to = moved.get(lineOf(mark));
      if (to == null) marks.deletions.push(mark);
      else if (!markedLines.has(to)) marks.additions.push(onLine(mark, to));
    }
  }
  return marks;
}

function lineOf({ range }: Annotation<Mark>): number {
  return range.type === "position" ? range.start.line : -1;
}

function onLine({ range, data }: Annotation<Mark>, line: number): Annotation<Mark> {
  if (range.type !== "position") return { range, data };
  return {
    range: { ...range, start: { ...range.start, line }, end: { ...range.end, line } },
    data,
  };
}

/** The index of each unchanged line of the old file, and its index in the new one. */
function unchangedLines(file: FileDiffMetadata): Map<number, number> {
  const lines = new Map<number, number>();
  const contents = [...file.hunks.flatMap((hunk) => hunk.hunkContent), ...unchangedGaps(file)];
  for (const content of contents) {
    if (content.type !== "context") continue;
    for (let index = 0; index < content.lines; index++) {
      lines.set(content.deletionLineIndex + index, content.additionLineIndex + index);
    }
  }
  return lines;
}

/** Where a numbered line is in the data, which for a patch holds only the lines of its hunks. */
function lineIndex(file: FileDiffMetadata, side: AnnotationSide, line: number): number | null {
  if (!file.isPartial) return line - 1;
  for (const hunk of file.hunks) {
    const [start, count, index] =
      side === "deletions"
        ? [hunk.deletionStart, hunk.deletionCount, hunk.deletionLineIndex]
        : [hunk.additionStart, hunk.additionCount, hunk.additionLineIndex];
    if (line >= start && line < start + count) return index + line - start;
  }
  return null;
}
