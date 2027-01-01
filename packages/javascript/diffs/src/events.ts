import type { AnnotationSide } from "./annotations.js";
import { linesOf } from "./rendered-rows.js";
import type { RenderedLine } from "./rendered-rows.js";
import { scopeOf, TOKEN_SELECTOR } from "./token-class.js";

/**
 * What happened to a line. `context-expanded` is an unchanged line between
 * hunks, from `expandUnchanged`.
 */
export type DiffLineType = "change-addition" | "change-deletion" | "context" | "context-expanded";

/** The line of a click. An unchanged line in the unified view counts as one of the new file. */
export interface DiffLineEventProps {
  type: "diff-line";
  annotationSide: AnnotationSide;
  lineNumber: number;
  lineType: DiffLineType;
  /** The row. */
  lineElement: HTMLElement;
  /** The cell with the line number. */
  numberElement: HTMLElement;
  /** Whether the event was on a line number. */
  numberColumn: boolean;
  /** Name of the file. */
  name: string;
  event: PointerEvent;
}

/** A token, which is a piece of code with one color. */
export interface DiffTokenEventProps {
  type: "token";
  side: AnnotationSide;
  lineNumber: number;
  /** UTF-16 code units in front of the token on its line. */
  lineCharStart: number;
  lineCharEnd: number;
  tokenText: string;
  tokenElement: HTMLElement;
  /** Lumis's scope of the token, such as `function.method`. */
  scope: string;
  /** Lumis's id of the language of the file, such as `typescript`. */
  language: string;
  /** Name of the file. */
  name: string;
}

/** What to call when a reader uses lines and tokens. */
export interface DiffEventOptions {
  /** Called for a click on a line or its number. */
  onLineClick?: (props: DiffLineEventProps) => void;
  onTokenClick?: (props: DiffTokenEventProps, event: PointerEvent) => void;
  /** Called when the mouse comes to a token. */
  onTokenEnter?: (props: DiffTokenEventProps, event: PointerEvent) => void;
}

/** Listens on the root only, so a large diff costs as much as a small one. */
export function listen(root: HTMLElement, options: DiffEventOptions, signal: AbortSignal): void {
  const { onLineClick, onTokenClick, onTokenEnter } = options;
  const listener = { signal };
  if (onLineClick != null || onTokenClick != null) {
    root.addEventListener(
      "click",
      (event) => {
        const isNumber = closest(event.target, ".ldf-number") != null;
        if (!isNumber && hasSelectedText()) return;
        const token = tokenAt(event.target);
        if (token != null) onTokenClick?.(token, event);
        const line = lineAt(event.target);
        if (line != null) onLineClick?.({ ...line, numberColumn: isNumber, event });
      },
      listener,
    );
  }
  if (onTokenEnter != null) {
    root.addEventListener(
      "pointerover",
      (event) => {
        const element = closest(event.target, TOKEN_SELECTOR);
        if (element === closest(event.relatedTarget, TOKEN_SELECTOR)) return;
        const token = tokenAt(element);
        if (token != null) onTokenEnter(token, event);
      },
      listener,
    );
  }
}

/** Whether the mouse that made a click marked text with it. */
function hasSelectedText(): boolean {
  return getSelection()?.isCollapsed === false;
}

function closest(target: EventTarget | null, selector: string): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(selector) : null;
}

/** The line of a row, which for an unchanged one in the unified view is the new one. */
function shownLine(row: HTMLElement | null): RenderedLine | null {
  return row == null ? null : (linesOf(row).at(-1) ?? null);
}

function lineAt(
  target: EventTarget | null,
): Omit<DiffLineEventProps, "numberColumn" | "event"> | null {
  const line = shownLine(closest(target, ".ldf-row"));
  if (line == null) return null;
  const { side, number, row, cell } = line;
  return {
    type: "diff-line",
    annotationSide: side,
    lineNumber: number,
    lineType: lineTypeOf(row),
    lineElement: row,
    numberElement: cell,
    name: fileOf(row).name,
  };
}

function lineTypeOf(row: HTMLElement): DiffLineType {
  if (row.matches(".ldf-added")) return "change-addition";
  if (row.matches(".ldf-removed")) return "change-deletion";
  return row.closest(".ldf-unchanged") == null ? "context" : "context-expanded";
}

function fileOf(row: HTMLElement): { name: string; language: string } {
  const { lumisDiffsName: name = "", lumisDiffsLanguage: language = "" } =
    row.closest<HTMLElement>(".ldf-file")?.dataset ?? {};
  return { name, language };
}

function tokenAt(target: EventTarget | null): DiffTokenEventProps | null {
  const token = closest(target, TOKEN_SELECTOR);
  const code = closest(token, ".ldf-code");
  const line = shownLine(closest(token, ".ldf-row"));
  if (token == null || code == null || line == null) return null;
  const before = document.createRange();
  before.setStart(code, 0);
  before.setEndBefore(token);
  const start = before.toString().length;
  const text = token.textContent;
  return {
    type: "token",
    side: line.side,
    lineNumber: line.number,
    lineCharStart: start,
    lineCharEnd: start + text.length,
    tokenText: text,
    tokenElement: token,
    scope: scopeOf(token),
    ...fileOf(line.row),
  };
}
