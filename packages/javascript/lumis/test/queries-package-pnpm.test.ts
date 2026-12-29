/**
 * `@lumis-sh/queries` where pnpm puts a dependency only a parser package
 * declares: beside that parser in the virtual store, out of the application's
 * reach. A language loaded by name finds it there, as an imported one does.
 *
 * Its own file because the installed packages are discovered once per process.
 */
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { installLocalPackages } from "./wasm.js";

const project = mkdtempSync(join(tmpdir(), "lumis-queries-pnpm-"));
const previousCwd = process.cwd();

beforeAll(() => {
  const virtual = join(project, "node_modules", ".pnpm", "@lumis-sh+wasm-json@0.26.0");
  const manifest = installLocalPackages(virtual, ["json"])["@lumis-sh/wasm-json"];
  if (manifest === undefined) throw new Error("json was not installed");
  const metadata = JSON.parse(readFileSync(manifest, "utf8")) as { parser: object };
  writeFileSync(
    manifest,
    JSON.stringify({ ...metadata, parser: { ...metadata.parser, revision: "json-new" } }),
  );

  const queries = join(virtual, "node_modules", "@lumis-sh", "queries");
  mkdirSync(join(queries, "queries"), { recursive: true });
  writeFileSync(
    join(queries, "package.json"),
    JSON.stringify({
      name: "@lumis-sh/queries",
      version: "0.26.0",
      exports: { "./package.json": "./package.json", "./queries/*.json": "./queries/*.json" },
    }),
  );
  writeFileSync(
    join(queries, "queries", "json.json"),
    JSON.stringify({
      language: "json",
      entries: [{ revision: "json-new", highlights: "(string) @number" }],
    }),
  );

  mkdirSync(join(project, "node_modules", "@lumis-sh"), { recursive: true });
  symlinkSync(
    join(virtual, "node_modules", "@lumis-sh", "wasm-json"),
    join(project, "node_modules", "@lumis-sh", "wasm-json"),
    "junction",
  );
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "host" }));
  process.env.LUMIS_DATA_DIR = mkdtempSync(join(tmpdir(), "lumis-queries-pnpm-data-"));
  process.chdir(project);
});

afterAll(() => {
  process.chdir(previousCwd);
});

it("reads the queries package a parser package brought, for a language loaded by name", async () => {
  const { createHighlighter } = await import("../src/index.js");
  const { htmlLinked } = await import("../src/formatters.js");
  const hl = await createHighlighter({ languages: [] });
  await hl.loadLanguage("json");

  const html = hl.highlight('["text"]', htmlLinked({ language: "json" }));
  expect(html).toContain('class="l-number"');
  expect(html).not.toContain('class="l-string"');
});
