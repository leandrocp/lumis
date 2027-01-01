import { chromium } from "@playwright/test";
import type { Browser } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

const MIN_ROWS = 11_000;
const ORIGIN = "http://localhost/";

/** What the package did to every element before. */
const RESET_ALL = '.lumis-diffs, [class^="ldf-"] { all: revert; }';

/** Lines of code in a diff, which are the ones a copy has to hold. */
function codeLines(files: readonly FileDiffMetadata[]): number {
  let lines = 0;
  for (const content of files.flatMap((file) => file.hunks).flatMap((hunk) => hunk.hunkContent)) {
    lines += content.type === "context" ? content.lines : content.deletions + content.additions;
  }
  return lines;
}

/** What a copy left in the clipboard. */
export interface Copied {
  text: string;
  lines: number;
  /** Size of the HTML beside the text, or 0 when there is none. */
  megabytes: number;
  /** Milliseconds from the key press until the page could go on. */
  ms: number;
}

/** Selects and copies a whole page. Returns nothing when that crashes the tab. */
export async function copy(browser: Browser, body: string): Promise<Copied | null> {
  const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  let hasCrashed = false;
  page.on("crash", () => {
    hasCrashed = true;
  });
  // Only a secure origin may read the clipboard.
  await page.route(ORIGIN, (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body }),
  );
  await page.goto(ORIGIN);
  try {
    await page.keyboard.press("ControlOrMeta+A");
    const start = performance.now();
    await page.keyboard.press("ControlOrMeta+C");
    await page.evaluate("0");
    const ms = Math.round(performance.now() - start);
    const text = await page.evaluate<string>("navigator.clipboard.readText()");
    const length = await page.evaluate<number>(
      "navigator.clipboard.read().then(([item]) => item.types.includes('text/html') ? item.getType('text/html').then((html) => html.size) : 0)",
    );
    const lines = text.replace(/\n$/u, "").split("\n").length;
    return { text, lines, megabytes: length / 1e6, ms };
  } catch (error) {
    if (hasCrashed) return null;
    throw error;
  } finally {
    await page.close();
  }
}

export async function copied(): Promise<string> {
  const files = commitDiffs();
  const times = Math.ceil(MIN_ROWS / codeLines(files));
  const html = (await renderDiff(files, { disableFileHeader: true })).repeat(times);
  const expected = codeLines(files) * times;

  const browser = await chromium.launch();
  const rows: string[][] = [];
  try {
    for (const [name, css] of [
      ["buildDiffCss", DIFF_CSS],
      ["buildDiffCss with all: revert", `${RESET_ALL}\n${DIFF_CSS}`],
    ] as const) {
      const result = await copy(browser, `<!doctype html><style>${css}</style>${html}`);
      if (css === DIFF_CSS && result?.lines !== expected) {
        throw new Error(`The copy holds ${result?.lines ?? 0} of ${expected} lines`);
      }
      rows.push([
        name,
        String(expected),
        result == null ? "none, the tab crashed" : String(result.lines),
        result == null ? "" : `${result.megabytes.toFixed(1)} MB`,
      ]);
    }
  } finally {
    await browser.close();
  }
  return proofPage(
    "A large diff can be copied",
    "Select all and copy in Chromium. The files of Lumis commit 605f3b65d, repeated.",
    table(
      ["CSS", "Lines of code on the page", "Lines in the clipboard", "HTML in the clipboard"],
      rows,
    ),
  );
}
