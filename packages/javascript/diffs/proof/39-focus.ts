import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

const CSS = `
  textarea { display: block; box-sizing: border-box; width: calc(100% - 24px); height: 32px; margin: 6px 12px; font: 13px/1.5 system-ui, sans-serif; }
  button { margin: 0 0 12px; padding: 2px 10px; border: 1px solid #d0d7de; border-radius: 6px; background: #f6f8fa; font: 12px/20px system-ui, sans-serif; }
`;

/** The buttons keep the focus where it is, as a comment that comes from a server does. */
const SCRIPT = `
  const diff = LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
    renderAnnotation: () => document.createElement("textarea"),
  });
  const above = [{ side: "additions", lineNumber: 2 }];
  for (const [id, comments] of [["#open", above], ["#close", []]]) {
    const button = document.querySelector(id);
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => diff.setLineAnnotations(comments));
  }
`;

export async function keptFocus(browser: Browser, path: string): Promise<number> {
  const line = 4;
  const text = "sleep";
  const column = retryDiff().additionLines[line - 1]?.indexOf(text) ?? -1;
  const range = {
    side: "additions",
    start: { line, column },
    end: { line, column: column + text.length },
    message: "This promise is not awaited.",
  } as const;
  const html = await renderDiff(retryDiff(), {
    diffStyle: "split",
    disableFileHeader: true,
    annotations: [range],
  });
  const scene = {
    title: "A comment above keeps the focus of a range",
    note: "Tab puts the focus on the marked word. Then a comment opens and closes above it.",
    body: `<button id="open">Comment on line 2</button> <button id="close">Close it</button>${html}`,
    css: CSS,
    script: SCRIPT,
    height: 440,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    for (let stop = 0; stop < 3; stop++) await recorder.press("Tab", 500);
    await recorder.hold(700);
    for (const button of ["#open", "#close"]) {
      await recorder.moveTo(page.locator(button));
      await recorder.click();
      await recorder.hold(1200);
    }
  });
}
