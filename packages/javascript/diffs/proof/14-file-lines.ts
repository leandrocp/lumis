import { renderFile } from "../src/index.js";
import { commitFile } from "../test/fixture.js";
import { DIFF_CSS, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/core/light-dark.ts";
const FIRST = 3;
const LAST = 7;

export async function fileLines(): Promise<string> {
  const contents = commitFile("after", NAME);
  const alone = contents
    .split("\n")
    .slice(FIRST - 1, LAST)
    .join("\n");
  return proofPage(
    "renderFile shows a range of lines",
    "The same file as proof 09.",
    `<style>${DIFF_CSS}</style>
     <h2>renderFile(file, { lines: [${FIRST}, ${LAST}] })</h2>
     ${await renderFile({ name: NAME, contents }, { lines: [FIRST, LAST] })}
     <h2>The same lines as a file of their own</h2>
     ${await renderFile({ name: NAME, contents: alone })}`,
  );
}
