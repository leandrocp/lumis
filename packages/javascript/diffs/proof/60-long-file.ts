import rendered from "./60-long-file.json" with { type: "json" };
import { DIFF_CSS, proofPage } from "./page.js";

export function longFile(): string {
  const { lines, byDefault, whole } = rendered;
  return proofPage(
    "Above 10,000 lines, wholeFileMaxLines decides where the colors come from",
    `A hunk of src/compiler/types.ts of TypeScript, which has ${lines.toLocaleString("en")} lines. It starts inside of a comment. Both renders have loadDiffFiles.`,
    `<style>${DIFF_CSS}</style><h2>The default: the colors of the hunk alone</h2>${byDefault}<h2>wholeFileMaxLines: Infinity, the colors of the whole file</h2>${whole}`,
  );
}
