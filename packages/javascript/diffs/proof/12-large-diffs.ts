import { escape } from "@lumis-sh/lumis/formatters/html";
import diffs from "./12-large-diffs.json" with { type: "json" };
import server from "./12-server.json" with { type: "json" };
import { proofPage, table } from "./page.js";

export interface Measurement {
  /** Milliseconds until the browser drew anything. */
  firstPaint: number;
  /** Milliseconds until the whole page was laid out and drawn. */
  finished: number;
  height: number;
  isFound: boolean;
  /** Lines in the selection after select all. */
  selected: number;
  /** Lines in the clipboard after a copy, or nothing when the tab ran out of memory. */
  copied: number | null;
}
export interface LargeDiff {
  command: string;
  lines: number;
  files: number;
  megabytes: number;
  auto: Measurement;
  visible: Measurement;
}

/** What `renderDiff` costs in a Node process that renders one diff. */
export interface ServerCost {
  /** The tag that the diff starts from. */
  from: string;
  runtime: "native" | "wasm";
  /** Whether the colors come from both full files or from the hunks of the patch alone. */
  colors: "files" | "patch";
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

const RUNTIMES = { native: "native", wasm: "WebAssembly" } as const;
const COLORS = { files: "full files", patch: "patch only" } as const;

function serverRow({
  runtime,
  colors,
  source,
  first,
  median,
  uncolored,
  peak,
}: ServerCost): string[] {
  return [
    `${COLORS[colors]}, ${RUNTIMES[runtime]}`,
    `${source} MB`,
    milliseconds(median),
    milliseconds(first),
    String(uncolored),
    `${peak.toLocaleString("en")} MB`,
  ];
}

function milliseconds(value: number): string {
  return `${value.toLocaleString("en")} ms`;
}

function measurementRow(name: string, result: Measurement, whole: Measurement): string[] {
  const off = result.height - whole.height;
  const percent = Math.abs((off / whole.height) * 100).toFixed(1);
  return [
    name,
    milliseconds(result.firstPaint),
    milliseconds(result.finished),
    result.isFound ? "reached" : "not reached",
    `${result.selected.toLocaleString("en")} lines`,
    result.copied == null ? "out of memory at 4 GB" : `${result.copied.toLocaleString("en")} lines`,
    result === whole
      ? `${whole.height.toLocaleString("en")} px`
      : `off by ${Math.abs(off)} px, ${percent}%`,
  ];
}

/** The numbers that `measure-large-diffs.ts` wrote. */
export function largeDiffs(): string {
  const sections = (diffs as readonly LargeDiff[]).map(
    ({ command, lines, files, megabytes, auto, visible }) =>
      `<h2><code>${escape(command)}</code></h2>
       <p>${lines.toLocaleString("en")} lines of patch, ${files} files, ${megabytes} MB of HTML</p>
       ${table(
         [
           "content-visibility",
           "First paint",
           "All drawn",
           "Find in the last file",
           "Select all",
           "Copy",
           "Page height before scrolling",
         ],
         [measurementRow("auto", auto, visible), measurementRow("visible", visible, visible)],
       )}
       <p></p>
       ${table(
         [
           "renderDiff in Node",
           "Source to highlight",
           "Warm, median of 3",
           "First run",
           "Files over the 5 s limit",
           "Peak memory",
         ],
         (server.costs as readonly ServerCost[])
           .filter(({ from }) => command.startsWith(`git diff ${from} `))
           .map((cost) => serverRow(cost)),
       )}`,
  );
  return proofPage(
    "Two large diffs in the browser and on the server",
    `renderDiff on two diffs of microsoft/TypeScript, in headless Chromium at 1200 by 800 pixels. Times are medians. ${server.machine}.`,
    sections.join(""),
  );
}
