/**
 * Measures what `renderDiff` costs in Node for the two large diffs of proof 12
 * and writes the numbers to `12-server.json`. Takes the path of a clone of
 * microsoft/TypeScript with the tags v5.4.5, v5.7.3 and v5.8.3. Each row runs in
 * a process of its own, so its peak memory is its own. Symbols are off, and
 * `measure-versions.ts` measures what they add.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { parsePatch, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { lacksLines } from "../src/load-files.js";
import type { ServerCost } from "./12-server-cost.js";
import { LARGE_DIFFS, readTypeScript } from "./typescript.js";
import type { TypeScriptDiff } from "./typescript.js";

const RUNS = 3;

/** Where the colors come from: `loadDiffFiles`, or the patch alone. */
const SOURCES = ["whole", "patch"] as const;

const [clone, index, colors = "", symbols = "off"] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

/** Megabytes of memory that the process had at most. */
function peak(): number {
  return Math.round(process.resourceUsage().maxRSS / 1024);
}

/** Files of some HTML whose colors come from `patch`, or from `none` when Lumis ran out of time. */
function countFiles(html: string, kind: "patch" | "none"): number {
  return html.split(`data-lumis-diffs-colors="${kind}"`).length - 1;
}

/** Megabytes of source that Lumis parses for `renderDiff`. */
function parsed({ patch, versions }: TypeScriptDiff): number {
  let bytes = 0;
  for (const file of parsePatch(patch)) {
    if (colors === "whole" && lacksLines(file)) {
      const { oldFile, newFile } = versions(file.name);
      bytes += Buffer.byteLength(oldFile?.contents ?? "");
      bytes += Buffer.byteLength(newFile?.contents ?? "");
    } else {
      bytes += Buffer.byteLength([...file.deletionLines, ...file.additionLines].join(""));
    }
  }
  return Math.round(bytes / 1e5) / 10;
}

/** One run to load the parsers, and then the median of the next ones. */
async function measure(path: string, large: (typeof LARGE_DIFFS)[number]): Promise<void> {
  const diff = readTypeScript(path, large);
  const disableSymbols = symbols === "off";
  const options: RenderDiffOptions =
    colors === "patch"
      ? { disableSymbols }
      : { disableSymbols, loadDiffFiles: async ({ name }) => diff.versions(name) };
  const source = parsed(diff);
  const before = peak();
  const times: number[] = [];
  let html = "";
  for (let run = 0; run <= RUNS; run++) {
    const files = parsePatch(diff.patch);
    const start = performance.now();
    html = await renderDiff(files, options);
    times.push(Math.round(performance.now() - start));
  }
  const [first, ...warm] = times;
  const cost = {
    command: diff.command,
    colors,
    files: parsePatch(diff.patch).length,
    byHunk: countFiles(html, "patch"),
    source,
    first,
    times: warm,
    median: warm.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)],
    uncolored: countFiles(html, "none"),
    before,
    peak: peak(),
  };
  console.log(JSON.stringify(cost));
}

/** Measures one diff in a new process. */
function measureAlone(
  path: string,
  diff: number,
  runtime: ServerCost["runtime"],
  wanted: string,
): ServerCost {
  const args = ["--import", "tsx", import.meta.filename, path, String(diff), wanted];
  const env = { ...process.env, LUMIS_TEST_RUNTIME: runtime };
  const cost = {
    runtime,
    ...JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8", env })),
  };
  console.log(JSON.stringify(cost));
  return cost;
}

const only = index == null ? null : LARGE_DIFFS[Number(index)];
if (only == null) {
  const costs: ServerCost[] = [];
  for (const diff of LARGE_DIFFS.keys()) {
    for (const runtime of ["native", "wasm"] as const) {
      for (const wanted of SOURCES) costs.push(measureAlone(clone, diff, runtime, wanted));
    }
  }
  const machine = `${cpus()[0]?.model ?? "unknown CPU"}, Node ${process.versions.node}`;
  writeFileSync("proof/12-server.json", `${JSON.stringify({ machine, costs }, null, 2)}\n`);
} else {
  await measure(clone, only);
}
