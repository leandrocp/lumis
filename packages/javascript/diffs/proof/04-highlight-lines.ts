import { buildCss } from "@lumis-sh/themes";
import githubLight from "@lumis-sh/themes/github_light";
import { highlightLines, loadParsers } from "../src/highlight.js";
import { parsePatch } from "../src/index.js";
import { commitFile, commitPatch } from "../test/fixture.js";
import { pre, proofPage } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html.ts";
const HUNK = 1;

/** Lumis's own theme CSS, with this package's class names. */
const THEME = buildCss(githubLight, { layout: false }).replaceAll(".l-", ".lumis-diffs-t-");

const STYLE = `
  .sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .line { display: block; font-size: 10.5px; min-height: 1.5em; white-space: pre; overflow: hidden; }
  .differs { background: #fff8c5; }
`;

/** Lines as Lumis colored them. The ones that `expected` colors another way get a yellow row. */
function code(lines: readonly string[], expected: readonly string[]): string {
  const rows = lines.map(
    (line, index) =>
      `<span class="line${line === expected[index] ? "" : " differs"}">${line}</span>`,
  );
  return `<pre class="lumis">${rows.join("")}</pre>`;
}

/** The new side of one hunk, colored from the whole file and from the hunk alone. */
async function hunkColors(): Promise<{ whole: string[]; alone: string[] }> {
  const contents = commitFile("after", NAME);
  const hunk = parsePatch(commitPatch).find((file) => file.name === NAME)?.hunks[HUNK];
  if (hunk == null) throw new Error(`The patch has no hunk ${HUNK} in ${NAME}`);

  const start = hunk.additionStart - 1;
  const end = start + hunk.additionCount;
  const text = contents.split("\n").slice(start, end).join("\n");
  return {
    whole: (await highlightLines({ name: NAME, contents })).lines.slice(start, end),
    alone: (await highlightLines({ name: NAME, contents: text })).lines,
  };
}

async function missingParsers(): Promise<string> {
  const files = ["app.py", "main.go", "lib.rs"].map((name) => ({ name, contents: "x\n" }));
  try {
    await loadParsers(files);
  } catch (error) {
    return String(error);
  }
  throw new Error("Every parser is installed, so there is no error to show");
}

export async function highlightedLines(): Promise<string> {
  const { whole, alone } = await hunkColors();
  const differing = alone.filter((line, index) => line !== whole[index]).length;
  return proofPage(
    "One HTML string per line, colored from the whole file",
    `Lines of ${NAME} after Lumis commit 605f3b65d, in github_light. The language comes from the file name. Some of the other classes have the same color in this theme.`,
    `<style>${THEME}${STYLE}</style>
     <div class="sides">
       <div><h2>highlightLines on the whole file, then cut</h2>${code(whole, whole)}</div>
       <div><h2>The same lines highlighted alone: ${differing} of ${alone.length} get other classes, in yellow</h2>${code(alone, whole)}</div>
     </div>
     <h2>The string for the first of those lines</h2>${pre(whole[0] ?? "")}
     <h2>The error for app.py, main.go and lib.rs when only the Rust parser is installed</h2>${pre(await missingParsers())}`,
  );
}
