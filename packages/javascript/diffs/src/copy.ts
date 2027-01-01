import { closest } from "./rendered-rows.js";

/** Places with content of yours or of the reader, which the browser copies as always. */
const OTHER_CONTENT = ".ldf-comments, input, textarea";

export interface CopyOptions {
  /**
   * Leaves copying to the browser, which adds HTML with the colors. Without it,
   * a selection that holds code is copied as plain text, and so is the text
   * around the diff in the same selection.
   */
  disablePlainTextCopy?: boolean;
}

/**
 * Copies the code as plain text. The browser would add HTML with a `style` on
 * every token, which for a very large diff takes more memory than the tab has.
 */
export function copyAsText(
  root: HTMLElement,
  { disablePlainTextCopy = false }: CopyOptions,
  signal: AbortSignal,
): void {
  if (disablePlainTextCopy) return;
  // A selection that starts above the diff sends the event to an element outside of `root`.
  document.addEventListener(
    "copy",
    (event) => {
      if (event.defaultPrevented || event.clipboardData == null) return;
      const selection = getSelection();
      if (selection == null || selection.isCollapsed || !hasCode(root, selection)) return;
      event.clipboardData.setData("text/plain", selection.toString());
      event.preventDefault();
    },
    { signal },
  );
}

/** Whether a selection reaches into the diff and is not all inside other content there. */
function hasCode(root: HTMLElement, selection: Selection): boolean {
  // Firefox cuts a selection into a range on each side of text that cannot be selected.
  return Array.from({ length: selection.rangeCount }, (_, index) =>
    selection.getRangeAt(index),
  ).some((range) => {
    const { commonAncestorContainer: node } = range;
    const element = node instanceof Element ? node : node.parentElement;
    return range.intersectsNode(root) && closest(element, OTHER_CONTENT) == null;
  });
}
