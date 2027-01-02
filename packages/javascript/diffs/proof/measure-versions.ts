/**
 * Measures `renderDiff` of three versions of this package, with the names of
 * definitions and without, for the two large diffs of proof 12, and writes the
 * numbers to `12-versions.json`. Takes the path of a clone of microsoft/TypeScript,
 * as `measure-server.ts` does, then the path of this package at commit 901b598fb,
 * which colors every line of a file, and at commit cddba4666, which colors the shown
 * lines of files up to 10,000 lines. All of them take turns.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import type { VersionCost } from "./12-server-cost.js";

const ROUNDS = 3;

const [clone, every, short] = process.argv.slice(2);
if (clone == null || every == null || short == null) {
  throw new Error("Pass the path of a clone of microsoft/TypeScript and of two older versions");
}

/** The older versions color a file above the limit hunk by hunk. */
const VERSIONS = [
  { version: "every line, up to 10,000 lines", folder: every, colors: "10000" },
  { version: "shown lines, up to 10,000 lines", folder: short, colors: "10000" },
  { version: "shown lines of every file", folder: process.cwd(), colors: "whole" },
] as const;

const env = { ...process.env, LUMIS_TEST_RUNTIME: "native" };
const costs: VersionCost[] = [];
for (let round = 0; round < ROUNDS; round++) {
  for (const diff of ["0", "1"]) {
    for (const symbols of ["off", "on"] as const) {
      for (const { version, folder, colors } of VERSIONS) {
        const args = ["--import", "tsx", "proof/measure-server.ts", clone, diff, colors, symbols];
        const output = execFileSync(process.execPath, args, {
          cwd: folder,
          encoding: "utf8",
          env,
        });
        const { command, median, peak }: VersionCost = JSON.parse(output);
        const cost = { command, version, symbols, median, peak };
        console.log(JSON.stringify(cost));
        costs.push(cost);
      }
    }
  }
}
writeFileSync("proof/12-versions.json", `${JSON.stringify(costs, null, 2)}\n`);
