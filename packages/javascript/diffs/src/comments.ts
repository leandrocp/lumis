import type { AnnotationSide } from "./annotations.js";
import { fileNamed, linesOf, visualRows } from "./rendered-rows.js";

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
      sortRows(annotations.flatMap((annotation) => elements.get(annotation) ?? []));
      for (const [row, place] of places) {
        if (place.childElementCount > 0) continue;
        closePlace(place);
        places.delete(row);
      }
    },
  };
}

/** Puts the comments of each row in this order. One that does not move keeps the focus. */
function sortRows(elements: readonly HTMLElement[]): void {
  for (const [place, own] of Map.groupBy(elements, ({ parentElement }) => parentElement)) {
    for (const [index, element] of own.entries()) {
      const current = place?.children[index] ?? null;
      if (current !== element) place?.insertBefore(element, current);
    }
  }
}

function byFile<T>(
  root: Element,
  annotations: readonly DiffLineAnnotation<T>[],
): [file: HTMLElement, annotations: DiffLineAnnotation<T>[]][] {
  const groups = Map.groupBy(annotations, ({ name = null }) => name);
  return [...groups].map(([name, own]) => [fileNamed(root, name), own]);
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
  const isFocusBelow = below.contains(document.activeElement);
  const [kept, joined] = isFocusBelow ? [below, above] : [above, below];
  for (const [index, half] of [...kept.children].entries()) {
    const rows = takeRows(joined.children[index], 0);
    if (isFocusBelow) half.firstElementChild?.prepend(rows);
    else half.firstElementChild?.append(rows);
  }
  joined.remove();
}

/**
 * Cuts a split view in two under `row`, with `place` between the parts. An element that moves in
 * the page loses the focus, so the part that has it stays and the other one gets a new element.
 */
function cutUnder(split: Element, row: Element, place: Element): void {
  const count = rowsOf(row.parentElement?.parentElement).indexOf(row) + 1;
  const isFocusBelow = [...split.children].some((half) =>
    rowsOf(half)
      .slice(count)
      .some((other) => other.contains(document.activeElement)),
  );
  const part = document.createElement("div");
  part.className = split.className;
  if (isFocusBelow) split.before(part, place);
  else place.after(part);
  for (const half of split.children) {
    const copy = document.createElement("div");
    copy.className = half.className;
    const lines = document.createElement("div");
    lines.className = half.firstElementChild?.className ?? "";
    lines.append(isFocusBelow ? takeRows(half, 0, count) : takeRows(half, count));
    copy.append(lines);
    part.append(copy);
    // Both parts stay at the column the reader scrolled to.
    copy.scrollLeft = half.scrollLeft;
  }
}

/** The rows of one column. */
function rowsOf(half: Element | null = null): Element[] {
  return [...(half?.firstElementChild?.children ?? [])];
}

/** Takes the rows of one column between two indexes out of the page. */
function takeRows(
  half: Element | null = null,
  start: number,
  end: number | null = null,
): DocumentFragment {
  const range = document.createRange();
  const rows = half?.firstElementChild;
  if (rows != null) {
    range.setStart(rows, start);
    range.setEnd(rows, Math.min(end ?? Number.POSITIVE_INFINITY, rows.childNodes.length));
  }
  return range.extractContents();
}
