/** A parser package that is installed and whose parser file is damaged. */
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasOutline } from "@lumis-sh/lumis";
import { afterAll, beforeAll, expect, it } from "vitest";
import { diffFiles, summarize } from "../src/index.js";

const before = process.cwd();
const project = mkdtempSync(join(tmpdir(), "lumis-diffs-"));

beforeAll(() => {
  const parser = realpathSync("node_modules/@lumis-sh/wasm-go");
  const installed = join(project, "node_modules/@lumis-sh");
  cpSync(parser, join(installed, "wasm-go"), { recursive: true });
  cpSync(realpathSync(join(parser, "../queries")), join(installed, "queries"), { recursive: true });
  writeFileSync(join(installed, "wasm-go/tree-sitter-go.wasm"), "damaged");
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "project" }));
  // A parser that compiled before would be read from here.
  process.env["LUMIS_DATA_DIR"] = join(project, "data");
  process.chdir(project);
});

afterAll(() => {
  process.chdir(before);
  rmSync(project, { recursive: true });
});

it("leaves a summary with the line counts and the reason", async () => {
  const code = "package a\n\nfunc Len() int {\n\treturn 1\n}\n";
  const file = diffFiles(
    { name: "a.go", contents: code },
    { name: "a.go", contents: code.replace("1", "2") },
  );
  // The queries are fine, so the failure is the parser's.
  expect(await hasOutline("go")).toBe(true);
  expect((await summarize(file)).files).toMatchObject([
    {
      definitions: [],
      other: { additions: 1, deletions: 1 },
      noSymbols: "parse-failed",
    },
  ]);
});
