import { execFileSync } from "node:child_process";
import { parsePatch, renderDiff } from "../src/index.js";

/** The two large diffs that the proofs measure. */
export const LARGE_DIFFS = [
  { from: "v5.7.3", to: "v5.8.3", paths: ["src/"] },
  { from: "v5.4.5", to: "v5.8.3", paths: ["src/compiler", "src/services"] },
] as const;

export interface RenderedDiff {
  command: string;
  /** Lines of the patch. */
  lines: number;
  files: number;
  html: string;
}

/** Renders a diff from a clone of microsoft/TypeScript that has both tags. */
export async function renderTypeScript(
  clone: string,
  { from, to, paths }: (typeof LARGE_DIFFS)[number],
): Promise<RenderedDiff> {
  const git = (...args: readonly string[]): string =>
    execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 2 ** 30 });
  const range = [from, to, "--", ...paths];
  const patch = git("diff", ...range);
  const files = parsePatch(patch);
  const html = await renderDiff(files, {
    loadDiffFiles: async ({ name, prevName = name }) => ({
      oldFile: { name: prevName, contents: git("show", `${from}:${prevName}`) },
      newFile: { name, contents: git("show", `${to}:${name}`) },
    }),
  });
  return {
    command: `git diff ${range.join(" ")}`,
    lines: patch.trimEnd().split("\n").length,
    files: files.length,
    html,
  };
}
