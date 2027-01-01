/**
 * Copies the large diffs of proof 24 with and without `attach` and writes the
 * numbers to `24-copy.json`. Takes the path of a clone of microsoft/TypeScript
 * with the tags v5.4.5, v5.7.3 and v5.8.3.
 */
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import type { Browser } from "@playwright/test";
import { copy } from "./11-copy.js";
import type { LargeCopy } from "./24-copy.js";
import { DIFF_CSS } from "./page.js";
import { SCRIPT } from "./recording.js";
import { LARGE_DIFFS, renderTypeScript } from "./typescript.js";

const [clone] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

const ATTACH = `<script>${SCRIPT};LumisDiffs.attach(document.querySelector(".lumis-diffs"), {})</script>`;

/** The lines a copy has to hold: the bar of each file and its code, without numbers and signs. */
async function expectedLines(browser: Browser, html: string): Promise<string[]> {
  const page = await browser.newPage();
  await page.setContent(html);
  const text = await page.evaluate<string>(
    `[...document.querySelectorAll(".ldf-header > *, .ldf-row:not(.ldf-hunk, .ldf-note) > .ldf-code")]
      .map((part) => part.textContent.replace(/\\n$/u, "")).join("\\n")`,
  );
  await page.close();
  return text.split("\n").filter((line) => line !== "");
}

/** Runs something in a browser of its own, so no page has the memory of another. */
async function withBrowser<T>(run: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    return await run(browser);
  } finally {
    await browser.close();
  }
}

const results: LargeCopy[] = [];
for (const diff of LARGE_DIFFS) {
  const { command, lines, html } = await renderTypeScript(clone, diff);
  const wanted = await withBrowser((browser) => expectedLines(browser, html));
  for (const isAttached of [false, true]) {
    const page = `<!doctype html><meta charset="utf-8"><style>${DIFF_CSS}</style>${html}`;
    const copied = await withBrowser((browser) =>
      copy(browser, isAttached ? `${page}${ATTACH}` : page),
    );
    // The browser adds a blank line between files.
    const text = copied?.text.split("\n").filter((line) => line !== "") ?? [];
    results.push({
      command,
      lines,
      isAttached,
      copied:
        copied == null
          ? null
          : {
              lines: copied.lines,
              differences: wanted.filter((line, index) => line !== text[index]).length,
              megabytes: Math.round(copied.megabytes * 10) / 10,
              ms: copied.ms,
            },
    });
    console.log(results.at(-1));
  }
}
writeFileSync("proof/24-copy.json", `${JSON.stringify(results, null, 2)}\n`);
