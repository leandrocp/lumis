import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import copies from "./24-copy.json" with { type: "json" };
import { table } from "./page.js";
import { record } from "./recording.js";

/** What one large diff left in the clipboard. */
export interface LargeCopy {
  command: string;
  /** Lines of the patch. */
  lines: number;
  isAttached: boolean;
  /** Nothing when the tab ran out of memory. */
  copied: {
    lines: number;
    /** Lines of code that the clipboard does not have as they are. */
    differences: number;
    /** Size of the HTML beside the text. */
    megabytes: number;
    ms: number;
  } | null;
}

const CSS = `
  .boxes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
  .boxes p { margin: 0 0 4px; }
  .box { min-height: 72px; padding: 8px; border: 1px solid #d0d7de; font: 13px/1.5 system-ui, sans-serif; }
  td.mono { font-size: 11px; }
`;

const SCRIPT = `
  LumisDiffs.attach(document.querySelectorAll(".lumis-diffs")[1], {});
  for (const box of document.querySelectorAll(".box")) box.addEventListener("paste", (event) => {
    box.previousElementSibling.querySelector("b").textContent = [...event.clipboardData.types].join(" and ");
  });
`;

function count(value: number): string {
  return value.toLocaleString("en");
}

function copyRow({ lines, isAttached, copied }: LargeCopy): string[] {
  return [
    `${count(lines)} lines`,
    isAttached ? "yes" : "no",
    ...(copied == null
      ? ["none, out of memory at 4 GB", "", "", ""]
      : [
          `${count(copied.lines)} lines`,
          count(copied.differences),
          `${copied.megabytes} MB`,
          `${count(copied.ms)} ms`,
        ]),
  ];
}

export async function plainText(browser: Browser, path: string): Promise<number> {
  const diff = await renderDiff(retryDiff(), { disableFileHeader: true });
  const scene = {
    title: "Code is copied as plain text",
    note: "The same diff without attach() above and with it below.",
    body: `${diff}<br>${diff}
      <div class="boxes">${["without", "with"].map((word) => `<div><p>Pasted ${word} attach(): <b></b></p><div class="box" contenteditable="true"></div></div>`).join("")}</div>
      ${table(
        ["Large diff", "attach()", "Clipboard", "Lines that differ", "HTML", "Time"],
        copies.map((copy) => copyRow(copy)),
      )}`,
    css: CSS,
    script: SCRIPT,
    height: 910,
    allowsPastedStyles: true,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    for (const view of [0, 1]) {
      const code = page.locator(".lumis-diffs").nth(view).locator(".ldf-added .ldf-code");
      await recorder.moveTo(code.first(), { x: 2 });
      await recorder.drag(code.nth(1), { x: 180 });
      await page.keyboard.press("ControlOrMeta+C");
      await recorder.moveTo(page.locator(".box").nth(view), { x: 300 });
      await recorder.click();
      await page.keyboard.press("ControlOrMeta+V");
      await recorder.hold(1500);
    }
  });
}
