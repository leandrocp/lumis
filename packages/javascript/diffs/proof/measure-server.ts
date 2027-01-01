/**
 * Measures what `renderDiff` costs in Node for the two large diffs of proof 12
 * and writes the numbers to `12-server.json`. Takes the path of a clone of
 * microsoft/TypeScript with the tags v5.4.5, v5.7.3 and v5.8.3. Each diff runs in
 * a process of its own for each runtime, so its peak memory is its own.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { parsePatch, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { lacksLines } from "../src/load-files.js";
import type { ServerCost } from "./12-large-diffs.js";
import { LARGE_DIFFS, readTypeScript } from "./typescript.js";

const RUNS = 3;

/** On a file that took longer than the time limit of Lumis. */
const NO_COLORS = 'data-lumis-diffs-colors="none"';

const [clone, index, colors = "files"] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

/** Megabytes of memory that the process had at most. */
function peak(): number {
  return Math.round(process.resourceUsage().maxRSS / 1024);
}

/** One run to load the parsers, and then the median of the next ones. */
async function measure(path: string, diff: (typeof LARGE_DIFFS)[number]): Promise<void> {
  const { patch, versions } = readTypeScript(path, diff);
  const isPatchOnly = colors === "patch";
  const options: RenderDiffOptions = isPatchOnly
    ? {}
    : { loadDiffFiles: async ({ name }) => versions(name) };
  const source = parsePatch(patch).reduce((bytes, file) => {
    const { oldFile, newFile } =
      !isPatchOnly && lacksLines(file)
        ? versions(file.name)
        : {
            oldFile: { contents: file.deletionLines.join("") },
            newFile: { contents: file.additionLines.join("") },
          };
    return bytes + Buffer.byteLength(oldFile?.contents ?? "") + Buffer.byteLength(newFile.contents);
  }, 0);
  const before = peak();
  const times: number[] = [];
  let first = 0;
  let uncolored = 0;
  for (let run = 0; run <= RUNS; run++) {
    const files = parsePatch(patch);
    const start = performance.now();
    const html = await renderDiff(files, options);
    const time = Math.round(performance.now() - start);
    uncolored = Math.max(uncolored, html.split(NO_COLORS).length - 1);
    if (run === 0) first = time;
    else times.push(time);
  }
  const median = times.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)];
  const megabytes = Math.round(source / 1e5) / 10;
  console.log(
    JSON.stringify({ source: megabytes, first, median, times, uncolored, before, peak: peak() }),
  );
}

/** Measures one diff in a new process. */
function measureAlone(
  path: string,
  diff: number,
  { runtime, colors: input }: Pick<ServerCost, "runtime" | "colors">,
): ServerCost {
  const args = ["--import", "tsx", import.meta.filename, path, String(diff), input];
  const env = { ...process.env, LUMIS_TEST_RUNTIME: runtime };
  const output = execFileSync(process.execPath, args, { encoding: "utf8", env });
  const cost = { from: LARGE_DIFFS[diff]?.from, runtime, colors: input, ...JSON.parse(output) };
  console.log(cost);
  return cost;
}

const wanted = index == null ? null : LARGE_DIFFS[Number(index)];
if (wanted == null) {
  const costs = [...LARGE_DIFFS.keys()].flatMap((diff) => [
    measureAlone(clone, diff, { colors: "files", runtime: "native" }),
    measureAlone(clone, diff, { colors: "files", runtime: "wasm" }),
    measureAlone(clone, diff, { colors: "patch", runtime: "native" }),
    measureAlone(clone, diff, { colors: "patch", runtime: "wasm" }),
  ]);
  const machine = `${cpus()[0]?.model ?? "unknown CPU"}, Node ${process.versions.node}`;
  writeFileSync("proof/12-server.json", `${JSON.stringify({ machine, costs }, null, 2)}\n`);
} else {
  await measure(clone, wanted);
}
