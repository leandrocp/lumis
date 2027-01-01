import { parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { loadFiles } from "../src/load-files.js";
import { hunkSymbols, outlinesOf, pathText } from "../src/symbols.js";
import { commitFile, patchOf } from "../test/fixture.js";
import { frame, hunkRows } from "./10-patch-only.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

/** A file of a commit in each language, and the hunk of it to draw. */
const FILES = [
  {
    commit: "bf430e6fb",
    of: "Lumis",
    name: "packages/javascript/lumis/src/core/native-languages.ts",
    hunk: 2,
  },
  { commit: "605f3b65d", of: "Lumis", name: "crates/lumis-core/src/formatter/html.rs", hunk: 3 },
  { commit: "rich-b17c616", of: "Textualize/rich", name: "rich/logging.py", hunk: 3 },
  { commit: "testify-82767ae", of: "stretchr/testify", name: "suite/suite.go", hunk: 1 },
] as const;

const STYLE = `
  .sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .sides .lumis-diffs { font-size: 10px; }
`;

type ProofFile = (typeof FILES)[number];

/** The data of a file with both of its versions. */
async function load({ commit, name }: ProofFile): Promise<FileDiffMetadata> {
  const file = parsePatch(patchOf(commit)).find((other) => other.name === name);
  if (file == null) throw new Error(`${commit} has no ${name}`);
  const [loaded] = await loadFiles([file], async () => ({
    oldFile: { name, contents: commitFile("before", name, commit) },
    newFile: { name, contents: commitFile("after", name, commit) },
  }));
  return loaded ?? file;
}

function isChange(row: string): boolean {
  return /^<div class="ldf-row ldf-(?:added|removed)"/u.test(row);
}

/** The header of a hunk and its first change. */
function firstRows(html: string, hunk: number): string[] {
  const rows = hunkRows(html, hunk);
  const start = rows.findIndex((row) => isChange(row));
  const length = rows.slice(start).findIndex((row) => !isChange(row));
  return [...rows.slice(0, 1), ...rows.slice(start, start + length)];
}

async function section(source: ProofFile): Promise<string> {
  const file = await load(source);
  const git = firstRows(await renderDiff(file, { disableSymbols: true }), source.hunk);
  const path = firstRows(await renderDiff(file), source.hunk);
  return `<h2>${source.name} of ${source.of}</h2><div class="sides">${frame(git)}${frame(path)}</div>`;
}

async function pathRows(source: ProofFile): Promise<string[][]> {
  const file = await load(source);
  const { hunks } = await hunkSymbols(file, outlinesOf(file));
  return file.hunks.map((hunk, index) => {
    const path = hunks[index]?.symbol.path;
    return [
      index === 0 ? (source.name.split("/").at(-1) ?? "") : "",
      hunk.hunkContext ?? "",
      path == null ? "" : pathText(path),
    ];
  });
}

export async function symbolPaths(): Promise<string> {
  const sections = await Promise.all(FILES.map((source) => section(source)));
  return proofPage(
    "The header of a hunk names what the hunk changes",
    "One hunk in each language, with its header and its first change. Left: disableSymbols, with the text that git puts behind @@. Right: the definitions around the first changed line.",
    `<style>${DIFF_CSS}${STYLE}</style>${sections.join("")}`,
  );
}

export async function symbolTable(): Promise<string> {
  const rows = await Promise.all(FILES.map((source) => pathRows(source)));
  return proofPage(
    "Every hunk of these files",
    "The text that git puts behind @@, and the path. Where there is no path, the header shows the text of git.",
    table(["file", "git", "path"], rows.flat()),
  );
}
