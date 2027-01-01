import { escape } from "@lumis-sh/lumis/formatters/html";
import history from "./29-history.json" with { type: "json" };
import { proofPage, table } from "./page.js";

/** How often `parsePatch` says the same as git about the commits of one repository. */
export interface History {
  repository: string;
  commits: number;
  agreedCommits: number;
  files: number;
  agreedFiles: number;
  /** Merges whose `git show` is a combined diff, and those that `parsePatch` rejects. */
  combined: number;
  rejectedCombined: number;
}

/** The same for one kind of file, with the first disagreement. */
export interface KindCount {
  kind: string;
  files: number;
  agreed: number;
  example: string | null;
}

function agreement(agreed: number, total: number): string {
  return `${agreed.toLocaleString("en")} of ${total.toLocaleString("en")}`;
}

/** The numbers that `measure-history.ts` wrote. */
export function parsedHistory(): string {
  const histories = history.histories as readonly History[];
  const kinds = history.kinds as readonly KindCount[];
  const repositories = table(
    ["Repository", "Commits that agree", "Files that agree", "Combined diffs that it rejects"],
    histories.map(({ repository, commits, agreedCommits, files, agreedFiles, ...merges }) => [
      escape(repository),
      agreement(agreedCommits, commits),
      agreement(agreedFiles, files),
      agreement(merges.rejectedCombined, merges.combined),
    ]),
  );
  const files = table(
    ["Kind of file", "Files that agree", "First disagreement"],
    kinds.map(({ kind, files: total, agreed, example }) => [
      escape(kind),
      agreement(agreed, total),
      example == null ? "none" : escape(example),
    ]),
  );
  return proofPage(
    "parsePatch beside git on real commits",
    "Each commit's patch from git show, compared with git show --raw --numstat: type of change, paths, added and removed lines. A file can be of several kinds.",
    `<h2>By repository</h2>${repositories}<h2>By kind of file</h2>${files}`,
  );
}
