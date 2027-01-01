import type { AnnotationSide } from "./annotations.js";
import type { CodeSymbol } from "./definition-lines.js";
import { definitionOf } from "./rendered-definitions.js";
import { closest, fileOf, shownLine } from "./rendered-rows.js";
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
  /** The innermost definition around the line, or null. It is that of the version of the line. */
  symbol: CodeSymbol | null;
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
  /** The innermost definition around the line of the token, or null. */
  symbol: CodeSymbol | null;
}

/** What to call when a reader uses lines and tokens. */
export interface DiffEventOptions {
  /** Called for a click on a line or its number. */
  onLineClick?: (props: DiffLineEventProps) => void;
  onTokenClick?: (props: DiffTokenEventProps, event: PointerEvent) => void;
  /** Called when the mouse comes to a token. A finger does not call it. */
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
        // A finger comes to a token at the start of a swipe too.
        if (event.pointerType === "touch") return;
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

function lineAt(
  target: EventTarget | null,
): Omit<DiffLineEventProps, "numberColumn" | "event"> | null {
  const shownRow = closest(target, ".ldf-row");
  const line = shownRow == null ? null : shownLine(shownRow);
  if (line == null) return null;
  const { side, number, row, cell } = line;
  return {
    type: "diff-line",
    annotationSide: side,
    lineNumber: number,
    lineType: lineTypeOf(row),
    lineElement: row,
    numberElement: cell,
    name: fileDataOf(row).name,
    symbol: definitionOf(line)?.symbol ?? null,
  };
}

function lineTypeOf(row: HTMLElement): DiffLineType {
  if (row.matches(".ldf-added")) return "change-addition";
  if (row.matches(".ldf-removed")) return "change-deletion";
  return row.closest(".ldf-unchanged") == null ? "context" : "context-expanded";
}

function fileDataOf(row: HTMLElement): { name: string; language: string } {
  const { lumisDiffsName: name = "", lumisDiffsLanguage: language = "" } =
    fileOf(row)?.dataset ?? {};
  return { name, language };
}

function tokenAt(target: EventTarget | null): DiffTokenEventProps | null {
  const token = closest(target, TOKEN_SELECTOR);
  const code = closest(token, ".ldf-code");
  const row = closest(token, ".ldf-row");
  const line = row == null ? null : shownLine(row);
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
    ...fileDataOf(line.row),
    symbol: definitionOf(line)?.symbol ?? null,
  };
}
