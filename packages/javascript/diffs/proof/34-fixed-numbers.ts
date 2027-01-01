import { renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

const CSS = `
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
  .narrow { width: 900px; }
  .dark { color-scheme: dark; }
`;

/** Scrolls the code of the right pictures, and marks a row of each kind as `attach` marks a selected one. */
const SCRIPT = `
  for (const rows of document.querySelectorAll(".ldf-lines")) {
    for (const kind of ["context", "removed", "added"]) {
      rows.querySelector(".ldf-" + kind)?.classList.add("ldf-selected");
    }
  }
  requestAnimationFrame(() => {
    for (const code of document.querySelectorAll(".scrolled .ldf-scroll")) code.scrollLeft = 90;
  });
`;

async function pair(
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
  return `<h2>${title}</h2><div class="pair ${classes}"><div>${html}</div><div class="scrolled">${html}</div></div>`;
}

export async function fixedNumbers(): Promise<string> {
  return proofPage(
    "Line numbers stay while the code scrolls sideways",
    "Each diff twice: at the start on the left, and with the code scrolled by 90 pixels on the right. Three rows are selected.",
    `<style>${DIFF_CSS}${CSS}</style>
     ${await pair("Unified", {})}
     ${await pair("Unified without line numbers, dark", { disableLineNumbers: true }, "narrow dark")}
     ${await pair("Split, where each half scrolls", { diffStyle: "split" }, "")}
     <script>${SCRIPT}</script>`,
  );
}
