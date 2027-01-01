import { escape } from "@lumis-sh/lumis/formatters/html";
import type { AnnotationSide } from "./annotations.js";
import { renderRow, scrollable } from "./html.js";
import type { NumberColumn, Row } from "./html.js";
import type { Block } from "./rows.js";

/** Lines of a diff to show as one closed row, which the reader opens in place. */
export interface DiffFold {
  side: AnnotationSide;
  /** The first and the last line, counted from 1. */
  lines: readonly [first: number, last: number];
  /** What the closed row says in front of the number of lines. */
  label: string;
  /** Name of the file. A diff of one file does not need it. */
  name?: string;
}

/** Lines of one version of a file. */
type LineRange = Pick<DiffFold, "side" | "lines">;

/** A fold with the lines that it covers in each version. */
export interface PlacedFold {
  label: string;
  ranges: readonly LineRange[];
}

/** A row of the unified view, or the two halves of one in the split view. */
type Cells = readonly Row[];

/** What a view shows from top to bottom. */
export type Item = { type: "row"; cells: Cells } | Fold;

/** Rows that are closed at first. */
interface Fold {
  type: "fold";
  /** What the closed row says, as trusted HTML. */
  summary: string;
  lineCount: number;
  /** Whether the rows are unchanged lines between hunks, which another fold can be in. */
  isGap: boolean;
  items: Item[];
}

const EMPTY_ROW: Row = { kind: "empty", html: "" };

/** The rows of a block in one of the views. */
export function viewItems(block: Block, isSplit: boolean): Item[] {
  return blockCells(block, isSplit).map((cells) => ({ type: "row", cells }));
}

function blockCells(block: Block, isSplit: boolean): Cells[] {
  if (block.type === "shared") {
    return block.rows.map((row) => (isSplit ? [oldRow(row), newRow(row)] : [row]));
  }
  const { removed, added } = block;
  if (!isSplit) return [...removed, ...added].map((row) => [row]);
  return Array.from({ length: Math.max(removed.length, added.length) }, (_, index) => [
    removed[index] ?? EMPTY_ROW,
    added[index] ?? EMPTY_ROW,
  ]);
}

/** Unchanged lines between hunks as one closed row, or nothing when there are none. */
export function gapItems(block: Block, isSplit: boolean): Item[] {
  const items = viewItems(block, isSplit);
  if (items.length === 0) return [];
  const summary = items.length === 1 ? "1 unchanged line" : `${items.length} unchanged lines`;
  return [{ type: "fold", summary, lineCount: items.length, isGap: true, items }];
}

function oldRow(row: Row): Row {
  return { ...row, html: row.deletionHtml ?? row.html };
}

/** The header of a hunk is on the left. */
function newRow(row: Row): Row {
  return row.kind === "hunk" ? { kind: "hunk", html: "" } : row;
}

/**
 * Puts the rows of each fold into a closed one. Rows of the other side between
 * the first and the last line go with them. A fold whose lines the diff does
 * not show changes nothing.
 */
export function foldItems(items: Item[], folds: readonly PlacedFold[]): Item[] {
  checkFolds(folds.flatMap(({ ranges }) => ranges));
  return folds.reduce(
    (current, { label, ranges }) =>
      closedRows(current, ranges).reduce(
        (rows, own) => foldLines(rows, { label, ranges: own }),
        current,
      ),
    items,
  );
}

/**
 * The lines of each closed row of a fold. Both versions share one, unless rows
 * of something else are between them, as after a move to another place.
 */
function closedRows(
  items: readonly Item[],
  ranges: readonly LineRange[],
): (readonly LineRange[])[] {
  const touched = items.flatMap((item, index) => (linesInFold(item, ranges) > 0 ? [index] : []));
  const between = items.slice((touched[0] ?? 0) + 1, touched.at(-1) ?? 0);
  return ranges.length > 1 && between.some((item) => hasOtherLine(item, ranges))
    ? ranges.map((range) => [range])
    : [ranges];
}

/** Whether an item has a numbered line that is in none of the ranges. */
function hasOtherLine(item: Item, ranges: readonly LineRange[]): boolean {
  if (item.type === "fold") return item.items.some((inner) => hasOtherLine(inner, ranges));
  const isNumbered = item.cells.some(
    ({ deletionNumber, additionNumber }) => (deletionNumber ?? additionNumber) != null,
  );
  return isNumbered && linesInFold(item, ranges) === 0;
}

function foldLines(items: readonly Item[], fold: PlacedFold): Item[] {
  const counts = items.map((item) => linesInFold(item, fold.ranges));
  const isCovered = items.map((item, index) => counts[index] === lineCountOf(item));
  const first = isCovered.indexOf(true);
  const last = isCovered.lastIndexOf(true);
  // A fold that ends inside unchanged lines between hunks continues in their row.
  const outside = (item: Item, index: number): Item =>
    item.type === "fold" && (counts[index] ?? 0) > 0
      ? { ...item, items: foldLines(item.items, fold) }
      : item;
  if (first === -1) return items.map((item, index) => outside(item, index));
  const lineCount = counts.slice(first, last + 1).reduce((sum, count) => sum + count, 0);
  const inside = items.slice(first, last + 1);
  return [
    ...items.slice(0, first).map((item, index) => outside(item, index)),
    {
      type: "fold",
      summary: `<span class="ldf-label">${escape(fold.label)}</span> ${linesText(inside, fold.ranges)}`,
      lineCount,
      isGap: false,
      items: inside,
    },
    ...items.slice(last + 1).map((item, index) => outside(item, last + 1 + index)),
  ];
}

/**
 * How many lines of each version a fold has, the old one first. A row can hold a
 * line of both, so the number of rows is neither.
 */
function linesText(items: readonly Item[], ranges: readonly LineRange[]): string {
  const counts = ranges
    .map((range) => items.reduce((sum, item) => sum + linesInFold(item, [range]), 0))
    .filter((count) => count > 0);
  return `${[...new Set(counts)].join(" → ")} ${counts.at(-1) === 1 ? "line" : "lines"}`;
}

/** The lines an item has to have in a fold to go into it as a whole. */
function lineCountOf(item: Item): number {
  return item.type === "row" ? 1 : item.lineCount;
}

function linesInFold(item: Item, ranges: readonly LineRange[]): number {
  if (item.type === "row") return ranges.some((range) => hasLine(item.cells, range)) ? 1 : 0;
  if (!item.isGap) return 0;
  return item.items.reduce((sum, inner) => sum + linesInFold(inner, ranges), 0);
}

function hasLine(cells: Cells, { side, lines: [first, last] }: LineRange): boolean {
  // The halves of a split row have both numbers, and each half shows its own.
  const row = side === "deletions" ? cells[0] : cells.at(-1);
  const number = side === "deletions" ? row?.deletionNumber : row?.additionNumber;
  return number != null && number >= first && number <= last;
}

function checkFolds(folds: readonly LineRange[]): void {
  for (const [index, { side, lines }] of folds.entries()) {
    const [first, last] = lines;
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
      throw new RangeError(`A fold of lines [${first}, ${last}] is no range`);
    }
    const other = folds
      .slice(0, index)
      .find((fold) => fold.side === side && fold.lines[0] <= last && fold.lines[1] >= first);
    if (other != null) {
      throw new RangeError(`The folds [${other.lines.join(", ")}] and [${first}, ${last}] overlap`);
    }
  }
}

/** How a view lays out its rows. */
export interface ViewOptions {
  isSplit: boolean;
  isWrapped: boolean;
}

export function renderItems(items: readonly Item[], options: ViewOptions): string {
  // Each side of a split view scrolls on its own, unless its lines wrap.
  const hasColumns = options.isSplit && !options.isWrapped;
  const html = renderLevel(items, hasColumns ? columnsHtml : rowsHtml(options.isSplit));
  return hasColumns ? html : scrollable([html]);
}

/** Draws the rows between folds together, and each fold around its own. */
function renderLevel(
  items: readonly Item[],
  rowsToHtml: (rows: readonly Cells[]) => string,
): string {
  let html = "";
  let rows: Cells[] = [];
  const flush = (): void => {
    if (rows.length > 0) html += rowsToHtml(rows);
    rows = [];
  };
  for (const item of items) {
    if (item.type === "row") {
      rows.push(item.cells);
      continue;
    }
    flush();
    html += renderFold(item, renderLevel(item.items, rowsToHtml));
  }
  flush();
  return html;
}

function renderFold({ summary, isGap }: Fold, body: string): string {
  return `<details class="ldf-fold${isGap ? " ldf-unchanged" : ""}"><summary class="ldf-summary">${summary}</summary>${body}</details>`;
}

function rowsHtml(isSplit: boolean): (rows: readonly Cells[]) => string {
  return (rows) =>
    rows
      .map((cells) => {
        const html = cells.map((row, index) => renderRow(row, cellColumns(isSplit, index)));
        return isSplit ? `<div class="ldf-split">${html.join("")}</div>` : html.join("");
      })
      .join("");
}

function columnsHtml(rows: readonly Cells[]): string {
  const column = (side: 0 | 1): string =>
    scrollable(rows.map((cells) => renderRow(cells[side] ?? EMPTY_ROW, cellColumns(true, side))));
  return `<div class="ldf-split">${column(0)}${column(1)}</div>`;
}

function cellColumns(isSplit: boolean, index: number): readonly NumberColumn[] {
  if (!isSplit) return ["deletionNumber", "additionNumber"];
  return index === 0 ? ["deletionNumber"] : ["additionNumber"];
}
