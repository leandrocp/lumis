import type { AnnotationSide } from "./annotations.js";
import { linesOf, visualRows } from "./rendered-rows.js";

/** Something of yours to show under a line, such as a comment thread. */
export interface DiffLineAnnotation<T> {
  side: AnnotationSide;
  /** Counted from 1. 0 puts it above the first row of the file. */
  lineNumber: number;
  metadata: T;
  /** Name of the file. An element with one file does not need it. */
  name?: string;
}

/** The comment rows of an element. */
export interface CommentRows<T> {
  /** Shows these annotations. One that was there before keeps its element. */
  set: (annotations: readonly DiffLineAnnotation<T>[]) => void;
}

export function commentRows<T>(
  root: Element,
  renderAnnotation: (annotation: DiffLineAnnotation<T>) => HTMLElement | null,
): CommentRows<T> {
  const elements = new Map<DiffLineAnnotation<T>, HTMLElement>();
  /** The comment rows by the row above them. */
  const places = new Map<Element, HTMLElement>();

  const show = (annotation: DiffLineAnnotation<T>, row: Element): void => {
    const element = renderAnnotation(annotation);
    if (element == null) return;
    const place = places.get(row) ?? openPlace(row);
    places.set(row, place);
    place.append(element);
    elements.set(annotation, element);
  };

  const hide = (annotation: DiffLineAnnotation<T>, element: HTMLElement): void => {
    element.remove();
    elements.delete(annotation);
  };

  return {
    set(annotations) {
      const kept = new Set(annotations);
      for (const [annotation, element] of elements) {
        if (!kept.has(annotation)) hide(annotation, element);
      }
      const added = annotations.filter((annotation) => !elements.has(annotation));
      for (const [file, own] of byFile(root, added)) {
        const rows = rowsByLine(file);
        for (const annotation of own) {
          const row = rows.get(lineKey(annotation.side, annotation.lineNumber));
          if (row != null) show(annotation, row);
        }
      }
      for (const [row, place] of places) {
        if (place.childElementCount > 0) continue;
        closePlace(place);
        places.delete(row);
      }
    },
  };
}

function byFile<T>(
  root: Element,
  annotations: readonly DiffLineAnnotation<T>[],
): Map<Element, DiffLineAnnotation<T>[]> {
  const files = [...root.querySelectorAll<HTMLElement>(".ldf-file")];
  const groups = new Map<Element, DiffLineAnnotation<T>[]>();
  for (const annotation of annotations) {
    const file = fileOf(files, annotation.name);
    const group = groups.get(file) ?? [];
    groups.set(file, [...group, annotation]);
  }
  return groups;
}

function fileOf(files: readonly HTMLElement[], name: string | null = null): HTMLElement {
  const [first] = files;
  if (name == null) {
    if (first != null && files.length === 1) return first;
    throw new Error(`An annotation needs the name of its file, and there are ${files.length}`);
  }
  const file = files.find((other) => other.dataset["lumisDiffsName"] === name);
  if (file == null) throw new Error(`The diff has no file ${name}`);
  return file;
}

function lineKey(side: AnnotationSide, number: number): string {
  // Above the first row, both sides are in one place.
  return number === 0 ? "0" : `${side} ${number}`;
}

/** What a comment goes under, for each line. In a split row that is its first half. */
function rowsByLine(file: Element): Map<string, Element> {
  const rows = new Map<string, Element>([["0", file]]);
  for (const halves of visualRows(file)) {
    const [first] = halves;
    if (first == null) continue;
    for (const { side, number } of halves.flatMap((half) => linesOf(half))) {
      rows.set(lineKey(side, number), first);
    }
  }
  return rows;
}

/** Says that a comment row stands between two parts of one block of rows. */
const CUT_CLASS = "ldf-cut";

/** Adds an empty comment row under a row, or above the first row of a file. */
function openPlace(row: Element): HTMLElement {
  const place = document.createElement("div");
  place.className = "ldf-comments";
  if (row.matches(".ldf-file")) {
    const header = row.querySelector(":scope > .ldf-header");
    if (header == null) row.prepend(place);
    else header.after(place);
    return place;
  }
  const split = row.closest(".ldf-split");
  (split ?? row).after(place);
  // Each half of a split view that scrolls is one column of rows, which has to end above the place.
  if (split != null && row.parentElement !== split && row.nextElementSibling != null) {
    place.classList.add(CUT_CLASS);
    cutUnder(split, row, place);
  }
  return place;
}

/** Takes a comment row away and joins the rows around it again. */
function closePlace(place: HTMLElement): void {
  const { previousElementSibling: above, nextElementSibling: below } = place;
  place.remove();
  if (!place.matches(`.${CUT_CLASS}`) || above == null || below == null) return;
  for (const [index, half] of [...above.children].entries()) {
    moveRows(below.children[index], 0, half);
  }
  below.remove();
}

/** Moves the rows below `row` into a second split view under `place`. */
function cutUnder(split: Element, row: Element, place: Element): void {
  const count = [...(row.parentElement?.children ?? [])].indexOf(row) + 1;
  const rest = document.createElement("div");
  rest.className = split.className;
  place.after(rest);
  for (const half of split.children) {
    const copy = document.createElement("div");
    copy.className = half.className;
    const lines = document.createElement("div");
    lines.className = half.firstElementChild?.className ?? "";
    copy.append(lines);
    rest.append(copy);
    moveRows(half, count, copy);
    // Both parts stay at the column the reader scrolled to.
    copy.scrollLeft = half.scrollLeft;
  }
}

/** Moves the rows of one column from an index on to the end of another. */
function moveRows(from: Element | null = null, index: number, to: Element): void {
  const rows = from?.firstElementChild;
  if (rows == null) return;
  const range = document.createRange();
  range.setStart(rows, index);
  range.setEnd(rows, rows.childNodes.length);
  to.firstElementChild?.append(range.extractContents());
}
