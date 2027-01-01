import { parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { commitFile, commitPatch } from "../test/fixture.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html.ts";
const HUNK = 1;

const STYLE = `
  .sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .sides .lumis-diffs { font-size: 10px; }
  .differs > .lumis-diffs-number { background: #fae17d; }
`;

/** One hunk of the patch, with both versions loaded or without. */
async function rows(options: RenderDiffOptions): Promise<string[]> {
  const file = parsePatch(commitPatch).find(({ name }) => name === NAME);
  if (file == null) throw new Error(`The patch has no ${NAME}`);
  const html = await renderDiff(file, options);
  return html
    .split(/(?=<div class="lumis-diffs-row lumis-diffs-hunk")/u)
    .slice(HUNK + 1, HUNK + 2)
    .flatMap((hunk) => hunk.split(/(?=<div class="lumis-diffs-row )/u));
}

function frame(html: readonly string[]): string {
  const lines = `<div class="lumis-diffs-scroll"><div class="lumis-diffs-lines">${html.join("")}</div></div>`;
  return `<div class="lumis-diffs lumis-diffs-wrap"><div class="lumis-diffs-file lumis-diffs-digits-3">${lines}</div></div>`;
}

export async function patchOnly(): Promise<string> {
  const whole = await rows({
    loadDiffFiles: async ({ name }: FileDiffMetadata) => ({
      oldFile: { name, contents: commitFile("before", name) },
      newFile: { name, contents: commitFile("after", name) },
    }),
  });
  const alone = await rows({});
  const marked = alone.map((row, index) =>
    row === whole[index] ? row : row.replace("lumis-diffs-row", "lumis-diffs-row differs"),
  );
  const count = marked.filter((row) => row.includes("differs")).length;
  return proofPage(
    "renderDiff takes a patch",
    `One hunk of ${NAME} from the patch of Lumis commit 605f3b65d.`,
    `<style>${DIFF_CSS}${STYLE}</style>
     <div class="sides">
       <div><h2>With loadDiffFiles</h2>${frame(whole)}</div>
       <div><h2>From the patch alone: ${count} of ${alone.length - 1} rows have other classes, in yellow</h2>${frame(marked)}</div>
     </div>`,
  );
}
