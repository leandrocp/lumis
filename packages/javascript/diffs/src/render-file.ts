import { annotationMarks } from "./annotations.js";
import type { CodeAnnotation } from "./annotations.js";
import { highlightLines } from "./highlight.js";
import { renderFrame, renderHeader, renderRoot, renderRow, scrollable } from "./html.js";
import type { Colors, RenderOptions, Row } from "./html.js";
import { splitLines } from "./hunks.js";
import type { FileContents } from "./types.js";

/** Options for {@link renderFile}. */
export interface RenderFileOptions extends RenderOptions {
  /**
   * The first and the last line to show, counted from 1. Their colors still come
   * from the whole file. A range that goes past the end stops there, and one
   * that holds no line of the file throws.
   */
  lines?: readonly [first: number, last: number];
  /** Characters to put in a `<span>`. */
  annotations?: readonly CodeAnnotation[];
}

/**
 * Renders one file as HTML with line numbers, in the look of `renderDiff` and
 * with the same CSS from `buildDiffCss`.
 *
 * Throws for a language whose parser package is not installed.
 *
 * ```ts
 * const html = await renderFile({ name: "math.ts", contents: "const a = 1\n" })
 * ```
 */
export async function renderFile(
  file: FileContents,
  options: RenderFileOptions = {},
): Promise<string> {
  const { lines, colors } = await highlightFile(file, options);
  const [first, last] = options.lines ?? [1, lines.length];
  if (options.lines != null) checkRange(file.name, options.lines, lines.length);
  const rows = lines
    .slice(first - 1, last)
    .map((html, index): Row => ({ kind: "line", additionNumber: first + index, html }));
  const columns = options.disableLineNumbers === true ? [] : (["additionNumber"] as const);
  const header = options.disableFileHeader === true ? "" : renderHeader(file.name, colors);
  const body = rows.length === 0 ? "" : scrollable(rows.map((row) => renderRow(row, columns)));
  const frame = {
    header,
    rowCount: rows.length,
    lastNumber: Math.min(last, lines.length),
    colors,
    body,
  };
  return renderRoot(renderFrame(frame), options);
}

async function highlightFile(
  file: FileContents,
  { annotations = [], budget }: RenderFileOptions,
): Promise<{ lines: string[]; colors: Colors }> {
  if (file.contents === "") return { lines: [], colors: "file" };
  const source = splitLines(file.contents);
  const marks = annotations.flatMap((annotation) => annotationMarks(annotation, source));
  const { lines, isTimedOut } = await highlightLines(file, budget, marks);
  return { lines, colors: isTimedOut ? "none" : "file" };
}

function checkRange(name: string, range: readonly [number, number], lineCount: number): void {
  const [first, last] = range;
  const isRange = Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first;
  if (!isRange || first > lineCount) {
    throw new RangeError(
      `lines [${first}, ${last}] holds no line of ${name}, which has ${lineCount} lines`,
    );
  }
}
