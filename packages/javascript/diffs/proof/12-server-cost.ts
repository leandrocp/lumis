import { escape } from "@lumis-sh/lumis/formatters/html";
import concurrency from "./12-concurrency.json" with { type: "json" };
import server from "./12-server.json" with { type: "json" };
import { proofPage, table } from "./page.js";

/** What `renderDiff` costs in a Node process that renders one diff. */
export interface ServerCost {
  command: string;
  runtime: "native" | "wasm";
  /** The value of `wholeFileMaxLines`, or `patch` without `loadDiffFiles`. */
  limit: string;
  /** Files of the diff, and those of them that are colored hunk by hunk. */
  files: number;
  byHunk: number;
  /** Megabytes of source that Lumis highlights, old and new together. */
  source: number;
  /** Milliseconds of the first run, which loads the parsers. */
  first: number;
  /** Milliseconds of each later run, and their median. */
  times: readonly number[];
  median: number;
  /** Files that took longer than the time limit of Lumis and have no colors. */
  uncolored: number;
  /** Megabytes of memory before the first run and at most. */
  before: number;
  peak: number;
}

/** The same for the smaller diff with every file in full, a number of files at a time. */
export interface ConcurrencyCost {
  atATime: number;
  times: readonly number[];
  median: number;
  peak: number;
  /** SHA-256 of the HTML of all files. */
  hash: string;
}

function count(value: number): string {
  return value.toLocaleString("en");
}

const LIMIT_NAMES: Readonly<Record<string, string>> = {
  Infinity: "Infinity",
  patch: "no loadDiffFiles",
};

/** One limit, native beside WebAssembly. */
function limitRow(costs: readonly ServerCost[]): string[] {
  const [first] = costs;
  if (first == null) throw new Error("A limit without a measurement");
  const { limit, byHunk, source } = first;
  return [
    LIMIT_NAMES[limit] ?? count(Number(limit)),
    count(byHunk),
    `${source} MB`,
    ...costs.flatMap(({ median, peak }) => [`${count(median)} ms`, `${count(peak)} MB`]),
  ];
}

function concurrencyTable(): string {
  const costs = concurrency as readonly ConcurrencyCost[];
  const [alone] = costs;
  return `<h2>The first diff without a limit, several files at a time, native</h2>${table(
    ["Files at a time", "Median", "Runs", "Peak memory", "HTML"],
    costs.map(({ atATime, times, median, peak, hash }) => [
      count(atATime),
      `${count(median)} ms`,
      times.map((time) => `${count(time)} ms`).join(", "),
      `${count(peak)} MB`,
      hash === alone?.hash ? "the same" : "different",
    ]),
  )}`;
}

/** The numbers that `measure-server.ts` and `measure-concurrency.ts` wrote. */
export function serverCost(): string {
  const costs = server.costs as readonly ServerCost[];
  const sections = [...Map.groupBy(costs, ({ command }) => command)].map(([command, own]) => {
    const limits = [...Map.groupBy(own, ({ limit }) => limit).values()];
    return `<h2><code>${escape(command)}</code>, ${own[0]?.files ?? 0} files</h2>${table(
      [
        "wholeFileMaxLines",
        "Files by hunk",
        "Highlighted",
        "Native",
        "Peak memory",
        "WebAssembly",
        "Peak memory",
      ],
      limits.map((limit) => limitRow(limit)),
    )}`;
  });
  return proofPage(
    "What two large diffs cost on the server",
    `renderDiff from parsed data to HTML, the median of 3 runs after a first one. Each number comes from a process of its own. ${server.machine}.`,
    `${sections.join("")}${concurrencyTable()}`,
  );
}
