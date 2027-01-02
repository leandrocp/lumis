import rendered from "./60-long-file.json" with { type: "json" };
import { DIFF_CSS, proofPage } from "./page.js";

export function longFile(): string {
  const { lines, before, after } = rendered;
  return proofPage(
    "A file of any length has the colors of the whole file",
    `A hunk of src/compiler/types.ts of TypeScript, which has ${lines.toLocaleString("en")} lines. It starts inside of a comment. Above 10,000 lines, each hunk was highlighted on its own.`,
    `<style>${DIFF_CSS}</style><h2>Before: the colors of each hunk alone</h2>${before}<h2>Now: the colors of the whole file</h2>${after}`,
  );
}
