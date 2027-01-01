import neosolarized from "@lumis-sh/themes/neosolarized";
import { buildDiffCss, renderDiff } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { pair, PAIR_CSS, SCROLL_SCRIPT } from "./34-fixed-numbers.js";
import { proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

const CSS = `
  .own .lumis-diffs { --lumis-diffs-bg: #002b36; }
`;

export async function noBackground(): Promise<string> {
  const file = commitDiffs().find(({ name }) => name === NAME);
  if (file == null) throw new Error(`The commit does not change ${NAME}`);
  const html = await renderDiff(
    { ...file, hunks: file.hunks.slice(1) },
    { disableFileHeader: true },
  );
  return proofPage(
    "A theme without a background color",
    "The theme neosolarized. On the right, the code is scrolled by 90 pixels.",
    `<style>${buildDiffCss({ light: neosolarized, dark: neosolarized })}${PAIR_CSS}${CSS}</style>
     ${pair("color-scheme: light", html)}
     ${pair("color-scheme: dark", html, "narrow dark")}
     ${pair("--lumis-diffs-bg: #002b36", html, "narrow own")}
     <script>${SCROLL_SCRIPT}</script>`,
  );
}
