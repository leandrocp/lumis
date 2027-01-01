import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

const CSS = `
  textarea { display: block; box-sizing: border-box; width: calc(100% - 24px); height: 44px; margin: 6px 12px; font: 13px/1.5 system-ui, sans-serif; }
`;

const SCRIPT = `
  const comments = [];
  const diff = LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
    renderAnnotation: () => document.createElement("textarea"),
    onLineClick: ({ annotationSide: side, lineNumber }) => {
      comments.push({ side, lineNumber });
      diff.setLineAnnotations(comments);
    },
  });
`;

export async function messagePlace(browser: Browser, path: string): Promise<number> {
  const line = 4;
  const text = "sleep(2 ** attempt * 100)";
  const column = retryDiff().additionLines[line - 1]?.indexOf(text) ?? -1;
  const range = {
    side: "additions",
    start: { line, column },
    end: { line, column: column + text.length },
    message: "This promise is not awaited.",
  } as const;
  const scene = {
    title: "A message leaves comment fields free",
    note: "A click on a line opens a field under it. The page does not move the focus.",
    body: await renderDiff(retryDiff(), { disableFileHeader: true, annotations: [range] }),
    css: CSS,
    script: SCRIPT,
    height: 480,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    const marked = page.locator(".ldf-range");
    await recorder.moveTo(marked, { x: 40 });
    await recorder.hold(1200);
    await recorder.click();
    await recorder.hold(1200);
    await recorder.moveTo(page.locator("textarea"), { x: 120 });
    await recorder.click();
    for (const word of ["Await ", "it ", "here."]) {
      await page.keyboard.type(word);
      await recorder.hold(300);
    }
    await recorder.moveTo(page.locator(".ldf-context .ldf-code").nth(1), { x: 560 });
    await recorder.click();
    await recorder.moveTo(marked, { x: 40 });
    await recorder.hold(1500);
  });
}
