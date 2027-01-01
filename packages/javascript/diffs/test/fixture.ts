import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FIXTURES = join(import.meta.dirname, "fixtures");

function read(path: string): string {
  return readFileSync(join(FIXTURES, path), "utf8");
}

/** `git diff` over one file of each kind: new, renamed, binary, quoted and so on. */
export const gitCases = read("git-cases.diff");

/** The patch of Lumis commit 605f3b65d. */
export const commitPatch = read("605f3b65d/patch.diff");

/** The patch of another commit with its own folder. */
export function patchOf(commit: string): string {
  return read(`${commit}/patch.diff`);
}

/**
 * A file of a commit, before or after it. A file the commit adds is empty
 * before. The copies end in `.txt` so no formatter, linter or test runner that
 * sweeps the repository picks them up.
 */
export function commitFile(
  version: "before" | "after",
  name: string,
  commit = "605f3b65d",
): string {
  const path = `${commit}/${version}/${name}.txt`;
  const isAdded = version === "before" && !existsSync(join(FIXTURES, path));
  return isAdded ? "" : read(path);
}
