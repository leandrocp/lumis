import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

/** Marks some text of a line in the new file. */
function problem(line: number, text: string, message: string, name: string): DiffCodeAnnotation {
  const column = retryDiff().additionLines[line - 1]?.indexOf(text) ?? -1;
  return {
    side: "additions",
    start: { line, column },
    end: { line, column: column + text.length },
    class: name,
    message,
  };
}

const CSS = `
  .ldf-range.error { text-decoration-color: #cf222e; }
  .ldf-range.hint { text-decoration-color: #0969da; }
`;

export async function rangeMessages(browser: Browser, path: string): Promise<number> {
  const annotations = [
    problem(4, "sleep(2 ** attempt * 100)", "This promise is not awaited.", "error"),
    problem(4, "100", "Give this number a name.", "hint"),
    problem(6, "times", "times can be 0, and then run is never called.", "hint"),
  ];
  const scene = {
    title: "Messages on ranges",
    note: "renderDiff with a message on three ranges, and attach() without options.",
    body: await renderDiff(retryDiff(), { disableFileHeader: true, annotations }),
    css: CSS,
    script: 'LumisDiffs.attach(document.querySelector(".lumis-diffs"), {});',
    height: 440,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    await recorder.moveTo(page.locator(".error"), { x: 20 });
    await recorder.hold(1000);
    await recorder.moveTo(page.locator(".hint").first());
    await recorder.hold(1000);
    await recorder.moveTo(page.locator(".ldf-message"), { x: 60, y: 30 });
    await recorder.hold(600);
    await recorder.moveTo(page.locator(".ldf-row").first());
    await recorder.hold(500);
    for (let stop = 0; stop < 3; stop++) await recorder.press("Tab", 900);
    await recorder.press("Escape");
  });
}
