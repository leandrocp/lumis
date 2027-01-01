import { execFileSync } from "node:child_process";
import { parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffLoadedFiles } from "../src/index.js";

/** The two large diffs that the proofs measure. */
export const LARGE_DIFFS = [
  { from: "v5.7.3", to: "v5.8.3", paths: ["src/"] },
  { from: "v5.4.5", to: "v5.8.3", paths: ["src/compiler", "src/services"] },
] as const;

type LargeDiff = (typeof LARGE_DIFFS)[number];

/** A diff from a clone of microsoft/TypeScript, with everything it needs in memory. */
export interface TypeScriptDiff {
  command: string;
  patch: string;
  /** The old and the new version of a file. */
  versions: (name: string) => FileDiffLoadedFiles;
}

export interface RenderedDiff {
  command: string;
  /** Lines of the patch. */
  lines: number;
  files: number;
  html: string;
}

/** Reads a diff from a clone of microsoft/TypeScript that has both tags. */
export function readTypeScript(clone: string, { from, to, paths }: LargeDiff): TypeScriptDiff {
  const git = (...args: readonly string[]): string =>
    execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 2 ** 30 });
  const range = [from, to, "--", ...paths];
  const patch = git("diff", ...range);
  // The patch has all of a new or a deleted file.
  const partial = parsePatch(patch).filter(({ type }) => type !== "new" && type !== "deleted");
  const all = new Map(
    partial.map(({ name, prevName = name }) => [
      name,
      {
        oldFile: { name: prevName, contents: git("show", `${from}:${prevName}`) },
        newFile: { name, contents: git("show", `${to}:${name}`) },
      },
    ]),
  );
  return {
    command: `git diff ${range.join(" ")}`,
    patch,
    versions: (name) => {
      const files = all.get(name);
      if (files == null) throw new Error(`${name} has no other version`);
      return files;
    },
  };
}

/** Renders a diff from a clone of microsoft/TypeScript that has both tags. */
export async function renderTypeScript(clone: string, diff: LargeDiff): Promise<RenderedDiff> {
  const { command, patch, versions } = readTypeScript(clone, diff);
  const files = parsePatch(patch);
  return {
    command,
    lines: patch.trimEnd().split("\n").length,
    files: files.length,
    html: await renderDiff(files, { loadDiffFiles: async ({ name }) => versions(name) }),
  };
}
