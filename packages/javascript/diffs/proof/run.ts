/** Renders the proof pictures: all of them, or the ones whose names start with an argument. */
import { chromium } from "@playwright/test";
import { check } from "./01-check.js";
import { parsedPatches } from "./02-parse-patch.js";
import { diffedFiles } from "./03-diff-files.js";
import { highlightedLines } from "./04-highlight-lines.js";

const STEPS: Readonly<Record<string, () => string | Promise<string>>> = {
  "01-check": check,
  "02-parse-patch": parsedPatches,
  "03-diff-files": diffedFiles,
  "04-highlight-lines": highlightedLines,
};

const wanted = process.argv.slice(2);
const names = Object.keys(STEPS).filter(
  (name) => wanted.length === 0 || wanted.some((prefix) => name.startsWith(prefix)),
);
if (names.length === 0) throw new Error(`No proof step starts with ${wanted.join(" or ")}`);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1480, height: 600 },
    deviceScaleFactor: 2,
  });
  for (const name of names) {
    const html = await STEPS[name]?.();
    if (html == null) continue;
    await page.setContent(html);
    await page.screenshot({ path: `proof/${name}.png`, fullPage: true });
    console.log(`proof/${name}.png`);
  }
} finally {
  await browser.close();
}
