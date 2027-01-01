import type { AnnotationSide } from "./annotations.js";

/** A line of code on a page. */
export interface RenderedLine {
  side: AnnotationSide;
  number: number;
  row: HTMLElement;
  /** The cell with the number. */
  cell: HTMLElement;
}

/**
 * The rows of a file from top to bottom: one element for each row of the
 * unified view, and the left and the right half for each row of a split one.
 */
export function visualRows(file: Element): HTMLElement[][] {
  const rows: HTMLElement[][] = [];
  for (const block of file.querySelectorAll<HTMLElement>(".ldf-split, .ldf-row")) {
    if (block.matches(".ldf-split")) {
      const halves = [...block.children].map((half) => columnRows(half));
      const count = Math.max(...halves.map((half) => half.length));
      for (let index = 0; index < count; index++) {
        rows.push(halves.flatMap((half) => half[index] ?? []));
      }
    } else if (block.closest(".ldf-split") == null) {
      rows.push([block]);
    }
  }
  return rows;
}

function columnRows(half: Element): HTMLElement[] {
  if (half instanceof HTMLElement && half.matches(".ldf-row")) return [half];
  return [...half.querySelectorAll<HTMLElement>(".ldf-row")];
}

/**
 * The lines that one element of a row shows. An unchanged line of the unified
 * view is a line of both files, the old one first.
 */
export function linesOf(row: HTMLElement): RenderedLine[] {
  const numbers = [...row.querySelectorAll<HTMLElement>(":scope > .ldf-number")];
  return numbers.map((cell, index) => {
    const isOld = index < numbers.length - 1 || isOldRow(row);
    return { side: isOld ? "deletions" : "additions", number: Number(cell.textContent), row, cell };
  });
}

function isOldRow(row: HTMLElement): boolean {
  return row.matches(".ldf-removed") || row.closest(".ldf-split > :first-child") != null;
}

/** The line of a row, which for an unchanged one in the unified view is the new one. */
export function shownLine(row: HTMLElement): RenderedLine | null {
  return linesOf(row).at(-1) ?? null;
}

export function closest(target: EventTarget | null, selector: string): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(selector) : null;
}

export function fileOf(row: HTMLElement): HTMLElement | null {
  return row.closest<HTMLElement>(".ldf-file");
}

/** The file with a name, which the only file does not need. */
export function fileNamed(root: Element, name: string | null = null): HTMLElement {
  const files = [...root.querySelectorAll<HTMLElement>(".ldf-file")];
  const [first] = files;
  if (name == null) {
    if (first != null && files.length === 1) return first;
    throw new Error(
      `Annotations and selected lines need the name of their file in an element with ${files.length} files`,
    );
  }
  const file = files.find((other) => other.dataset["lumisDiffsName"] === name);
  if (file == null) throw new Error(`The diff has no file ${name}`);
  return file;
}
