/** Renders the proof pictures: all of them, or the ones whose names start with an argument. */
import { chromium } from "@playwright/test";
import { check } from "./01-check.js";
import { parsedPatches } from "./02-parse-patch.js";
import { diffedFiles } from "./03-diff-files.js";
import { highlightedLines } from "./04-highlight-lines.js";
import { HUNKS, LONG_LINES, renderedDiff } from "./05-render-diff.js";
import { pierreData } from "./06-pierre-data.js";
import { changedWords } from "./07-changed-words.js";
import { splitView } from "./08-split-view.js";
import { renderedFile } from "./09-render-file.js";
import { patchOnly } from "./10-patch-only.js";
import { copied } from "./11-copy.js";

const STEPS: Readonly<Record<string, () => string | Promise<string>>> = {
  "01-check": check,
  "02-parse-patch": parsedPatches,
  "03-diff-files": diffedFiles,
  "04-highlight-lines": highlightedLines,
  "05-render-diff-light": () => renderedDiff("light", HUNKS),
  "05-render-diff-dark": () => renderedDiff("dark", HUNKS),
  "05-render-diff-options": () =>
    renderedDiff("light", LONG_LINES, {
      disableFileHeader: true,
      disableLineNumbers: true,
      overflow: "wrap",
    }),
  "06-pierre-data": pierreData,
  "07-changed-words": changedWords,
  "08-split-view": splitView,
  "09-render-file": renderedFile,
  "10-patch-only": patchOnly,
  "11-copy": copied,
};

/** The branch keeps every version of every picture, so each one stays small. */
const MAX_KB = 300;

const wanted = process.argv.slice(2);
const names = Object.keys(STEPS).filter(
  (name) => wanted.length === 0 || wanted.some((prefix) => name.startsWith(prefix)),
);
if (names.length === 0) throw new Error(`No proof step starts with ${wanted.join(" or ")}`);

const browser = await chromium.launch();
try {
  for (const name of names) {
    const html = await STEPS[name]?.();
    if (html == null) continue;
    // A page keeps its security policy when it gets new content, so each step has its own.
    const page = await browser.newPage({
      viewport: { width: 1200, height: 100 },
      deviceScaleFactor: 2,
    });
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setContent(html);
    if (errors.length > 0) throw new Error(`${name}: ${errors.join("\n")}`);
    const picture = await page.screenshot({ path: `proof/${name}.png`, fullPage: true });
    await page.close();
    const size = Math.ceil(picture.length / 1000);
    console.log(`proof/${name}.png ${size} KB`);
    if (size > MAX_KB) throw new Error(`proof/${name}.png is over ${MAX_KB} KB. Show less`);
  }
} finally {
  await browser.close();
}
