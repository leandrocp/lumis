/** Renders the proof pictures and recordings: all of them, or the ones whose names start with an argument. */
import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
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
import { largeDiffs } from "./12-large-diffs.js";
import { serverCost } from "./12-server-cost.js";
import { spokenRows } from "./13-screen-reader.js";
import { fileLines } from "./14-file-lines.js";
import { timeLimit } from "./15-time-limit.js";
import { htmlSize } from "./16-html-size.js";
import { annotatedRanges } from "./17-annotations.js";
import { foldedLines } from "./18-folds.js";
import { expandedLines } from "./19-expand-unchanged.js";
import { commentRows } from "./20-comments.js";
import { lineAndTokenEvents } from "./21-events.js";
import { selectedLines } from "./22-selection.js";
import { rangeMessages } from "./23-messages.js";
import { plainText } from "./24-copy.js";
import { copySwitch } from "./25-copy-switch.js";
import { reactComments } from "./26-react.js";
import { browsers } from "./27-browsers.js";
import { demoPage } from "./28-demo.js";
import { parsedHistory } from "./29-history.js";
import { examples, reviewAgent } from "./30-examples.js";
import { frameworkComments } from "./31-vue-svelte.js";
import { installedPackage } from "./32-package.js";
import { touchInput } from "./33-touch.js";
import { fixedNumbers } from "./34-fixed-numbers.js";
import { messagePlace } from "./35-message-place.js";
import { scrolledClosedRows } from "./36-closed-rows.js";
import { noBackground } from "./37-no-background.js";
import { rightToLeft } from "./38-right-to-left.js";
import { keptFocus } from "./39-focus.js";
import { untrustedText } from "./40-untrusted-text.js";
import { controlCharacters } from "./41-control-characters.js";
import { controlNotice } from "./42-control-notice.js";
import { directionMarks } from "./44-direction-marks.js";
import { tokenOrder } from "./45-token-order.js";
import { symbolPaths, symbolTable } from "./46-symbols.js";
import { noSymbols } from "./47-no-symbols.js";
import { summarized, summaryData } from "./48-summarize.js";
import { pathAnnotations, pathFolds } from "./49-paths.js";
import { pierreAnnotations } from "./51-pierre.js";
import { selectedDefinitions } from "./52-select-definition.js";
import { receivers } from "./54-receiver.js";
import { countedComments, foldedComments, selectedComments } from "./55-comments.js";
import { exunit } from "./58-exunit.js";
import { newLanguage } from "./59-new-language.js";
import { longFile } from "./60-long-file.js";
import { fileLanguages } from "./61-file-language.js";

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
  "12-large-diffs": largeDiffs,
  "12-server-cost": serverCost,
  "13-screen-reader": spokenRows,
  "14-file-lines": fileLines,
  "15-time-limit": timeLimit,
  "16-html-size": htmlSize,
  "17-annotations": annotatedRanges,
  "18-folds": foldedLines,
  "19-expand-unchanged": expandedLines,
  "27-browsers": browsers,
  "29-history": parsedHistory,
  "30-examples": examples,
  "32-package": installedPackage,
  "34-fixed-numbers": fixedNumbers,
  "36-closed-rows": scrolledClosedRows,
  "37-no-background": noBackground,
  "38-right-to-left": rightToLeft,
  "40-untrusted-text": untrustedText,
  "41-control-characters": controlCharacters,
  "42-control-notice": controlNotice,
  "44-direction-marks": directionMarks,
  "45-token-order": tokenOrder,
  "46-symbols": symbolPaths,
  "46-symbols-table": symbolTable,
  "47-no-symbols": noSymbols,
  "48-summarize": summarized,
  "48-summarize-json": summaryData,
  "49-path-annotations": pathAnnotations,
  "50-path-folds": pathFolds,
  "51-pierre": pierreAnnotations,
  "53-review-agent": reviewAgent,
  "54-receiver": receivers,
  "56-fold-comment": foldedComments,
  "57-summarize-comment": countedComments,
  "58-exunit": exunit,
  "59-new-language": newLanguage,
  "60-long-file": longFile,
  "61-file-language": fileLanguages,
};

/** Steps that need a moving mouse. Each writes a GIF and returns its size in bytes. */
const RECORDINGS: Readonly<Record<string, (browser: Browser, path: string) => Promise<number>>> = {
  "20-comments": commentRows,
  "21-events": lineAndTokenEvents,
  "22-selection": selectedLines,
  "23-messages": rangeMessages,
  "24-copy": plainText,
  "25-copy-switch": copySwitch,
  "26-react": reactComments,
  "28-demo": demoPage,
  "31-vue-svelte": frameworkComments,
  "33-touch": touchInput,
  "35-message-place": messagePlace,
  "39-focus": keptFocus,
  "52-select-definition": selectedDefinitions,
  "55-select-comment": selectedComments,
};

/** The branch keeps every version of every picture, so each one stays small. */
const MAX_KB = 300;

function checkSize(path: string, bytes: number): void {
  const size = Math.ceil(bytes / 1000);
  console.log(`${path} ${size} KB`);
  if (size > MAX_KB) throw new Error(`${path} is over ${MAX_KB} KB. Show less`);
}

/** Makes the window as high as the page and waits until the browser has drawn it. */
async function fitWindow(page: Page): Promise<void> {
  const height = await page.evaluate<number>(
    "Math.ceil(document.body.getBoundingClientRect().bottom)",
  );
  await page.setViewportSize({ width: 1200, height });
  await page.evaluate(
    "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
  );
}

const wanted = process.argv.slice(2);
const names = [...Object.keys(STEPS), ...Object.keys(RECORDINGS)].filter(
  (name) => wanted.length === 0 || wanted.some((prefix) => name.startsWith(prefix)),
);
if (names.length === 0) throw new Error(`No proof step starts with ${wanted.join(" or ")}`);

const browser = await chromium.launch();
try {
  for (const name of names) {
    const recording = RECORDINGS[name];
    if (recording != null) {
      const path = `proof/${name}.gif`;
      checkSize(path, await recording(browser, path));
    }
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
    // The browser does not draw a file outside the window, and a full-page picture leaves it
    // blank. Once the files are drawn, their real heights replace the estimates.
    await fitWindow(page);
    await fitWindow(page);
    const picture = await page.screenshot({ path: `proof/${name}.png`, fullPage: true });
    await page.close();
    checkSize(`proof/${name}.png`, picture.length);
  }
} finally {
  await browser.close();
}
