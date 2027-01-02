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
  /** Whether hunks have the names of definitions, as by default. */
  symbols: "on" | "off";
  /** Files of the diff, and those of them that are colored hunk by hunk. */
  files: number;
  byHunk: number;
  /** Megabytes of source that Lumis parses for the colors, old and new together. */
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
  "10000": "10,000, the default",
  Infinity: "Infinity",
  patch: "no loadDiffFiles",
};

function middle(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

/** The median of the processes with the fastest and the slowest, and their memory. */
function costCells(costs: readonly ServerCost[]): string[] {
  const times = costs.map(({ median }) => median);
  const range = `${count(Math.min(...times))} to ${count(Math.max(...times))}`;
  return [
    `${count(middle(times))} ms (${range})`,
    `${count(middle(costs.map(({ peak }) => peak)))} MB`,
  ];
}

/** One case, native beside WebAssembly. */
function caseRow(costs: readonly ServerCost[]): string[] {
  const [first] = costs;
  if (first == null) throw new Error("A case without a measurement");
  const { limit, symbols, byHunk, source } = first;
  return [
    LIMIT_NAMES[limit] ?? limit,
    symbols,
    count(byHunk),
    `${source} MB`,
    ...costCells(costs.filter(({ runtime }) => runtime === "native")),
    ...costCells(costs.filter(({ runtime }) => runtime === "wasm")),
  ];
}

function concurrencyTable(): string {
  const costs = concurrency as readonly ConcurrencyCost[];
  const [alone] = costs;
  return `<h2>The first diff with Infinity and names, several files at a time, native</h2>${table(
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

/** The numbers that the two `measure-` scripts for the server wrote. */
export function serverCost(): string {
  const costs = server.costs as readonly ServerCost[];
  const sections = [...Map.groupBy(costs, ({ command }) => command)].map(([command, own]) => {
    const cases = Map.groupBy(own, ({ limit, symbols }) => `${limit} ${symbols}`);
    return `<h2><code>${escape(command)}</code>, ${own[0]?.files ?? 0} files</h2>${table(
      [
        "wholeFileMaxLines",
        "Names",
        "Files by hunk",
        "Parsed",
        "Native",
        "Peak memory",
        "WebAssembly",
        "Peak memory",
      ],
      [...cases.values()].map((same) => caseRow(same)),
    )}`;
  });
  return proofPage(
    "What two large diffs cost on the server",
    `renderDiff from parsed data to HTML. Each number is the median of 3 processes that took turns, with the fastest and the slowest. ${server.machine}.`,
    `${sections.join("")}${concurrencyTable()}`,
  );
}
