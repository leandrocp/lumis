import { existsSync, readFileSync } from "node:fs";

function read(path: string): string {
  return readFileSync(new URL(`fixtures/${path}`, import.meta.url), "utf8");
}

/** `git diff` over one file of each kind: new, renamed, binary, quoted and so on. */
export const gitCases = read("git-cases.diff");

/** The patch of Lumis commit 605f3b65d. */
export const commitPatch = read("605f3b65d/patch.diff");

/**
 * A file of that commit, before or after it. A file the commit adds is empty
 * before. The copies end in `.txt` so no formatter, linter or test runner that
 * sweeps the repository picks them up.
 */
export function commitFile(version: "before" | "after", name: string): string {
  const path = `605f3b65d/${version}/${name}.txt`;
  const isAdded = version === "before" && !existsSync(new URL(`fixtures/${path}`, import.meta.url));
  return isAdded ? "" : read(path);
}
