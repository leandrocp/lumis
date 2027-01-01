import type { Budget } from "@lumis-sh/lumis";
import { escape } from "@lumis-sh/lumis/formatters/html";

/** Options that every view takes. */
export interface RenderOptions {
  /** Leave out the bar with the file name. */
  disableFileHeader?: boolean;
  /** Leave out the line numbers. */
  disableLineNumbers?: boolean;
  /** What a line wider than the page does. Defaults to `"scroll"`. */
  overflow?: "scroll" | "wrap";
  /**
   * Limits for each highlight, as in Lumis, whose defaults apply. A file that
   * reaches the time limit is drawn without colors, says so in its header, and
   * has `data-lumis-diffs-colors="none"` on its element.
   */
  budget?: Budget;
}

export interface Row {
  kind: "line" | "context" | "added" | "removed" | "hunk" | "note" | "empty";
  deletionNumber?: number;
  additionNumber?: number;
  /** Trusted HTML. */
  html: string;
}

/** What stands between the numbers and the code. A line of a whole file has nothing there. */
const SIGNS: Readonly<Record<Row["kind"], string>> = {
  line: "",
  context: " ",
  added: "+",
  removed: "-",
  hunk: " ",
  note: " ",
  empty: " ",
};

/**
 * What a screen reader says for a sign. It is an attribute, because the
 * browser's find would match hidden text on every changed row, and Chromium
 * keeps text that CSS adds from screen readers while a file is off screen.
 */
const SIGN_NAMES: Readonly<Partial<Record<Row["kind"], string>>> = {
  added: "added",
  removed: "removed",
};

/** The line numbers a view has a column for. */
export type NumberColumn = "deletionNumber" | "additionNumber";

/** The newline keeps a blank line when the reader copies rows. */
export function renderRow(row: Row, columns: readonly NumberColumn[]): string {
  const numbers = columns
    .map((column) => `<span class="lumis-diffs-number">${row[column] ?? ""}</span>`)
    .join("");
  const sign = SIGNS[row.kind];
  const name = SIGN_NAMES[row.kind];
  const label = name == null ? "" : ` role="img" aria-label="${name}"`;
  const signCell = sign === "" ? "" : `<span class="lumis-diffs-sign"${label}>${sign}</span>`;
  return `<div class="lumis-diffs-row lumis-diffs-${row.kind}">${numbers}${signCell}<span class="lumis-diffs-code">${row.html}\n</span></div>`;
}

/** Rows that scroll sideways together. */
export function scrollable(rows: readonly string[]): string {
  return `<div class="lumis-diffs-scroll"><div class="lumis-diffs-lines">${rows.join("")}</div></div>`;
}

/**
 * Where the colors of a file come from: all of its code, the lines of a patch,
 * or nowhere because the highlight reached its time limit.
 */
export type Colors = "file" | "patch" | "none";

/** The bar above a file. `counts` is trusted HTML. */
export function renderHeader(name: string, colors: Colors, counts = ""): string {
  const notice =
    colors === "none" ? '<span class="lumis-diffs-notice">not highlighted: time limit</span>' : "";
  return `<div class="lumis-diffs-header"><span class="lumis-diffs-name">${escape(name)}</span>${notice}${counts}</div>`;
}

/** Powers of two whose sums give every row count up to a million. */
export const ROW_COUNT_PARTS: readonly number[] = Array.from({ length: 20 }, (_, bit) => 2 ** bit);

/** About the height of the bar with the file name. */
const HEADER_ROWS = 2;

/** One file. */
export interface Frame {
  /** The bar from `renderHeader`, or an empty string. */
  header: string;
  /** Rows from top to bottom. In a split view, a pair counts once. */
  rowCount: number;
  /** The largest line number, which sets the width of the number columns. */
  lastNumber: number;
  colors: Colors;
  /** The rows, as trusted HTML. */
  body: string;
}

export function renderFrame(frame: Frame): string {
  const { header, rowCount, lastNumber, colors, body } = frame;
  const height = rowCountClasses(rowCount + (header === "" ? 0 : HEADER_ROWS));
  const mark = colors === "file" ? "" : ` data-lumis-diffs-colors="${colors}"`;
  return `<section class="lumis-diffs-file lumis-diffs-digits-${String(lastNumber).length}${height}"${mark}>${header}${body}</section>`;
}

/**
 * Says how many rows a file has in classes whose numbers add up to it, such as
 * `lumis-diffs-rows-4 lumis-diffs-rows-1` for 5. The CSS turns them into the
 * height of a file off screen, which then needs no `style` attribute.
 */
function rowCountClasses(rowCount: number): string {
  return ROW_COUNT_PARTS.filter((part) => Math.floor(rowCount / part) % 2 === 1)
    .map((part) => ` lumis-diffs-rows-${part}`)
    .join("");
}

/** Everything one call returns. */
export function renderRoot(html: string, { overflow }: RenderOptions): string {
  return `<div class="lumis-diffs${overflow === "wrap" ? " lumis-diffs-wrap" : ""}">${html}</div>`;
}
