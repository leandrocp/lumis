import type { Browser } from "@playwright/test";
import { diffFiles, renderDiff, summarize, summaryToMarkdown } from "../src/index.js";
import { DIFF_CSS, pre, proofPage } from "./page.js";
import { record } from "./recording.js";

const BEFORE = `/**
 * Runs a task up to three times.
 * Throws when every try fails.
 */
export async function retry(task: Task): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (await task()) return;
    await sleep(100);
  }
  throw new Error("gave up");
}

// Resolves after some seconds.
function sleep(time: number): Promise<void> {
  return new Promise((done) => setTimeout(done, time));
}
`;
const AFTER = BEFORE.replace("up to three", "up to five")
  .replace("<= 3", "<= 5")
  .replace("some seconds", "some milliseconds");

const FILE = diffFiles(
  { name: "src/retry.ts", contents: BEFORE },
  { name: "src/retry.ts", contents: AFTER },
);

const STYLE = ".lumis-diffs { font-size: 11px; } pre { margin-top: 16px; }";

/** Alt on a line of a comment, and then on a line of a function. */
export async function selectedComments(browser: Browser, path: string): Promise<number> {
  const scene = {
    title: "Alt selects a definition with its comment",
    note: "attach() with enableLineSelection. The first click with Alt is on a comment, the second one on code.",
    body: `${await renderDiff(FILE, { disableFileHeader: true })}<div id="log"></div>`,
    css: `#log { min-height: 20px; margin: 16px 0 0; font: 12px/1.5 ui-monospace, "DejaVu Sans Mono", monospace; }`,
    script: `
      const log = document.querySelector("#log");
      LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
        enableLineSelection: true,
        onLineSelected: (range) => { log.textContent = JSON.stringify(range); },
      });
    `,
    height: 600,
  };
  return record(browser, path, scene, async (recorder) => {
    const number = (text: string): ReturnType<typeof recorder.page.locator> =>
      recorder.page.locator(".ldf-row", { hasText: text }).locator(".ldf-number").last();
    await recorder.moveTo(number("some milliseconds"));
    await recorder.click("Alt");
    await recorder.hold(900);
    await recorder.moveTo(number("await sleep"));
    await recorder.click("Alt");
    await recorder.hold(900);
  });
}

export async function foldedComments(): Promise<string> {
  const folds = [{ path: ["retry"], label: "retry" }];
  return proofPage(
    "A fold closes the comment with the definition",
    "One fold with the path retry, closed, opened and in split view. The comment of sleep stays outside.",
    `<style>${DIFF_CSS}${STYLE}</style>${await renderDiff(FILE, { folds })}
     <h2>Opened</h2>${(await renderDiff(FILE, { folds })).replace("<details", "<details open")}
     <h2>Split view</h2>${await renderDiff(FILE, { folds, diffStyle: "split" })}`,
  );
}

export async function countedComments(): Promise<string> {
  return proofPage(
    "summarize counts a comment for its definition",
    "Only the comment of sleep changes. Both of its lines count for the function, and no other lines are left.",
    `<style>${DIFF_CSS}${STYLE}</style>${await renderDiff(FILE)}${pre(summaryToMarkdown(await summarize(FILE)))}`,
  );
}
