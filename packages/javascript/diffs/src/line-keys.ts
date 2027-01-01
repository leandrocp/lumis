import { closest, fileOf, shownLine, visualRows } from "./rendered-rows.js";
import type { RenderedLine } from "./rendered-rows.js";

/** What the keys need to know of the selection. */
interface KeyTarget {
  isSelected: (cell: Element) => boolean;
  clear: () => void;
}

export interface LineKeys {
  /** Puts the one number that the Tab key reaches on this line, and focuses it. */
  stopAt: (line: RenderedLine) => void;
}

/** Attributes of the number that has the focus, or gets it from the Tab key. */
const STOP_ATTRIBUTES = ["tabindex", "role", "aria-label", "aria-pressed"] as const;

/**
 * Makes the line numbers of a diff one stop for the Tab key. Arrows move it, and
 * Enter and Space click the number, so the keyboard does what the mouse does.
 */
export function lineKeys(
  root: HTMLElement,
  signal: AbortSignal,
  { isSelected, clear }: KeyTarget,
): LineKeys {
  let stop: HTMLElement | null = null;

  const leave = (): void => {
    for (const name of STOP_ATTRIBUTES) stop?.removeAttribute(name);
    stop = null;
  };
  const moveStop = ({ cell, side, number }: RenderedLine): void => {
    leave();
    stop = cell;
    cell.tabIndex = 0;
    cell.role = "button";
    cell.ariaLabel = side === "deletions" ? `old line ${number}` : `line ${number}`;
    cell.ariaPressed = String(isSelected(cell));
  };
  const stopAt = (line: RenderedLine): void => {
    moveStop(line);
    line.cell.focus();
  };
  /** Takes the first line on the page when no line can get the focus. */
  const keepStop = (): void => {
    if (stop != null && isOpen(stop)) return;
    const first = firstLine(root);
    if (first != null) moveStop(first);
  };

  keepStop();
  // Closing a fold can hide the stop, and opening one can show the first line.
  root.addEventListener("toggle", keepStop, { capture: true, signal });
  root.addEventListener(
    "keydown",
    (event) => {
      const cell = closest(event.target, ".ldf-number");
      const row = closest(cell, ".ldf-row");
      if (cell == null || row == null) return;
      if (event.key === "Enter" || event.key === " ") click(cell, event);
      else if (event.key === "Escape") clear();
      else {
        const next = neighbor(root, row, event.key);
        if (next == null) return;
        if (event.shiftKey) {
          if (!isSelected(cell)) click(cell);
          click(next.cell, event);
        } else stopAt(next);
      }
      // The keys would scroll the page too.
      event.preventDefault();
    },
    { signal },
  );
  signal.addEventListener("abort", leave);
  return { stopAt };
}

function click(cell: HTMLElement, keys: Partial<KeyboardEvent> = {}): void {
  const { shiftKey = false, ctrlKey = false, metaKey = false, altKey = false } = keys;
  cell.dispatchEvent(
    new PointerEvent("click", {
      bubbles: true,
      cancelable: true,
      shiftKey,
      ctrlKey,
      metaKey,
      altKey,
    }),
  );
}

/** Whether no closed fold hides an element. */
function isOpen(element: Element): boolean {
  return element.closest("details:not([open])") == null;
}

function firstLine(root: Element): RenderedLine | null {
  for (const cell of root.querySelectorAll(".ldf-number")) {
    const row = closest(cell, ".ldf-row");
    if (row != null && isOpen(row)) return shownLine(row);
  }
  return null;
}

/** The line an arrow key goes to, which can be in the next file. */
function neighbor(root: Element, row: HTMLElement, key: string): RenderedLine | null {
  const file = fileOf(row);
  if (file == null) return null;
  const halves = visualRows(file).find((cells) => cells.includes(row)) ?? [];
  switch (key) {
    case "ArrowLeft":
      return lineIn(halves, 0);
    case "ArrowRight":
      return lineIn(halves, 1);
    case "ArrowUp":
      return lineBeside(root, file, row, halves.indexOf(row), -1);
    case "ArrowDown":
      return lineBeside(root, file, row, halves.indexOf(row), 1);
    default:
      return null;
  }
}

/** The line above or below a row in its column. */
function lineBeside(
  root: Element,
  file: HTMLElement,
  row: HTMLElement,
  column: number,
  step: -1 | 1,
): RenderedLine | null {
  const rows = openRows(file, column);
  const next = rows[rows.indexOf(row) + step];
  if (next != null) return shownLine(next);
  const files = [...root.querySelectorAll<HTMLElement>(".ldf-file")];
  const others =
    step === 1
      ? files.slice(files.indexOf(file) + 1)
      : files.slice(0, files.indexOf(file)).toReversed();
  for (const other of others) {
    const nearest = openRows(other, column).at(step === 1 ? 0 : -1);
    if (nearest != null) return shownLine(nearest);
  }
  return null;
}

function lineIn(halves: readonly HTMLElement[], index: number): RenderedLine | null {
  const half = halves.length > 1 ? halves[index] : null;
  return half == null ? null : shownLine(half);
}

/** The rows with a number in one column of a file, without those in closed folds. */
function openRows(file: Element, column: number): HTMLElement[] {
  return visualRows(file)
    .flatMap((halves) => (halves.length > 1 ? (halves[column] ?? []) : halves))
    .filter((row) => shownLine(row) != null && isOpen(row));
}
