import { renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

/** Lays out {@link pair}. */
export const PAIR_CSS = `
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
  .narrow { width: 900px; }
  .dark { color-scheme: dark; }
`;

/** Scrolls the code of the pictures on the right. */
export const SCROLL_SCRIPT = `
  requestAnimationFrame(() => {
    for (const code of document.querySelectorAll(".scrolled .ldf-scroll")) code.scrollLeft = 90;
  });
`;

/** Marks a row of each kind as `attach` marks a selected one. */
const SELECT_SCRIPT = `
  for (const rows of document.querySelectorAll(".ldf-lines")) {
    for (const kind of ["context", "removed", "added"]) {
      rows.querySelector(".ldf-" + kind)?.classList.add("ldf-selected");
    }
  }
`;

/** The same diff twice, and the second one scrolled. */
export function pair(title: string, html: string, classes = "narrow"): string {
  return `<h2>${title}</h2><div class="pair ${classes}"><div>${html}</div><div class="scrolled">${html}</div></div>`;
}

async function hunkPair(
  title: string,
  options: RenderDiffOptions,
  classes = "narrow",
): Promise<string> {
  const file = commitDiffs().find(({ name }) => name === NAME);
  if (file == null) throw new Error(`The commit does not change ${NAME}`);
  const html = await renderDiff(
    { ...file, hunks: file.hunks.slice(1) },
    { ...options, disableFileHeader: true },
  );
  return pair(title, html, classes);
}

export async function fixedNumbers(): Promise<string> {
  return proofPage(
    "Line numbers stay while the code scrolls sideways",
    "Each diff twice: at the start on the left, and with the code scrolled by 90 pixels on the right. Three rows are selected.",
    `<style>${DIFF_CSS}${PAIR_CSS}</style>
     ${await hunkPair("Unified", {})}
     ${await hunkPair("Unified without line numbers, dark", { disableLineNumbers: true }, "narrow dark")}
     ${await hunkPair("Split, where each half scrolls", { diffStyle: "split" }, "")}
     <script>${SELECT_SCRIPT}${SCROLL_SCRIPT}</script>`,
  );
}
