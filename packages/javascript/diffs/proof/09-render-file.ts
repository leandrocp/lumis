import { renderFile } from "../src/index.js";
import { commitFile } from "../test/fixture.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/core/light-dark.ts";

const STYLE = ".dark { color-scheme: dark; }";

export async function renderedFile(): Promise<string> {
  const html = await renderFile({ name: NAME, contents: commitFile("after", NAME) });
  return proofPage(
    "renderFile draws one highlighted file",
    "A whole file of Lumis commit 605f3b65d, with the same CSS as a diff.",
    `<style>${DIFF_CSS}${STYLE}</style>${html}
     <h2>The same HTML inside an element with color-scheme: dark</h2><div class="dark">${html}</div>`,
  );
}
