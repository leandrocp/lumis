import type { Budget } from "@lumis-sh/lumis";
import { escape } from "@lumis-sh/lumis/formatters/html";
import { DEFINITION_ATTRIBUTES } from "./definition-lines.js";
import type { DefinitionData } from "./definition-lines.js";
import { textHtml } from "./controls.js";
import type { NoSymbolsReason } from "./symbols.js";

/** Options that every view takes. */
export interface RenderOptions {
  /** Leave out the bar with the file name. */
  disableFileHeader?: boolean;
  /** Hide the line numbers. The HTML still has them, for `attach`. */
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
  /** The same line on the left of a split view, when it can differ. */
  deletionHtml?: string;
  /** More attributes of the row, as trusted HTML. */
  attributes?: string;
}

/**
 * What stands between the numbers and the code of a changed row. Its name is
 * for screen readers. It is an attribute, because the browser's find would
 * match hidden text on every changed row, and Chromium keeps text that CSS adds
 * from screen readers while a file is off screen.
 */
const SIGNS: Readonly<Partial<Record<Row["kind"], string>>> = {
  added: '<span class="ldf-sign" role="img" aria-label="added">+</span>',
  removed: '<span class="ldf-sign" role="img" aria-label="removed">-</span>',
};

/** The line numbers a view has a column for. */
export type NumberColumn = "deletionNumber" | "additionNumber";

/**
 * A row holds only the cells that have something in them, and the CSS keeps the
 * place of the others. The gutter is one element around the numbers and the
 * sign, because each element that stays in place while the code scrolls takes
 * the browser time. The newline keeps a blank line when the reader copies rows.
 */
export function renderRow(row: Row, columns: readonly NumberColumn[]): string {
  const numbers = columns
    .filter((column) => row[column] != null)
    .map((column) => `<span class="ldf-number">${row[column]}</span>`)
    .join("");
  const sign = SIGNS[row.kind] ?? "";
  const gutter = row.kind === "empty" ? "" : `<span class="ldf-gutter">${numbers}${sign}</span>`;
  return `<div class="ldf-row ldf-${row.kind}"${row.attributes ?? ""}>${gutter}<span class="ldf-code">${row.html}\n</span></div>`;
}

/** Rows that scroll sideways together. */
export function scrollable(rows: readonly string[]): string {
  return `<div class="ldf-scroll"><div class="ldf-lines">${rows.join("")}</div></div>`;
}

/**
 * Where the colors of a file come from: all of its code, the lines of a patch,
 * or nowhere because the highlight reached its time limit.
 */
export type Colors = "file" | "patch" | "none";

/** What a file says about itself in its header and on its element. */
export interface FileNotes {
  colors: Colors;
  /** Whether its code or its name has characters that change the order of text. */
  hasControls: boolean;
  /** Why a version of the file has no symbols, or null when it has them or needs none. */
  noSymbols: NoSymbolsReason | null;
}

/** The bar above a file. `counts` is trusted HTML. */
export function renderHeader(
  name: string,
  { colors, hasControls }: FileNotes,
  counts = "",
  prevName: string | null = null,
): string {
  const title =
    prevName == null
      ? textHtml(name)
      : `<span class="ldf-path">${textHtml(prevName)}</span> → <span class="ldf-path">${textHtml(name)}</span>`;
  const notices = [
    ...(hasControls ? ["bidirectional control characters"] : []),
    ...(colors === "none" ? ["not highlighted: time limit"] : []),
  ].map((notice) => `<span class="ldf-notice">${notice}</span>`);
  return `<div class="ldf-header"><span class="ldf-name">${title}</span>${notices.join("")}${counts}</div>`;
}

/** Powers of two whose sums give every row count up to a million. */
export const ROW_COUNT_PARTS: readonly number[] = Array.from({ length: 20 }, (_, bit) => 2 ** bit);

/** About the height of the bar with the file name. */
const HEADER_ROWS = 2;

/** One file. */
export interface Frame extends FileNotes {
  /** Path of the file, which `attach` finds it by. */
  name: string;
  /** Id of the language of its code. */
  language: string;
  /** The bar from `renderHeader`, or an empty string. */
  header: string;
  /** Rows from top to bottom. In a split view, a pair counts once. */
  rowCount: number;
  /** The largest line number, which sets the width of the number columns. */
  lastNumber: number;
  /** The definitions of its lines, for `attach`. */
  definitions: DefinitionData;
  /** The rows, as trusted HTML. */
  body: string;
}

export function renderFrame(frame: Frame): string {
  const { name, language, header, rowCount, lastNumber, colors, hasControls, noSymbols, body } =
    frame;
  const height = rowCountClasses(rowCount + (header === "" ? 0 : HEADER_ROWS));
  const colorsMark = colors === "file" ? "" : ` data-lumis-diffs-colors="${colors}"`;
  const controlsMark = hasControls ? ' data-lumis-diffs-controls="bidi"' : "";
  const symbolsMark = noSymbols == null ? "" : ` data-lumis-diffs-no-symbols="${noSymbols}"`;
  return `<section class="ldf-file ldf-digits-${String(lastNumber).length}${height}" data-lumis-diffs-name="${escape(name)}" data-lumis-diffs-language="${language}"${colorsMark}${controlsMark}${symbolsMark}${definitionMarks(frame.definitions)}>${header}${body}</section>`;
}

function definitionMarks(definitions: DefinitionData): string {
  return (["deletions", "additions"] as const)
    .map((side) => {
      const entries = definitions[side] ?? [];
      const name = DEFINITION_ATTRIBUTES[side];
      return entries.length === 0 ? "" : ` ${name}="${escape(JSON.stringify(entries))}"`;
    })
    .join("");
}

/**
 * Says how many rows a file has in classes whose numbers add up to it, such as
 * `ldf-rows-4 ldf-rows-1` for 5. The CSS turns them into the
 * height of a file off screen, which then needs no `style` attribute.
 */
function rowCountClasses(rowCount: number): string {
  return ROW_COUNT_PARTS.filter((part) => Math.floor(rowCount / part) % 2 === 1)
    .map((part) => ` ldf-rows-${part}`)
    .join("");
}

/** Everything one call returns. `isUnified` says whether rows have two number columns. */
export function renderRoot(html: string, options: RenderOptions, isUnified = false): string {
  const classes = [
    "lumis-diffs",
    ...(isUnified ? ["ldf-unified"] : []),
    ...(options.disableLineNumbers === true ? ["ldf-no-numbers"] : []),
    ...(options.overflow === "wrap" ? ["ldf-wrap"] : []),
  ];
  return `<div class="${classes.join(" ")}">${html}</div>`;
}
