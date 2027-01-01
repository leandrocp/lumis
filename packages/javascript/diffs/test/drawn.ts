import { CONTROLS, LEFT_TO_RIGHT_MARK } from "./trojan-source.js";

/** Pixels. */
export const LINE_HEIGHT = 20;

/** Stands where a control character was. It is a neutral character of its own, as an image is. */
export const NEUTRAL = "\uFFFC";

/** Waits until the browser has drawn a page. It leaves the content of a file out before that. */
export async function drawn(): Promise<void> {
  for (let frame = 0; frame < 2; frame++) {
    await new Promise((done) => {
      requestAnimationFrame(done);
    });
  }
}

/** The characters that an element shows, line by line from left to right, without its marks. */
export function drawnText(element: Element): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const characters: { text: string; left: number; top: number }[] = [];
  while (walker.nextNode() != null) {
    const node = walker.currentNode;
    const code = node.textContent ?? "";
    for (let index = 0; index < code.length; index++) {
      const text = code.charAt(index);
      if ([...CONTROLS, LEFT_TO_RIGHT_MARK, NEUTRAL, "\n"].includes(text)) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      // WebKit adds an empty box at the other end of the text where the direction changes.
      const [box] = [...range.getClientRects()].toSorted((a, b) => b.width - a.width);
      if (box == null) throw new Error(`The browser does not draw ${text}`);
      characters.push({ text, left: box.left, top: box.top });
    }
  }
  return characters
    .toSorted((a, b) =>
      Math.abs(a.top - b.top) > LINE_HEIGHT / 2 ? a.top - b.top : a.left - b.left,
    )
    .map(({ text }) => text)
    .join("");
}
