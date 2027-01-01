import { closest } from "./rendered-rows.js";

const RANGE = "[data-lumis-diffs-message]";

/** Space between a message and the edge of the window. */
const MARGIN = 8;

let messageCount = 0;

/**
 * Shows the message of a range while the mouse or the focus is on it. A tap gives it the focus.
 * Call the result after a change of the comments, which a message must not cover.
 */
export function rangeMessages(root: HTMLElement, signal: AbortSignal): () => void {
  const ranges = [...root.querySelectorAll<HTMLElement>(RANGE)];
  if (ranges.length === 0) return () => {};
  const box = messageBox();
  let shown: HTMLElement | null = null;

  const placeShown = (): void => {
    if (shown != null) place(box, shown, root.querySelectorAll(".ldf-comments"));
  };
  const hide = (): void => {
    shown?.removeAttribute("aria-describedby");
    shown = null;
    box.remove();
  };
  const show = (range: HTMLElement | null): void => {
    if (range === shown) return;
    hide();
    if (range == null) return;
    shown = range;
    box.textContent = messagesOf(range).join("\n");
    // The colors of the theme are variables of this element.
    closest(range, ".lumis-diffs")?.append(box);
    box.showPopover();
    range.setAttribute("aria-describedby", box.id);
    placeShown();
  };
  /** Without the mouse, a range that has the focus shows its message. */
  const showFocused = (): void => {
    const range = closest(document.activeElement, RANGE);
    show(range != null && root.contains(range) ? range : null);
  };

  addStops(ranges);
  root.addEventListener(
    "pointerover",
    ({ target, pointerType }) => {
      // A swipe can start on a range.
      if (pointerType === "touch") return;
      // The mouse can go to the message, so a reader can mark its text.
      if (closest(target, `#${box.id}`) != null) return;
      const range = closest(target, RANGE);
      if (range == null) showFocused();
      else show(range);
    },
    { signal },
  );
  root.addEventListener("pointerleave", showFocused, { signal });
  root.addEventListener(
    "focusin",
    () => {
      showFocused();
      // The browser takes a range under the line numbers for visible. With the mouse, the code has
      // to stay where it is, or the click ends on something else.
      if (shown?.matches(":focus-visible") === true) {
        shown.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    },
    { signal },
  );
  root.addEventListener("focusout", () => show(null), { signal });
  document.addEventListener(
    "keydown",
    ({ key }) => {
      if (key === "Escape") hide();
    },
    { signal },
  );
  document.addEventListener("scroll", placeShown, { capture: true, passive: true, signal });
  // A comment can grow, or get its content later.
  const sizes = new ResizeObserver(placeShown);
  sizes.observe(root);
  signal.addEventListener("abort", () => {
    sizes.disconnect();
    hide();
    for (const range of ranges) {
      range.removeAttribute("tabindex");
      range.removeAttribute("role");
    }
  });
  return placeShown;
}

function messageBox(): HTMLElement {
  const box = document.createElement("div");
  messageCount += 1;
  box.id = `lumis-diffs-message-${messageCount}`;
  box.className = "ldf-message";
  box.popover = "manual";
  box.role = "tooltip";
  return box;
}

/** A range inside other ones shows their messages too, its own first. */
function messagesOf(range: HTMLElement): string[] {
  const outer = closest(range.parentElement, RANGE);
  const message = range.dataset["lumisDiffsMessage"] ?? "";
  return outer == null ? [message] : [message, ...messagesOf(outer)];
}

/** A range has a part on each of its lines, and the Tab key stops at the first one. */
function addStops(ranges: readonly HTMLElement[]): void {
  for (const parts of Map.groupBy(ranges, (range) => range.closest(".ldf-file")).values()) {
    const ids = new Set<string>();
    for (const part of parts) {
      const id = part.dataset["lumisDiffsRange"] ?? "";
      part.tabIndex = ids.has(id) ? -1 : 0;
      // Screen readers can skip the description of an element without a role.
      part.role = "mark";
      ids.add(id);
    }
  }
}

/**
 * Puts a message under its range. When the window ends there or a comment is in the way, it goes
 * above the range, and when that place is taken too, below the comments under the line.
 */
function place(box: HTMLElement, range: HTMLElement, comments: Iterable<Element>): void {
  const [line = range.getBoundingClientRect()] = range.getClientRects();
  const { width, height } = box.getBoundingClientRect();
  const taken = [...comments].map((comment) => comment.getBoundingClientRect());
  const commentAt = (top: number): DOMRect | null =>
    taken.find((comment) => comment.top < top + height && comment.bottom > top) ?? null;
  const fits = (top: number): boolean => top >= 0 && top + height <= innerHeight;

  const above = line.top - height;
  let below = line.bottom;
  for (let comment = commentAt(below); comment != null; comment = commentAt(below)) {
    below = comment.bottom;
  }
  const isFree = (top: number): boolean => fits(top) && commentAt(top) == null;
  const top =
    [line.bottom, above, below].find((y) => isFree(y)) ?? (fits(above) ? above : line.bottom);
  const left = Math.min(line.left, document.documentElement.clientWidth - width - MARGIN);
  box.style.left = `${Math.max(left, MARGIN)}px`;
  box.style.top = `${top}px`;
}
