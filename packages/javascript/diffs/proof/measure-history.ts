/**
 * Compares `parsePatch` with git for the last commits of real repositories and
 * writes what it finds to `29-history.json`. Takes a number of commits and the
 * paths of clones. A path with commits behind it, as in `rails.git,0fc5b06c08`,
 * compares those commits instead.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parsePatch } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import type { History, KindCount } from "./29-history.js";

const [count, ...clones] = process.argv.slice(2);
if (count == null || clones.length === 0) {
  throw new Error("Pass a number of commits and the paths of clones");
}

/** A file of a commit, as `git show --raw --numstat` lists it. */
interface GitFile {
  /** `A`, `C`, `D`, `M`, `R` or `T`. */
  status: string;
  modes: readonly [string, string];
  name: string;
  /** The old path of a rename or a copy. */
  prevName: string | null;
  /** Nothing for a binary file. */
  added: number | null;
  removed: number | null;
}

function git(clone: string, ...args: readonly string[]): string {
  return execFileSync("git", ["-C", clone, ...args], { encoding: "utf8", maxBuffer: 2 ** 30 });
}

/** Reads the output of `git show --raw --numstat -z`, where a NUL ends every path. */
function readFiles(output: string): GitFile[] {
  const fields = output.split("\0").values();
  const next = (): string => fields.next().value ?? "";
  const files: GitFile[] = [];
  let field = next();
  for (; field.startsWith(":"); field = next()) files.push(readRaw(field, next));
  for (const file of files) {
    const [added = "", removed = ""] = field.split("\t");
    // The two paths of a rename are fields of their own.
    if (file.prevName != null) next();
    if (file.prevName != null) next();
    file.added = lineCount(added);
    file.removed = lineCount(removed);
    field = next();
  }
  return files;
}

/** Reads `:100644 100644 1f2e3d4 5c6b7a8 R087` and the one or two paths behind it. */
function readRaw(field: string, next: () => string): GitFile {
  const [from = "", to = "", , , status = ""] = field.slice(1).split(" ");
  const prevName = /^[RC]/u.test(status) ? next() : null;
  const modes = [from, to] as const;
  return { status: status.slice(0, 1), modes, name: next(), prevName, added: 0, removed: 0 };
}

function lineCount(text: string): number | null {
  return text === "-" ? null : Number(text);
}

/** What is special about a file. One file can be of several kinds. */
function kindsOf(file: GitFile, patch: string): string[] {
  const { status, modes, name, prevName, added } = file;
  const kinds: Record<string, boolean> = {
    "new file": status === "A",
    "deleted file": status === "D",
    rename: status === "R",
    copy: status === "C",
    "file that becomes a link or back": status === "T",
    "mode change": status === "M" && modes[0] !== modes[1],
    "binary file": added == null,
    submodule: modes.includes("160000"),
    "symbolic link": modes.includes("120000"),
    "path with a space": `${name}${prevName ?? ""}`.includes(" "),
    // Git quotes these.
    "path in quotes": /["\\\p{Cc}]|[^\p{ASCII}]/u.test(`${name}${prevName ?? ""}`),
    "no newline at the end": patch.includes("\n\\ No newline at end of file"),
  };
  const found = Object.keys(kinds).filter((kind) => kinds[kind] === true);
  return found.length === 0 ? ["other change"] : found;
}

/** What `parsePatch` has to say of a file to agree with git. */
function expected({ status, name, prevName, added, removed }: GitFile): string {
  const types: Record<string, string> = { A: "new", D: "deleted", R: "rename", C: "rename" };
  const from = prevName == null ? "" : `${prevName} → `;
  return `${types[status] ?? "change"} ${from}${name} +${added ?? 0} -${removed ?? 0}`;
}

function parsed({ type, name, prevName, hunks }: FileDiffMetadata): string {
  const added = hunks.reduce((sum, { additionLines }) => sum + additionLines, 0);
  const removed = hunks.reduce((sum, { deletionLines }) => sum + deletionLines, 0);
  const from = prevName == null ? "" : `${prevName} → `;
  return `${type.replace(/-.*$/u, "")} ${from}${name} +${added} -${removed}`;
}

/** The result of `parsePatch`, or its error. */
function parse(patch: string): string[] {
  try {
    return parsePatch(patch).map((file) => parsed(file));
  } catch (error) {
    return [String(error)];
  }
}

/** Adds a file to the count of each of its kinds. */
function countKinds(names: readonly string[], disagreement: string | null): void {
  for (const kind of names) {
    const total = kinds.get(kind) ?? { kind, files: 0, agreed: 0, example: null };
    kinds.set(kind, total);
    total.files += 1;
    total.agreed += Number(disagreement == null);
    total.example ??= disagreement;
  }
}

/** What `parsePatch` says about a file that git describes differently. */
function parsedAs(ours: readonly string[], { name }: GitFile): string {
  return ours.filter((text) => text.includes(name) || text.includes("Error")).join(" and ");
}

/** Compares one commit, a merge with its first parent. */
function compareCommit(clone: string, commit: string, isMerge: boolean, history: History): void {
  const show = ["show", "--format=", "--find-copies", "--diff-merges=first-parent", commit];
  const files = readFiles(git(clone, ...show, "--raw", "--numstat", "-z"));
  const patch = git(clone, ...show);
  const sections = patch.split(/^(?=diff --git )/mu);
  const ours = parse(patch);
  const theirs = files.map((file) => expected(file));
  const found = new Set(ours);
  for (const [index, file] of files.entries()) {
    const wanted = theirs[index] ?? "";
    const isAgreed = found.has(wanted);
    history.files += 1;
    history.agreedFiles += Number(isAgreed);
    const names = kindsOf(file, sections[index] ?? "");
    if (isMerge) names.push("in a merge commit, against its first parent");
    const place = `${history.repository} ${commit.slice(0, 10)}`;
    countKinds(
      names,
      isAgreed ? null : `${place}: git ${wanted}; parsePatch ${parsedAs(ours, file)}`,
    );
  }
  history.commits += 1;
  history.agreedCommits += Number(ours.join("\n") === theirs.join("\n"));
}

/** Reads what `git show` prints for a merge: nothing, or a combined diff. */
function compareCombined(clone: string, commit: string, history: History): void {
  const combined = git(clone, "show", "--format=", commit);
  if (combined.trim() === "") return;
  history.combined += 1;
  history.rejectedCombined += Number(parse(combined)[0]?.startsWith("Error") === true);
}

function compare(argument: string): History {
  const [clone = "", ...chosen] = argument.split(",");
  const history: History = {
    repository: basename(clone, ".git"),
    commits: 0,
    agreedCommits: 0,
    files: 0,
    agreedFiles: 0,
    combined: 0,
    rejectedCombined: 0,
  };
  const range = chosen.length === 0 ? [`--max-count=${count}`] : ["--no-walk", ...chosen];
  const commits = git(clone, "log", ...range, "--format=%H %P")
    .trim()
    .split("\n");
  const shallow = new Set(git(clone, "rev-list", "--max-parents=0", "HEAD").trim().split("\n"));
  for (const line of commits) {
    const [commit = "", ...parents] = line.split(" ");
    // The first commit of a shallow clone has every file of the repository.
    if (shallow.has(commit)) continue;
    const isMerge = parents.length > 1;
    compareCommit(clone, commit, isMerge, history);
    if (isMerge) compareCombined(clone, commit, history);
  }
  return history;
}

const kinds = new Map<string, KindCount>();
const histories = clones.map((clone) => {
  const history = compare(clone);
  console.log(history);
  return history;
});
const result = {
  histories,
  kinds: [...kinds.values()].toSorted((a, b) => b.files - a.files),
};
console.log(result.kinds);
writeFileSync("proof/29-history.json", `${JSON.stringify(result, null, 2)}\n`);
