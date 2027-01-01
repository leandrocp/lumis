import { diffFiles, renderDiff } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage } from "./page.js";

const REAL_FILE = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

/** The first removed line belongs to the second added one. */
const MOVED = {
  before: "const user = load();\nsave(user);\n",
  after: "// Wait for the user.\nconst user = await load();\nsave(user, now);\n",
};

const SCRIPTS = {
  before: "// один старый мир\n\n// यह पुराना पाठ है\n\n// 你好 世界\n",
  after: "// один новый мир\n\n// यह नया पाठ है\n\n// 你好 朋友\n",
};

async function section(
  title: string,
  name: string,
  { before, after }: { before: string; after: string },
): Promise<string> {
  const file = diffFiles({ name, contents: before }, { name, contents: after });
  return `<h2>${title}</h2>${await renderDiff(file, { disableFileHeader: true })}`;
}

export async function changedWords(): Promise<string> {
  const real = commitDiffs().filter((file) => file.name === REAL_FILE);
  return proofPage(
    "Changed words are marked inside paired lines",
    "Lumis pairs a removed line with the added line it shares most words with, keeping their order, and marks the rest.",
    `<style>${DIFF_CSS}</style>
     ${await section("By position, the first removed line would pair with the comment", "user.ts", MOVED)}
     ${await section("Words in Cyrillic, Devanagari and Chinese stay whole", "text.ts", SCRIPTS)}
     <h2>A file of Lumis commit 605f3b65d</h2>${await renderDiff(real)}`,
  );
}
