import { diffFiles, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { SCROLL_SCRIPT } from "./34-fixed-numbers.js";
import { DIFF_CSS, proofPage } from "./page.js";

const BEFORE = `import { read } from "./read";

// Reads the greeting
export const greeting = read("greeting");
export const farewell = read("farewell");
export const thanks = read("thanks");
`;

const AFTER = `import { read } from "./read";

// Reads the greeting: שלום
export const greeting = read("greeting", { language: "he", fallback: "שלום" });
export const farewell = read("farewell");
export const thanks = read("thanks");
`;

const CSS = `
  .pages { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
  .pages > div { padding: 12px; border: 1px solid #d0d7de; }
  .pages p { margin: 0 0 8px; }
`;

const PAGES = [
  ["ltr", "A page that reads from left to right."],
  ["rtl", "דף שנקרא מימין לשמאל."],
] as const;

async function pages(title: string, options: RenderDiffOptions, classes = ""): Promise<string> {
  const file = diffFiles(
    { name: "src/ברכות.ts", contents: BEFORE },
    { name: "src/تحيات/index.ts", contents: AFTER },
  );
  const html = await renderDiff(file, {
    ...options,
    folds: [{ side: "additions", lines: [5, 6], label: "ברכות נוספות" }],
  });
  const body = PAGES.map(
    ([direction, text]) => `<div dir="${direction}"><p>${text}</p>${html}</div>`,
  ).join("");
  return `<h2>${title}</h2><div class="pages ${classes}">${body}</div>`;
}

export async function rightToLeft(): Promise<string> {
  return proofPage(
    "The same diff in a right-to-left page",
    "On the right, the page has dir=rtl. The file moved from a Hebrew to an Arabic name, and the fold has a Hebrew label.",
    `<style>${DIFF_CSS}${CSS}</style>
     ${await pages("Unified", {})}
     ${await pages("Unified, scrolled by 90 pixels", {}, "scrolled")}
     ${await pages("Split", { diffStyle: "split" })}
     <script>${SCROLL_SCRIPT}</script>`,
  );
}
