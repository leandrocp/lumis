/**
 * Measures whether files are done sooner when several are highlighted at a time,
 * for the smaller diff of proof 12 with every file in full, and writes the
 * numbers to `12-concurrency.json`. Takes the path of a clone of
 * microsoft/TypeScript with the tags v5.7.3 and v5.8.3. Each row runs in a
 * process of its own, so its peak memory is its own.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { parsePatch, renderDiff } from "../src/index.js";
import type { ConcurrencyCost } from "./12-server-cost.js";
import { LARGE_DIFFS, readTypeScript } from "./typescript.js";

const RUNS = 3;

const [clone, wanted] = process.argv.slice(2);
if (clone == null) throw new Error("Pass the path of a clone of microsoft/TypeScript");

/** One run to load the parsers, and then the median of the next ones. */
async function measure(path: string, atATime: number): Promise<void> {
  const { patch, versions } = readTypeScript(path, LARGE_DIFFS[0]);
  const times: number[] = [];
  let html: string[] = [];
  for (let run = 0; run <= RUNS; run++) {
    const waiting = [...parsePatch(patch).entries()];
    const done: string[] = [];
    const work = async (): Promise<void> => {
      for (let next = waiting.shift(); next != null; next = waiting.shift()) {
        const [index, file] = next;
        done[index] = await renderDiff(file, {
          loadDiffFiles: async ({ name }) => versions(name),
          wholeFileMaxLines: Infinity,
        });
      }
    };
    const start = performance.now();
    await Promise.all(Array.from({ length: atATime }, work));
    times.push(Math.round(performance.now() - start));
    html = done;
  }
  const warm = times.slice(1);
  const cost: ConcurrencyCost = {
    atATime,
    times: warm,
    median: warm.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)] ?? 0,
    peak: Math.round(process.resourceUsage().maxRSS / 1024),
    hash: createHash("sha256").update(html.join("\n")).digest("hex"),
  };
  console.log(JSON.stringify(cost));
}

if (wanted == null) {
  const costs = [1, 2, 4, 8].map((atATime): ConcurrencyCost => {
    const args = ["--import", "tsx", import.meta.filename, clone, String(atATime)];
    const output = execFileSync(process.execPath, args, { encoding: "utf8" });
    console.log(output);
    return JSON.parse(output);
  });
  writeFileSync("proof/12-concurrency.json", `${JSON.stringify(costs, null, 2)}\n`);
} else {
  await measure(clone, Number(wanted));
}
