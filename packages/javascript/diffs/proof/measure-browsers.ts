/**
 * Uses a diff in three browsers with real mouse and key events and writes what
 * happened to `27-browsers.json`. Takes the path of a clone of
 * microsoft/TypeScript with the tags v5.4.5, v5.7.3 and v5.8.3. Find needs a window, so
 * run it under `xvfb-run` with `xdotool` and a window manager.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, firefox, webkit } from "@playwright/test";
import type { Browser, BrowserType, Page } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import type { BrowserResult, DrawnDiff } from "./27-browsers.js";
import { DIFF_CSS } from "./page.js";
import { SCRIPT } from "./recording.js";
import { LARGE_DIFFS, renderTypeScript } from "./typescript.js";

const RUNS = 5;
const PORT = 4180;

const [clone] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

function pageOf(body: string, css = ""): string {
  return `<!doctype html><meta charset="utf-8"><title>Diff</title><style>${DIFF_CSS}${css}</style>${body}`;
}

const small = await renderDiff(retryDiff(), {
  annotations: [
    {
      side: "additions",
      start: { line: 4, column: 4 },
      end: { line: 4, column: 9 },
      message: "Cannot find name 'sleep'.",
    },
  ],
});
const folded = await renderDiff(retryDiff(), {
  folds: [
    { side: "additions", lines: [1, 1], label: "first" },
    { side: "additions", lines: [6, 7], label: "rest" },
  ],
});
const pages = new Map([
  ["/small", pageOf(small)],
  ["/folded", pageOf(`${folded}<p>Below</p>`)],
]);
const sizes: number[] = [];
for (const diff of LARGE_DIFFS) {
  const { lines, html } = await renderTypeScript(clone, diff);
  sizes.push(lines);
  pages.set(`/auto/${lines}`, pageOf(html));
  pages.set(`/visible/${lines}`, pageOf(html, ".ldf-file { content-visibility: visible }"));
}

/** A page with `attach` that keeps what the callback and the clipboard got. */
async function interactive(page: Page): Promise<void> {
  await page.goto(`http://localhost:${PORT}/small`);
  await page.addScriptTag({ content: SCRIPT });
  await page.evaluate(`
    window.ranges = [];
    window.clipboard = [];
    LumisDiffs.attach(document.querySelector(".lumis-diffs"), {
      enableLineSelection: true,
      onLineSelected: (_range, all) => { ranges = all.map(({ side, start, end }) => [side, start, end].join(" ")); },
    });
    document.addEventListener("copy", ({ clipboardData }) => { clipboard = [clipboardData.types.join(), clipboardData.getData("text/plain")]; });
  `);
}

async function ranges(page: Page): Promise<string> {
  return page.evaluate<string>("ranges.join(', ') || 'nothing'");
}

/** Clicks line 2, extends to line 4 with Shift and adds line 7 with Ctrl. */
async function selectWithMouse(page: Page): Promise<string> {
  const number = (row: number): ReturnType<typeof page.locator> =>
    page.locator(".ldf-row:not(.ldf-hunk)").nth(row).locator(".ldf-number").last();
  await number(4).click();
  await number(6).click({ modifiers: ["Shift"] });
  await number(10).click({ modifiers: ["ControlOrMeta"] });
  const marked = await page.evaluate<string>("getSelection().toString().trim()");
  return marked === "" ? ranges(page) : `${await ranges(page)}, and the text ${marked}`;
}

/** Goes to the first number with Tab, down two lines, selects, and extends by one. */
async function selectWithKeys(page: Page): Promise<string> {
  await page.evaluate("document.body.tabIndex = -1; document.body.focus()");
  for (const key of ["Tab", "ArrowDown", "ArrowDown", "Enter", "Shift+ArrowDown"]) {
    await page.keyboard.press(key);
  }
  const selected = await ranges(page);
  await page.keyboard.press("Escape");
  return `${selected}, then ${await ranges(page)}`;
}

async function copyLines(page: Page): Promise<string> {
  await page.evaluate("getSelection().selectAllChildren(document.querySelector('.ldf-added'))");
  await page.keyboard.press("ControlOrMeta+C");
  return page.evaluate<string>("clipboard.map((text) => text.trim()).join(': ')");
}

/** Shows a message with the mouse, and says what is on top in its middle. */
async function showMessage(page: Page): Promise<string> {
  await page.locator(".ldf-range").hover();
  return page.evaluate<string>(`(() => {
    const box = document.querySelector(".ldf-message:popover-open");
    if (box == null) return "no open popover";
    const { x, y, width, height } = box.getBoundingClientRect();
    const isOnTop = document.elementFromPoint(x + width / 2, y + height / 2) === box;
    return (isOnTop ? "on top: " : "covered: ") + box.textContent;
  })()`);
}

async function colors(page: Page): Promise<string> {
  const read = async (scheme: string): Promise<string> =>
    page.evaluate<string>(
      `document.documentElement.style.colorScheme = "${scheme}"; getComputedStyle(document.querySelector(".ldf-file")).backgroundColor`,
    );
  return `${await read("light")} and ${await read("dark")}`;
}

/** Opens a large diff in a page of its own, so that the memory of the last one is free. */
async function draw(browser: Browser, path: string): Promise<{ ms: number; selected: number }> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.goto(`http://localhost:${PORT}${path}`);
  const ms = await page.evaluate<number>(
    "new Promise((done) => requestAnimationFrame(() => setTimeout(() => done(performance.now()))))",
  );
  await page.keyboard.press("ControlOrMeta+A");
  const selected = await page.evaluate<number>("getSelection().toString().split('\\n').length");
  await page.close();
  return { ms, selected };
}

async function median(browser: Browser, path: string): Promise<{ ms: number; selected: number }> {
  const runs = [];
  for (let run = 0; run < RUNS; run++) runs.push(await draw(browser, path));
  const middle = runs.toSorted((a, b) => a.ms - b.ms)[Math.floor(RUNS / 2)];
  if (middle == null) throw new Error("No runs");
  return { ms: Math.round(middle.ms), selected: middle.selected };
}

async function largeDiffs(browser: Browser): Promise<DrawnDiff[]> {
  const drawn: DrawnDiff[] = [];
  for (const lines of sizes) {
    const visible = await median(browser, `/visible/${lines}`);
    const auto = await median(browser, `/auto/${lines}`);
    drawn.push({ lines, auto: auto.ms, visible: visible.ms, selected: auto.selected });
  }
  return drawn;
}

async function press(...keys: readonly string[]): Promise<void> {
  await sleep(700);
  execFileSync("xdotool", keys);
}

/** Searches with the find bar of the browser, and says which folds are open then. */
async function find(type: BrowserType): Promise<string> {
  const browser = await type.launch({ headless: false });
  const page = await browser.newPage({ viewport: null });
  await page.goto(`http://localhost:${PORT}/folded`);
  await page.getByText("Below").click();
  await press("key", "ctrl+f");
  await press("type", "gave up after");
  await press("key", "Return");
  await sleep(700);
  const folds = await page.evaluate<string>(
    "[...document.querySelectorAll('details')].map(({ open }) => open ? 'open' : 'closed').join(', ')",
  );
  await browser.close();
  return folds;
}

async function measure(type: BrowserType): Promise<BrowserResult> {
  const browser = await type.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await interactive(page);
  const mouse = await selectWithMouse(page);
  await interactive(page);
  const keys = await selectWithKeys(page);
  const result = {
    browser: `${type.name()} ${browser.version()}`,
    mouse,
    keys,
    copy: await copyLines(page),
    message: await showMessage(page),
    colors: await colors(page),
    find: await find(type),
    large: await largeDiffs(browser),
  };
  await browser.close();
  return result;
}

const server = createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(pages.get(request.url ?? ""));
}).listen(PORT);
try {
  const results: BrowserResult[] = [];
  for (const type of [chromium, firefox, webkit]) {
    results.push(await measure(type));
    console.log(results.at(-1));
  }
  writeFileSync("proof/27-browsers.json", `${JSON.stringify(results, null, 2)}\n`);
} finally {
  server.close();
}
