import { escape } from "@lumis-sh/lumis/formatters/html";

/**
 * The invisible characters that set the order of the text behind them, which are all that Unicode
 * has. Code that has them can look like other code: https://trojansource.codes
 */
const CONTROL = /\p{Bidi_Control}/gu;

/** One of these characters in the code of a file, by its offsets in UTF-8 bytes. */
export interface Control {
  start: number;
  end: number;
  /** What the element around it gets. */
  attributes: string;
}

export function hasControls(text: string): boolean {
  return text.search(CONTROL) !== -1;
}

export function findControls(code: string): Control[] {
  const encoder = new TextEncoder();
  const byteCount = (text: string): number => encoder.encode(text).length;
  let index = 0;
  let start = 0;
  return Array.from(code.matchAll(CONTROL), ({ 0: control, index: next }) => {
    start += byteCount(code.slice(index, next));
    index = next;
    return { start, end: start + byteCount(control), attributes: attributesOf(control) };
  });
}

/** Text as HTML, with each of these characters in the same element as in code. */
export function textHtml(text: string): string {
  return escape(text).replaceAll(
    CONTROL,
    (control) => `<span ${attributesOf(control)}>${control}</span>`,
  );
}

/** Plain text on one line, with the names of these characters and of line breaks in their place. */
export function visibleText(text: string): string {
  return text.replaceAll(
    /[\p{Bidi_Control}\p{Cc}\p{Zl}\p{Zp}]/gu,
    (control) => `[${nameOf(control)}]`,
  );
}

/** The CSS shows the label. */
function attributesOf(control: string): string {
  return `class="ldf-control" role="img" aria-label="${nameOf(control)}"`;
}

function nameOf(character: string): string {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}
