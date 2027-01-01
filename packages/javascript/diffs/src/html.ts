import { escape } from "@lumis-sh/lumis/formatters/html";

/** Options that every view takes. */
export interface RenderOptions {
  /** Leave out the bar with the file name. */
  disableFileHeader?: boolean;
  /** Leave out the line numbers. */
  disableLineNumbers?: boolean;
  /** What a line wider than the page does. Defaults to `"scroll"`. */
  overflow?: "scroll" | "wrap";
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

/** The line numbers a view has a column for. */
export type NumberColumn = "deletionNumber" | "additionNumber";

/** The newline keeps a blank line when the reader copies rows. */
export function renderRow(row: Row, columns: readonly NumberColumn[]): string {
  const numbers = columns
    .map((column) => `<span class="lumis-diffs-number">${row[column] ?? ""}</span>`)
    .join("");
  const sign = SIGNS[row.kind];
  const signCell = sign === "" ? "" : `<span class="lumis-diffs-sign">${sign}</span>`;
  return `<div class="lumis-diffs-row lumis-diffs-${row.kind}">${numbers}${signCell}<span class="lumis-diffs-code">${row.html}\n</span></div>`;
}

/** Rows that scroll sideways together. */
export function scrollable(rows: readonly string[]): string {
  return `<div class="lumis-diffs-scroll"><div class="lumis-diffs-lines">${rows.join("")}</div></div>`;
}

/** The bar above a file. `counts` is trusted HTML. */
export function renderHeader(name: string, counts = ""): string {
  return `<div class="lumis-diffs-header"><span class="lumis-diffs-name">${escape(name)}</span>${counts}</div>`;
}

/** One file. */
export interface Frame {
  /** The largest line number, which sets the width of the number columns. */
  lastNumber: number;
  /** Whether the colors come from the lines of a patch and not from the whole file. */
  isFromPatch?: boolean;
  /** Trusted HTML. */
  html: string;
}

export function renderFrame({ lastNumber, isFromPatch = false, html }: Frame): string {
  const mark = isFromPatch ? ' data-lumis-diffs-colors="patch"' : "";
  return `<div class="lumis-diffs-file lumis-diffs-digits-${String(lastNumber).length}"${mark}>${html}</div>`;
}

/** Everything one call returns. */
export function renderRoot(html: string, { overflow }: RenderOptions): string {
  return `<div class="lumis-diffs${overflow === "wrap" ? " lumis-diffs-wrap" : ""}">${html}</div>`;
}
