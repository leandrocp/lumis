/**
 * Measures what the symbols of hunks add to `renderDiff` for the two large diffs
 * of proof 12 and writes the numbers to `12-symbols.json`. Takes the path of a
 * clone of microsoft/TypeScript, as `measure-server.ts` does, and the path of
 * this package at commit 9f03b5cb1, which has no symbols. The three take turns.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import type { SymbolCost } from "./12-server-cost.js";

const ROUNDS = 3;

const [clone, before] = process.argv.slice(2);
if (clone == null || before == null) {
  throw new Error("Pass the path of a clone of microsoft/TypeScript and of the package before");
}

const VARIANTS = [
  { variant: "before", folder: before, symbols: "off" },
  { variant: "on", folder: process.cwd(), symbols: "on" },
  { variant: "off", folder: process.cwd(), symbols: "off" },
] as const;

const costs: SymbolCost[] = [];
for (let round = 0; round < ROUNDS; round++) {
  for (const diff of ["0", "1"]) {
    for (const runtime of ["native", "wasm"] as const) {
      for (const { variant, folder, symbols } of VARIANTS) {
        const args = ["--import", "tsx", "proof/measure-server.ts", clone, diff, "10000", symbols];
        const env = { ...process.env, LUMIS_TEST_RUNTIME: runtime };
        const output = execFileSync(process.execPath, args, {
          cwd: folder,
          encoding: "utf8",
          env,
        });
        const { command, median, peak }: SymbolCost = JSON.parse(output);
        const cost = { command, runtime, variant, median, peak };
        console.log(JSON.stringify(cost));
        costs.push(cost);
      }
    }
  }
}
writeFileSync("proof/12-symbols.json", `${JSON.stringify(costs, null, 2)}\n`);
