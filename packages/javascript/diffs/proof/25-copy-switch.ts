import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

const CSS = `
  .page { margin-bottom: 16px; }
  .intro { margin: 0 0 8px; color: #1f2328; }
  .intro a { color: #0969da; }
  .boxes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .boxes p { margin: 0 0 4px; }
  .box { min-height: 150px; padding: 8px; border: 1px solid #d0d7de; font: 13px/1.5 system-ui, sans-serif; }
`;

const OPTIONS = ["{}", "{ disablePlainTextCopy: true }"] as const;

const SCRIPT = `
  const diffs = document.querySelectorAll(".lumis-diffs");
  ${OPTIONS.map((options, index) => `LumisDiffs.attach(diffs[${index}], ${options});`).join("\n  ")}
  for (const box of document.querySelectorAll(".box")) box.addEventListener("paste", (event) => {
    box.previousElementSibling.querySelector("b").textContent = [...event.clipboardData.types].join(" and ");
  });
`;

export async function copySwitch(browser: Browser, path: string): Promise<number> {
  const diff = await renderDiff(retryDiff(), { disableFileHeader: true });
  const pages = OPTIONS.map(
    (options, index) =>
      `<div class="page" id="page-${index}"><p class="intro">The <strong>retry helper</strong> now waits, see <a href="#">the incident</a>. attach(element, ${options})</p>${diff}</div>`,
  );
  const boxes = OPTIONS.map(
    (options) =>
      `<div><p>Pasted with ${options}: <b></b></p><div class="box" contenteditable="true"></div></div>`,
  );
  const scene = {
    title: "A page can leave copying to the browser",
    note: "The selection starts in the text of the page and ends in the diff.",
    body: `${pages.join("")}<div class="boxes">${boxes.join("")}</div>`,
    css: CSS,
    script: SCRIPT,
    height: 830,
    allowsPastedStyles: true,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    for (const index of [0, 1]) {
      const own = page.locator(`#page-${index}`);
      await recorder.moveTo(own.locator(".intro"), { x: 1 });
      await recorder.drag(own.locator(".ldf-code").nth(2), { x: 180 });
      await page.keyboard.press("ControlOrMeta+C");
      await recorder.moveTo(page.locator(".box").nth(index), { x: 300 });
      await recorder.click();
      await page.keyboard.press("ControlOrMeta+V");
      await recorder.hold(1500);
    }
  });
}
