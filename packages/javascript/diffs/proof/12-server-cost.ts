import { escape } from "@lumis-sh/lumis/formatters/html";
import concurrency from "./12-concurrency.json" with { type: "json" };
import server from "./12-server.json" with { type: "json" };
import versions from "./12-versions.json" with { type: "json" };
import { proofPage, table } from "./page.js";

/** What `renderDiff` costs in a Node process that renders one diff. */
export interface ServerCost {
  command: string;
  runtime: "native" | "wasm";
  /** Where the colors come from: `loadDiffFiles`, or the patch alone. */
  colors: "whole" | "patch";
  /** Files of the diff, and those of them that are colored hunk by hunk. */
  files: number;
  byHunk: number;
  /** Megabytes of source that Lumis parses, old and new together. */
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

/** One of several runs of a version of this package, with the names of definitions or without. */
export interface VersionCost extends Pick<ServerCost, "command" | "median" | "peak"> {
  version: string;
  symbols: "on" | "off";
}

/** The same for the smaller diff with a number of files at a time. */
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

const SOURCES: Readonly<Record<ServerCost["colors"], string>> = {
  whole: "the whole file, with loadDiffFiles",
  patch: "each hunk, without loadDiffFiles",
};

/** One source of colors, native beside WebAssembly. */
function sourceRow(costs: readonly ServerCost[]): string[] {
  const [first] = costs;
  if (first == null) throw new Error("A row without a measurement");
  const { colors, byHunk, source } = first;
  return [
    SOURCES[colors],
    count(byHunk),
    `${source} MB`,
    ...costs.flatMap(({ median, peak }) => [`${count(median)} ms`, `${count(peak)} MB`]),
  ];
}

function concurrencyTable(): string {
  const costs = concurrency as readonly ConcurrencyCost[];
  const [alone] = costs;
  return `<h2>The first diff, several files at a time, native</h2>${table(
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

function middle(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

/** The median of the runs with their range, and the memory. */
function runsCell(runs: readonly VersionCost[]): string {
  const times = runs.map(({ median }) => median);
  const range = `${count(Math.min(...times))} to ${count(Math.max(...times))}`;
  return `${count(middle(times))} ms (${range}), ${count(middle(runs.map(({ peak }) => peak)))} MB`;
}

/** The time and the memory of three versions of this package, with names and without. */
export function versionCost(): string {
  const costs = versions as readonly VersionCost[];
  const sections = [...Map.groupBy(costs, ({ command }) => command)].map(([command, own]) => {
    const rows = [...Map.groupBy(own, ({ version }) => version)].map(([version, runs]) => [
      version,
      runsCell(runs.filter(({ symbols }) => symbols === "off")),
      runsCell(runs.filter(({ symbols }) => symbols === "on")),
    ]);
    return `<h2><code>${escape(command)}</code></h2>${table(
      ["Version", "disableSymbols", "With names, the default"],
      rows,
    )}`;
  });
  return proofPage(
    "What coloring only the shown lines saves on the server, and what long files cost",
    `renderDiff on the native addon. Each number is the median of 3 processes that took turns, with the fastest and the slowest. ${server.machine}.`,
    sections.join(""),
  );
}

/** The numbers that the three `measure-` scripts for the server wrote. */
export function serverCost(): string {
  const costs = server.costs as readonly ServerCost[];
  const sections = [...Map.groupBy(costs, ({ command }) => command)].map(([command, own]) => {
    const sources = [...Map.groupBy(own, ({ colors }) => colors).values()];
    return `<h2><code>${escape(command)}</code>, ${own[0]?.files ?? 0} files</h2>${table(
      [
        "Colors come from",
        "Files by hunk",
        "Parsed",
        "Native",
        "Peak memory",
        "WebAssembly",
        "Peak memory",
      ],
      sources.map((source) => sourceRow(source)),
    )}`;
  });
  return proofPage(
    "What two large diffs cost on the server",
    `renderDiff from parsed data to HTML, the median of 3 runs after a first one. disableSymbols is on. Each number comes from a process of its own. ${server.machine}.`,
    `${sections.join("")}${concurrencyTable()}`,
  );
}
