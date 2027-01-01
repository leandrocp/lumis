import { escape } from "@lumis-sh/lumis/formatters/html";
import diffs from "./12-large-diffs.json" with { type: "json" };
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
       )}`,
  );
  return proofPage(
    "Files off screen are not drawn until they are needed",
    "renderDiff on two diffs of microsoft/TypeScript, in headless Chromium at 1200 by 800 pixels. Times are medians.",
    sections.join(""),
  );
}
