/** Renders the proof pictures: all of them, or the ones whose names start with an argument. */
import { chromium } from "@playwright/test";
import { check } from "./01-check.js";
import { parsedPatches } from "./02-parse-patch.js";
import { diffedFiles } from "./03-diff-files.js";
import { highlightedLines } from "./04-highlight-lines.js";
import { renderedDiff } from "./05-render-diff.js";
import { pierreData } from "./06-pierre-data.js";

const STEPS: Readonly<Record<string, () => string | Promise<string>>> = {
  "01-check": check,
  "02-parse-patch": parsedPatches,
  "03-diff-files": diffedFiles,
  "04-highlight-lines": highlightedLines,
  "05-render-diff-light": () => renderedDiff("light"),
  "05-render-diff-dark": () => renderedDiff("dark"),
  "05-render-diff-options": () =>
    renderedDiff("light", { disableFileHeader: true, disableLineNumbers: true, overflow: "wrap" }),
  "06-pierre-data": pierreData,
};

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
      viewport: { width: 1480, height: 600 },
      deviceScaleFactor: 2,
    });
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setContent(html);
    if (errors.length > 0) throw new Error(`${name}: ${errors.join("\n")}`);
    await page.screenshot({ path: `proof/${name}.png`, fullPage: true });
    await page.close();
    console.log(`proof/${name}.png`);
  }
} finally {
  await browser.close();
}
