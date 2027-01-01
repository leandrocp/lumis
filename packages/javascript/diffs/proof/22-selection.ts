import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

const CSS = `
  #log { min-height: 72px; margin: 16px 0 0; font: 12px/1.5 ui-monospace, "DejaVu Sans Mono", monospace; white-space: pre; }
  kbd { padding: 1px 6px; border: 1px solid #d0d7de; border-radius: 4px; background: #f6f8fa; }
  kbd:empty { visibility: hidden; }
`;

const SCRIPT = `
  const log = document.querySelector("#log");
  const key = document.querySelector("kbd");
  addEventListener("keydown", (event) => { key.textContent = (event.shiftKey && event.key !== "Shift" ? "Shift " : "") + event.key; }, true);
  addEventListener("keyup", () => { key.textContent = ""; }, true);
  LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
    enableLineSelection: true,
    onLineSelected: (range, ranges) => {
      log.textContent = ranges.map((item) => JSON.stringify(item)).join("\\n") || "nothing";
    },
  });
`;

export async function selectedLines(browser: Browser, path: string): Promise<number> {
  const scene = {
    title: "Selected lines",
    note: "attach() with enableLineSelection. onLineSelected prints its ranges below the diff.",
    body: `<p>Key: <kbd></kbd></p>${await renderDiff(retryDiff(), { disableFileHeader: true })}<div id="log"></div>`,
    css: CSS,
    script: SCRIPT,
    height: 530,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    const number = (index: number): ReturnType<typeof page.locator> =>
      page.locator(".ldf-row:not(.ldf-hunk)").nth(index).locator(".ldf-number").last();
    await recorder.moveTo(number(1));
    await recorder.click();
    await recorder.moveTo(number(3));
    await recorder.click("Shift");
    await recorder.moveTo(number(9));
    await recorder.click("Meta");
    // The keyboard goes on from the last click.
    await recorder.press("ArrowUp");
    await recorder.press("ArrowUp");
    await recorder.press("Enter");
    await recorder.press("Shift+ArrowUp");
    await recorder.press("Shift+ArrowUp");
    await recorder.press("Escape");
  });
}
