import type { AnnotationSide } from "./annotations.js";
import { lineKeys } from "./line-keys.js";
import { definitionOf } from "./rendered-definitions.js";
import { closest, fileNamed, fileOf, linesOf, shownLine, visualRows } from "./rendered-rows.js";
import type { RenderedLine } from "./rendered-rows.js";

/** Lines from one to another, from top to bottom. */
export interface SelectedLineRange {
  /** Counted from 1. */
  start: number;
  /** The side of `start`. Defaults to `"additions"`. */
  side?: AnnotationSide;
  end: number;
  /** The side of `end`, when it is not that of `start`. */
  endSide?: AnnotationSide;
  /** Name of the file. An element with one file does not need it. */
  name?: string;
}

export interface SelectionOptions {
  /**
   * Lets a reader select lines by their numbers, with a mouse or a keyboard.
   * Shift extends the last range, and Ctrl or ⌘ adds another one. Alt takes the
   * whole definition that the line is in, with its comment.
   */
  enableLineSelection?: boolean;
  /** What is selected at first. Lines that the diff does not show are left out. */
  selectedLines?: SelectedLineRange | readonly SelectedLineRange[] | null;
  /**
   * Called when a reader changes the selection, with the range that changed last
   * and with all of them. Without a selection, they are null and an empty list.
   */
  onLineSelected?: (range: SelectedLineRange | null, ranges: readonly SelectedLineRange[]) => void;
}

/** A range on the page. */
interface Selected {
  file: Element;
  /** The line that stays when the reader extends the range. */
  anchor: RenderedLine;
  rows: readonly HTMLElement[];
  range: SelectedLineRange;
}

export interface LineSelection {
  /** Selects these lines instead, without a call to `onLineSelected`. */
  set: (lines: SelectionOptions["selectedLines"]) => void;
}

const SELECTED_CLASS = "ldf-selected";

/** Shows that line numbers can be clicked. It has no `ldf-`, whose reset is not for your element. */
const SELECTABLE_CLASS = "lumis-diffs-selectable";

export function lineSelection(
  root: HTMLElement,
  { enableLineSelection = false, selectedLines, onLineSelected }: SelectionOptions,
  signal: AbortSignal,
): LineSelection {
  let selected: readonly Selected[] = [];

  const show = (next: readonly Selected[]): void => {
    for (const row of selected.flatMap(({ rows }) => rows)) row.classList.remove(SELECTED_CLASS);
    for (const row of next.flatMap(({ rows }) => rows)) row.classList.add(SELECTED_CLASS);
    selected = next;
    const stop = root.querySelector(".ldf-number[aria-pressed]");
    if (stop != null) stop.ariaPressed = String(isSelected(stop));
  };
  const change = (next: readonly Selected[]): void => {
    show(next);
    onLineSelected?.(
      next.at(-1)?.range ?? null,
      next.map(({ range }) => range),
    );
  };
  const set: LineSelection["set"] = (lines) => {
    const next = rangesOf(lines).flatMap(
      (range) => findIn(fileNamed(root, range.name), range) ?? [],
    );
    // The same lines again keep the end that Shift extends from.
    if (!hasSameRows(next, selected)) show(next);
  };

  set(selectedLines);
  signal.addEventListener("abort", () => show([]));
  if (!enableLineSelection) return { set };

  root.classList.add(SELECTABLE_CLASS);
  signal.addEventListener("abort", () => root.classList.remove(SELECTABLE_CLASS));
  const keys = lineKeys(root, signal, {
    isSelected,
    clear: () => {
      if (selected.length > 0) change([]);
    },
  });
  root.addEventListener(
    "click",
    (event) => {
      const row = closest(closest(event.target, ".ldf-number"), ".ldf-row");
      const line = row == null ? null : shownLine(row);
      if (line == null) return;
      change(nextSelection(selected, line, event));
      keys.stopAt(line);
    },
    { signal },
  );
  return { set };
}

function isSelected(cell: Element): boolean {
  return cell.closest(`.${SELECTED_CLASS}`) != null;
}

function hasSameRows(next: readonly Selected[], selected: readonly Selected[]): boolean {
  return (
    next.length === selected.length &&
    next.every(({ rows }, index) => {
      const others = selected[index]?.rows;
      return (
        rows.length === others?.length && rows[0] === others[0] && rows.at(-1) === others.at(-1)
      );
    })
  );
}

function rangesOf(lines: SelectionOptions["selectedLines"] = null): readonly SelectedLineRange[] {
  if (lines == null) return [];
  return "start" in lines ? [lines] : lines;
}

/** The selection after a click on the number of a line. */
function nextSelection(
  selected: readonly Selected[],
  line: RenderedLine,
  event: MouseEvent,
): readonly Selected[] {
  const file = fileOf(line.row);
  if (file == null) return selected;
  return (
    (event.shiftKey ? extend(selected, file, line) : null) ?? pick(selected, file, line, event)
  );
}

/** Moves the end of the last range to a line, when it is in the same file. */
function extend(
  selected: readonly Selected[],
  file: Element,
  line: RenderedLine,
): readonly Selected[] | null {
  const last = selected.at(-1);
  return last?.file === file ? [...selected.slice(0, -1), between(file, last.anchor, line)] : null;
}

/** Selects a line or its definition, alone or with the other ranges. */
function pick(
  selected: readonly Selected[],
  file: Element,
  line: RenderedLine,
  event: MouseEvent,
): readonly Selected[] {
  const isAdded = event.ctrlKey || event.metaKey;
  const definition = event.altKey ? definitionAround(file, line) : null;
  if (definition != null) return [...(isAdded ? without(selected, line) : []), definition];
  return isAdded ? toggle(selected, file, line) : selectOnly(selected, file, line);
}

/** The ranges that a line is not in. */
function without(selected: readonly Selected[], line: RenderedLine): readonly Selected[] {
  return selected.filter(({ rows }) => !rows.includes(line.row));
}

/** The lines of the innermost definition around a line that the page shows. */
function definitionAround(file: Element, line: RenderedLine): Selected | null {
  const definition = definitionOf(line);
  if (definition == null) return null;
  const [start, end] = definition.lines;
  return findIn(file, { start, side: line.side, end });
}

/** Adds a line, or takes away the ranges that it is in. */
function toggle(
  selected: readonly Selected[],
  file: Element,
  line: RenderedLine,
): readonly Selected[] {
  const others = without(selected, line);
  return others.length < selected.length ? others : [...selected, between(file, line, line)];
}

/** Selects one line, or nothing when it was the only one. */
function selectOnly(
  selected: readonly Selected[],
  file: Element,
  line: RenderedLine,
): readonly Selected[] {
  const [row, ...others] = selected.flatMap(({ rows }) => rows);
  return row === line.row && others.length === 0 ? [] : [between(file, line, line)];
}

/** Everything from one line to another, in either order. */
function between(file: Element, anchor: RenderedLine, head: RenderedLine): Selected {
  const rows = visualRows(file);
  const indexOf = ({ row }: RenderedLine): number =>
    rows.findIndex((halves) => halves.includes(row));
  const [from, to] = [indexOf(anchor), indexOf(head)];
  const [first, last] = from <= to ? [anchor, head] : [head, anchor];
  const isOneSided = first.side === last.side;
  const half = first.side === "deletions" ? 0 : 1;
  const name = file instanceof HTMLElement ? file.dataset["lumisDiffsName"] : null;
  return {
    file,
    anchor,
    rows: rows
      .slice(Math.min(from, to), Math.max(from, to) + 1)
      .flatMap((halves) => (isOneSided && halves.length > 1 ? (halves[half] ?? []) : halves))
      .filter((row) => shownLine(row) != null),
    range: {
      start: first.number,
      side: first.side,
      end: last.number,
      ...(isOneSided ? {} : { endSide: last.side }),
      ...(name == null ? {} : { name }),
    },
  };
}

/** The lines of a range that the page shows. */
function findIn(file: Element, range: SelectedLineRange): Selected | null {
  const { start, side = "additions", end, endSide = side } = range;
  const lines = visualRows(file)
    .flat()
    .flatMap((row) => linesOf(row));
  const first = lines.find((line) => line.side === side && line.number >= start);
  const last = lines.findLast((line) => line.side === endSide && line.number <= end);
  if (first == null || last == null) return null;
  const isBetweenRows = side === endSide && first.number > last.number;
  return isBetweenRows ? null : between(file, first, last);
}
