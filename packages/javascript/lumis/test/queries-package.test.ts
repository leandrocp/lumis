/**
 * `@lumis-sh/queries` installed beside the parsers: Lumis highlights a language
 * with its entry there when the entry was compiled against the grammar revision
 * of the installed parser, and with the parser package's own queries otherwise.
 *
 * `mise run test-javascript` runs this file on the native addon and on
 * `web-tree-sitter`. The addon reads the package in Rust and the other in
 * TypeScript, so the same expectations here are what pins the two together.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installLocalPackages, localPackageLanguage } from "./wasm.js";

const project = mkdtempSync(join(tmpdir(), "lumis-queries-"));
const queriesRoot = join(project, "node_modules", "@lumis-sh", "queries");
const previousCwd = process.cwd();

/** Installs `language` with a parser built at grammar revision `revision`. */
function installAtRevision(language: string, revision: string | undefined): void {
  const manifest = installLocalPackages(project, [language])[`@lumis-sh/wasm-${language}`];
  if (manifest === undefined) throw new Error(`${language} was not installed`);
  const metadata = JSON.parse(readFileSync(manifest, "utf8")) as { parser: object };
  writeFileSync(
    manifest,
    JSON.stringify({ ...metadata, parser: { ...metadata.parser, revision } }),
  );
}

function writeQueries(language: string, entry: object | string): void {
  writeFileSync(
    join(queriesRoot, "queries", `${language}.json`),
    typeof entry === "string" ? entry : JSON.stringify({ language, ...entry }),
  );
}

beforeAll(() => {
  installAtRevision("json", "json-new");
  installAtRevision("css", "css-old");
  installAtRevision("diff", "diff-new");
  installAtRevision("lua", "lua-new");
  installAtRevision("html", "html-new");
  installAtRevision("python", undefined);
  installAtRevision("ruby", "ruby-new");
  installAtRevision("xml", "xml-new");
  installAtRevision("dockerfile", "dockerfile-new");
  installAtRevision("c", "c-old");

  mkdirSync(join(queriesRoot, "queries"), { recursive: true });
  writeFileSync(
    join(queriesRoot, "package.json"),
    JSON.stringify({
      name: "@lumis-sh/queries",
      version: "0.26.0",
      exports: { "./package.json": "./package.json", "./queries/*.json": "./queries/*.json" },
    }),
  );
  // Every entry colors with `@number` something the language's own query does
  // not, so the class says which queries ran.
  writeQueries("json", { revision: "json-new", highlights: "(string) @number" });
  writeQueries("css", { revision: "css-new", highlights: "(tag_name) @number" });
  writeQueries("diff", { revision: "diff-new", highlights: "(not_a_diff_node) @number" });
  writeQueries("lua", {
    revision: "lua-new",
    requires: { json: "json-old" },
    highlights: "(identifier) @number",
  });
  writeQueries("html", {
    revision: "html-new",
    // json is installed at this revision, and haskell is not installed.
    requires: { json: "json-new", haskell: "haskell-new" },
    highlights: "(tag_name) @number",
  });
  writeQueries("python", { revision: "python-new", highlights: "(identifier) @number" });
  // Its parser package is imported in a test, never installed.
  writeQueries("rust", { revision: "rust-new", highlights: "(identifier) @number" });
  writeQueries("dockerfile", {
    revision: "dockerfile-new",
    requires: { c: "c-new" },
    highlights: "(comment) @number",
  });
  writeQueries("ruby", "{");
  // Describes another language than the file is named for.
  writeQueries("xml", { language: "html", revision: "xml-new", highlights: "(Name) @number" });

  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "host" }));
  process.env.LUMIS_DATA_DIR = mkdtempSync(join(tmpdir(), "lumis-queries-data-"));
  process.chdir(project);
});

afterAll(() => {
  process.chdir(previousCwd);
});

async function render(language: string, source: string, options: object = {}): Promise<string> {
  const { createHighlighter } = await import("../src/index.js");
  const { htmlLinked } = await import("../src/formatters.js");
  const hl = await createHighlighter({ languages: [], ...options });
  await hl.loadLanguage(language);
  return hl.highlight(source, htmlLinked({ language }));
}

describe("the installed queries package", () => {
  it("supplies the queries for a parser built at the revision they were compiled against", async () => {
    const html = await render("json", '["text"]');

    expect(html).toContain('class="l-number"');
    expect(html).not.toContain('class="l-string"');
  });

  it.each([
    ["css", "a { color: red }", "compiled against another revision"],
    ["diff", "- old\n+ new", "that the parser rejects"],
    ["lua", "local x = y", "derived beside a grammar installed at another revision"],
    ["python", "x = y", "for a parser whose package names no revision"],
    ["ruby", "x = y", "that is not valid JSON"],
    ["xml", "<a/>", "that describes another language"],
  ])("leaves %s on its parser's own queries for an entry %s", async (language, source) => {
    const html = await render(language, source);

    expect(html).toContain('class="l-');
    expect(html).not.toContain('class="l-number"');
  });

  it("applies an entry whose required grammars are installed at that revision or not at all", async () => {
    expect(await render("html", "<p>text</p>")).toContain('class="l-number"');
  });

  // An installed parser whose manifest is gone cannot load, so it runs no
  // queries for the entry to disagree with, whatever revision it was built at.
  it("applies an entry when a required grammar's manifest can no longer be read", async () => {
    await render("json", "1");
    rmSync(join(project, "node_modules", "@lumis-sh", "wasm-c", "lumis.json"));

    expect(await render("dockerfile", "# note")).toContain('class="l-number"');
  });

  it("applies to a language imported from its installed package", async () => {
    const { createHighlighter } = await import("../src/index.js");
    const { htmlLinked } = await import("../src/formatters.js");
    const json = localPackageLanguage("json");
    const hl = await createHighlighter({ languages: [json] });

    expect(hl.highlight('["text"]', htmlLinked({ language: json }))).toContain('class="l-number"');
  });

  // A resolver says where packages come from, so its package's queries are
  // the ones to run, even for a parser at the revision an entry names.
  it("gives way to a resolver the caller configured", async () => {
    const installed = readFileSync(
      join(project, "node_modules", "@lumis-sh", "wasm-json", "lumis.json"),
    );
    const html = await render("json", '["text"]', {
      languagePackageResolver: () => `data:application/json;base64,${installed.toString("base64")}`,
    });

    expect(html).toContain('class="l-string"');
    expect(html).not.toContain('class="l-number"');
  });

  it("leaves a language imported from a package that is not installed on that package's queries", async () => {
    const html = await renderImported(importedAtRevision("rust", "rust-new"), "let x = y;");

    expect(html).toContain('class="l-keyword"');
    expect(html).not.toContain('class="l-number"');
  });
});

/**
 * `language` as its parser package exports it, built at grammar revision
 * `revision`, with the entry the package imported from `@lumis-sh/queries`.
 * None of these packages is installed, which is what a browser sees.
 */
function importedAtRevision(language: string, revision: string, entry?: object) {
  const packaged = localPackageLanguage(language);
  return {
    ...packaged,
    languagePackage: {
      ...packaged.languagePackage,
      parser: { ...packaged.languagePackage.parser, revision },
    },
    ...(entry ? { queries: { language, ...entry } } : {}),
  };
}

async function renderImported(
  language: ReturnType<typeof importedAtRevision>,
  source: string,
): Promise<string> {
  const { createHighlighter } = await import("../src/index.js");
  const { htmlLinked } = await import("../src/formatters.js");
  const hl = await createHighlighter({ languages: [language] });
  return hl.highlight(source, htmlLinked({ language }));
}

describe("the queries entry a parser package imported", () => {
  // json is installed at `json-new`, and Node can read that. A browser reads
  // no installed package, so there an entry applies whatever it requires.
  it("supplies the queries for a parser built at the revision it names", async () => {
    const rust = importedAtRevision("rust", "rust-new", {
      revision: "rust-new",
      requires: { json: "json-new" },
      highlights: "(identifier) @number",
    });

    const html = await renderImported(rust, "let x = y;");
    expect(html).toContain('class="l-number"');
    expect(html).not.toContain('class="l-keyword"');
  });

  it.each([
    [
      "compiled against another revision",
      { revision: "js-old", highlights: "(identifier) @string" },
    ],
    ["that the parser rejects", { revision: "js-new", highlights: "(not_a_js_node) @string" }],
    [
      "that describes another language",
      { language: "json", revision: "js-new", highlights: "(identifier) @string" },
    ],
    ["without a highlights query", { revision: "js-new" }],
    [
      "derived beside a grammar installed at another revision",
      { revision: "js-new", requires: { json: "json-old" }, highlights: "(identifier) @string" },
    ],
  ])("leaves the language on its package's own queries for an entry %s", async (_, entry) => {
    const javascript = importedAtRevision("javascript", "js-new", entry);

    const html = await renderImported(javascript, "const x = y");
    expect(html).toContain('class="l-keyword"');
    expect(html).not.toContain('class="l-string"');
  });

  it("travels with the parser that `withWasm()` attaches", async () => {
    const { withWasm } = await import("../src/languages.js");
    const rust = importedAtRevision("rust", "rust-new", {
      revision: "rust-new",
      highlights: "(identifier) @number",
    });
    const attached = withWasm({ id: "rust", aliases: [], queries: { stale: true } }, rust);

    expect(attached.queries).toBe(rust.queries);
  });
});
