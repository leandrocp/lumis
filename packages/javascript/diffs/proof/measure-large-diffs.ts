/**
 * Measures the two large diffs that proof 12 shows and writes the numbers to
 * `12-large-diffs.json`. Takes the path of a clone of microsoft/TypeScript with
 * the tags v5.4.5, v5.7.3 and v5.8.3.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { parsePatch, renderDiff } from "../src/index.js";
import { copy } from "./11-copy.js";
import type { LargeDiff, Measurement } from "./12-large-diffs.js";
import { DIFF_CSS } from "./page.js";

const DIFFS = [
  { from: "v5.7.3", to: "v5.8.3", paths: ["src/"] },
  { from: "v5.4.5", to: "v5.8.3", paths: ["src/compiler", "src/services"] },
] as const;
const RUNS = 5;
const PORT = 4179;
const LAST_LINE = "the last line of the last file";

const [clone] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

function git(...args: readonly string[]): string {
  return execFileSync("git", ["-C", clone ?? ".", ...args], {
    encoding: "utf8",
    maxBuffer: 2 ** 30,
  });
}

function median(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

/** Milliseconds from the start of the page until the browser has drawn all it will draw. */
async function finish(page: Page): Promise<number> {
  return page.evaluate<number>(
    "new Promise((done) => requestAnimationFrame(() => setTimeout(() => done(performance.now()))))",
  );
}

async function measure(browser: Browser, path: string): Promise<Measurement> {
  const paints: number[] = [];
  const finishes: number[] = [];
  const open = async (): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.goto(`http://localhost:${PORT}${path}`);
    finishes.push(await finish(page));
    return page;
  };
  for (let run = 0; run < RUNS; run++) {
    const page = await open();
    paints.push(
      await page.evaluate<number>(
        "performance.getEntriesByName('first-contentful-paint')[0].startTime",
      ),
    );
    await page.close();
  }

  const page = await open();
  const height = await page.evaluate<number>("document.documentElement.scrollHeight");
  const isFound = await page.evaluate<boolean>(
    `window.find(${JSON.stringify(LAST_LINE)}) && scrollY + innerHeight > document.documentElement.scrollHeight - 100`,
  );
  await page.keyboard.press("ControlOrMeta+A");
  const selected = await page.evaluate<number>("getSelection().toString().split('\\n').length");
  await page.close();
  const copied = await copy(browser, pages.get(path) ?? "");
  return {
    firstPaint: Math.round(median(paints)),
    finished: Math.round(median(finishes)),
    height,
    isFound,
    selected,
    copied: copied?.lines ?? null,
  };
}

const pages = new Map<string, string>();
const server = createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(pages.get(request.url ?? ""));
}).listen(PORT);
// Scroll bars take up height on most desktops, and a headless browser leaves them out.
const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
try {
  const results: LargeDiff[] = [];
  for (const { from, to, paths } of DIFFS) {
    const range = [from, to, "--", ...paths];
    const patch = git("diff", ...range);
    const files = parsePatch(patch);
    const html = await renderDiff(files, {
      loadDiffFiles: async ({ name, prevName = name }) => ({
        oldFile: { name: prevName, contents: git("show", `${from}:${prevName}`) },
        newFile: { name, contents: git("show", `${to}:${name}`) },
      }),
    });
    const last = html.lastIndexOf("\n</span>");
    const body = `${html.slice(0, last)} ${LAST_LINE}${html.slice(last)}`;
    const page = (css: string): string =>
      `<!doctype html><meta charset="utf-8"><style>${DIFF_CSS}${css}</style>${body}`;
    pages.set("/auto", page(""));
    pages.set("/visible", page(".lumis-diffs-file { content-visibility: visible }"));
    results.push({
      command: `git diff ${range.join(" ")}`,
      lines: patch.trimEnd().split("\n").length,
      files: files.length,
      megabytes: Math.round(html.length / 1e5) / 10,
      auto: await measure(browser, "/auto"),
      visible: await measure(browser, "/visible"),
    });
    console.log(results.at(-1));
  }
  writeFileSync("proof/12-large-diffs.json", `${JSON.stringify(results, null, 2)}\n`);
} finally {
  await browser.close();
  server.close();
}
