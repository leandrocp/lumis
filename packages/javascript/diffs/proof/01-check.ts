import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { pre, proofPage, table } from "./page.js";

const GATES = ["typecheck", "fmt:check", "lint", "test"];

const PROBE = `export function probe(name: string | null, lines: readonly string[], input: any): string {
  if (name) return lines[0]!;
  return String(input);
}
export const missing = undefined;
`;

function pnpm(...args: string[]): { status: number | null; stdout: string } {
  return spawnSync("pnpm", args, { encoding: "utf8" });
}

/** What the package's own lint command says about a file with every banned pattern. */
function lintProbe(): string {
  const probe = "src/lint-probe.ts";
  writeFileSync(probe, PROBE);
  try {
    const { stdout } = pnpm("run", "--silent", "lint", "--format", "unix");
    return stdout
      .split("\n")
      .filter((line) => line.startsWith(probe))
      .sort()
      .join("\n");
  } finally {
    rmSync(probe);
  }
}

export function check(): string {
  const gates = GATES.map((name) => {
    const { status, stdout } = pnpm("run", "--silent", name);
    if (stdout.includes("No test files found")) return [name, "has no tests to run yet"];
    return [name, status === 0 ? "passes" : `fails with exit code ${status}`];
  });

  return proofPage(
    "One command gates every commit",
    "The four steps of pnpm --filter @lumis-sh/diffs run check, and the lint step on a file that breaks the package's rules.",
    `<h2>check on this commit</h2>${table(["Step", "Result"], gates)}
     <h2>A file with each banned pattern</h2>${pre(PROBE)}
     <h2>What lint says about it</h2>${pre(lintProbe())}`,
  );
}
