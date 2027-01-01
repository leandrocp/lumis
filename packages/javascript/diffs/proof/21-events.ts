import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { record } from "./recording.js";

const CSS = `
  #log { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; margin: 16px 0 0; font: 12px/1.5 ui-monospace, "DejaVu Sans Mono", monospace; }
  #log dt { font-weight: bold; }
  #log dd { margin: 0; min-height: 18px; }
`;

const SCRIPT = `
  const report = (name) => (props) => {
    const { event, lineElement, numberElement, tokenElement, type, ...data } = props;
    document.querySelector("#" + name).textContent = JSON.stringify(data, null, 1).replaceAll(/\\n */g, " ");
  };
  LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
    onLineClick: report("onLineClick"),
    onTokenClick: report("onTokenClick"),
    onTokenEnter: report("onTokenEnter"),
  });
`;

const EVENTS = ["onTokenEnter", "onTokenClick", "onLineClick"];

export async function lineAndTokenEvents(browser: Browser, path: string): Promise<number> {
  const scene = {
    title: "Events of lines and tokens",
    note: "attach() with three callbacks, which print what they get below the diff.",
    body: `${await renderDiff(retryDiff())}<dl id="log">${EVENTS.map((name) => `<dt>${name}</dt><dd id="${name}"></dd>`).join("")}</dl>`,
    css: CSS,
    script: SCRIPT,
    height: 540,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    const token = (text: string): ReturnType<typeof page.locator> =>
      page.locator('[class^="ldf-t-"]', { hasText: text }).first();
    await recorder.moveTo(token("sleep"));
    await recorder.hold(900);
    await recorder.click();
    await recorder.moveTo(token("Error"));
    await recorder.hold(900);
    await recorder.moveTo(page.locator(".ldf-removed > .ldf-number").nth(1));
    await recorder.click();
  });
}
