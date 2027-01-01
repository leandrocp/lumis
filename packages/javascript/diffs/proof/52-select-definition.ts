import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { goFile, loadDiffFiles } from "./49-paths.js";
import { record } from "./recording.js";

const CSS = `
  #log { min-height: 40px; margin: 16px 0 0; font: 12px/1.5 ui-monospace, "DejaVu Sans Mono", monospace; white-space: pre; }
  kbd { padding: 1px 6px; border: 1px solid #d0d7de; border-radius: 4px; background: #f6f8fa; }
  kbd:empty { visibility: hidden; }
`;

const SCRIPT = `
  const log = document.querySelector("#log");
  const key = document.querySelector("kbd");
  addEventListener("keydown", (event) => { key.textContent = (event.altKey && event.key !== "Alt" ? "Alt " : "") + event.key; }, true);
  addEventListener("keyup", () => { key.textContent = ""; }, true);
  LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
    enableLineSelection: true,
    onLineSelected: (range, ranges) => {
      log.textContent = ranges.map((item) => JSON.stringify(item)).join("\\n") || "nothing";
    },
  });
`;

export async function selectedDefinitions(browser: Browser, path: string): Promise<number> {
  const html = await renderDiff(goFile([1, 4]), { loadDiffFiles, disableFileHeader: true });
  const scene = {
    title: "Alt selects a whole definition",
    note: "attach() with enableLineSelection. A click with Alt on a line number takes the definition around the line, and so does Alt with Enter.",
    body: `<p>Key: <kbd></kbd></p>${html}<div id="log"></div>`,
    css: CSS,
    script: SCRIPT,
    height: 980,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    const number = (text: string): ReturnType<typeof page.locator> =>
      page.locator(".ldf-row", { hasText: text }).first().locator(".ldf-number").last();
    await recorder.moveTo(number("name string"));
    await recorder.click("Alt");
    await recorder.hold(700);
    await recorder.moveTo(number("t.Log("));
    await recorder.click("Alt");
    await recorder.hold(700);
    // The keyboard goes on from the last click, to the line of another definition.
    await recorder.moveTo(number("type runner interface"));
    await recorder.click();
    await recorder.press("Alt+Enter");
    await recorder.press("Escape");
  });
}
