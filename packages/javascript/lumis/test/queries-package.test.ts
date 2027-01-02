/**
 * `@lumis-sh/queries` installed beside the parsers: Lumis highlights a language
 * with the entry there that was compiled against the grammar revision of the
 * installed parser, and with the parser package's own queries when there is
 * none.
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

/** Installs `language` without the parser its package should hold. */
function installWithoutParser(language: string, revision: string): void {
  installAtRevision(language, revision);
  const directory = join(project, "node_modules", "@lumis-sh", `wasm-${language}`);
  rmSync(join(directory, `tree-sitter-${language}.wasm`));
}

/** Writes `language`'s file: its entries, or `file` as it is. */
function writeQueries(language: string, file: object[] | string, describes = language): void {
  writeFileSync(
    join(queriesRoot, "queries", `${language}.json`),
    typeof file === "string" ? file : JSON.stringify({ language: describes, entries: file }),
  );
}

beforeAll(() => {
  installAtRevision("json", "json-new");
  installAtRevision("css", "css-old");
  installAtRevision("diff", "diff-new");
  installAtRevision("html", "html-new");
  installAtRevision("python", undefined);
  installAtRevision("ruby", "ruby-new");
  installAtRevision("xml", "xml-new");
  installAtRevision("c", "c-old");
  installAtRevision("bash", "bash-new");
  installWithoutParser("typescript", "typescript-new");
  installWithoutParser("tsx", "tsx-new");

  mkdirSync(join(queriesRoot, "queries"), { recursive: true });
  writeFileSync(
    join(queriesRoot, "package.json"),
    JSON.stringify({
      name: "@lumis-sh/queries",
      version: "0.26.0",
      exports: { "./package.json": "./package.json", "./queries/*.json": "./queries/*.json" },
    }),
  );
  // Every entry colors with `@number` or `@boolean` something the language's
  // own query does not, so the class says which queries ran.
  writeQueries("json", [
    {
      revision: "json-new",
      highlights: "(string) @number",
      outline: "(pair key: (_) @name) @definition.variable",
    },
  ]);
  writeQueries("typescript", [
    {
      revision: "typescript-new",
      highlights: "(identifier) @number",
      outline: "(class_declaration name: (_) @name) @definition.class",
    },
  ]);
  // What a queries package older than the outline query holds.
  writeQueries("tsx", [{ revision: "tsx-new", highlights: "(identifier) @number" }]);
  writeQueries("css", [
    { revision: "css-new", highlights: "(tag_name) @number" },
    { revision: "css-old", highlights: "(tag_name) @boolean" },
  ]);
  writeQueries("c", [
    { revision: "c-new", highlights: "(primitive_type) @number" },
    { revision: "c-previous", highlights: "(primitive_type) @number" },
  ]);
  writeQueries("diff", [{ revision: "diff-new", highlights: "(not_a_diff_node) @number" }]);
  // Injects JSON, whose entry colors a string as a number, into a place the
  // language's own injections query leaves alone. json is installed at another
  // revision than `requires` names, a field queries packages had up to 0.26.5.
  writeQueries("html", [
    {
      revision: "html-new",
      requires: { json: "json-old" },
      highlights: "(tag_name) @constant",
      injections: '((text) @injection.content (#set! injection.language "json"))',
    },
  ]);
  writeQueries("python", [{ revision: "python-new", highlights: "(identifier) @number" }]);
  // Its parser package is imported in a test, never installed.
  writeQueries("rust", [{ revision: "rust-new", highlights: "(identifier) @number" }]);
  writeQueries("bash", [{ revision: "bash-new", format: 2, highlights: "(word) @number" }]);
  writeQueries("ruby", "{");
  writeQueries("xml", [{ revision: "xml-new", highlights: "(Name) @number" }], "html");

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

/** `render`, with json loaded first for the queries that inject it. */
async function renderInjecting(language: string, source: string): Promise<string> {
  const { createHighlighter } = await import("../src/index.js");
  const { htmlLinked } = await import("../src/formatters.js");
  const hl = await createHighlighter({ languages: [] });
  await hl.loadLanguage("json");
  await hl.loadLanguage(language);
  return hl.highlight(source, htmlLinked({ language }));
}

describe("the installed queries package", () => {
  it("supplies the queries for a parser built at the revision they were compiled against", async () => {
    const html = await render("json", '["text"]');

    expect(html).toContain('class="l-number"');
    expect(html).not.toContain('class="l-string"');
  });

  it("gives a parser one revision behind the entry that was compiled against it", async () => {
    const html = await render("css", "a { color: red }");

    expect(html).toContain('class="l-boolean"');
    expect(html).not.toContain('class="l-number"');
  });

  it.each([
    ["c", "none of whose entries was compiled against its revision", "int x;"],
    ["diff", "that the parser rejects", "- old\n+ new"],
    ["python", "read by a parser whose package names no revision", "x = y"],
    ["bash", "whose entry is in a format newer than this runtime reads", "echo hi"],
    ["ruby", "that is not valid JSON", "x = y"],
    ["xml", "that describes another language", "<a/>"],
  ])("leaves %s on its parser's own queries for a file %s", async (language, _, source) => {
    const html = await render(language, source);

    expect(html).toContain('class="l-');
    expect(html).not.toContain('class="l-number"');
  });

  it("runs an entry's injections whatever revision an injected grammar is installed at", async () => {
    const html = await renderInjecting("html", '<p>"text"</p>');

    expect(html).toContain('class="l-constant"');
    expect(html).toContain('class="l-number"');
  });

  it("supplies the outline query", async () => {
    const { createHighlighter } = await import("../src/index.js");
    const hl = await createHighlighter({ languages: [] });
    await hl.loadLanguage("json");
    await hl.loadLanguage("css");

    expect(hl.outline('{"a": 1}', "json").map(({ name }) => name)).toEqual(['"a"']);
    expect(() => hl.outline("a { color: red }", "css")).toThrow("no outline query");
  });

  it("says whether there is an outline query without reading the parser", async () => {
    const { createHighlighter, hasOutline } = await import("../src/index.js");
    const hl = await createHighlighter({ languages: [] });
    await expect(hl.loadLanguage("typescript")).rejects.toThrow(/no such file|could not be/iu);

    expect(await hasOutline("typescript")).toBe(true);
    expect(await hasOutline("ts")).toBe(true);
    expect(await hasOutline("tsx")).toBe(false);
    await expect(hasOutline("go")).rejects.toThrow("@lumis-sh/wasm-go");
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

  // The caller named the parser to run, so nothing says the installed package's
  // revision is the one it was built from.
  it("leaves a language whose parser the caller supplied on its package's queries", async () => {
    const { createHighlighter } = await import("../src/index.js");
    const { htmlLinked } = await import("../src/formatters.js");
    const { languagePackage: _, ...json } = localPackageLanguage("json");
    const hl = await createHighlighter({ languages: [json] });

    const html = hl.highlight('["text"]', htmlLinked({ language: json }));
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
 * `revision`, with the file of `entries` the package imported from
 * `@lumis-sh/queries`. None of these packages is installed, which is what a
 * browser sees.
 */
function importedAtRevision(
  language: string,
  revision: string,
  entries?: object[],
  describes = language,
) {
  const packaged = localPackageLanguage(language);
  return {
    ...packaged,
    languagePackage: {
      ...packaged.languagePackage,
      parser: { ...packaged.languagePackage.parser, revision },
    },
    ...(entries ? { queries: { language: describes, entries } } : {}),
  };
}

async function renderImported(
  language: ReturnType<typeof importedAtRevision>,
  source: string,
  installed: string[] = [],
): Promise<string> {
  const { createHighlighter } = await import("../src/index.js");
  const { htmlLinked } = await import("../src/formatters.js");
  const hl = await createHighlighter({ languages: [language] });
  for (const name of installed) await hl.loadLanguage(name);
  return hl.highlight(source, htmlLinked({ language }));
}

describe("the queries file a parser package imported", () => {
  it("supplies the queries for a parser built at the revision it names", async () => {
    const rust = importedAtRevision("rust", "rust-new", [
      { revision: "rust-new", highlights: "(identifier) @number" },
    ]);

    const html = await renderImported(rust, "let x = y;");
    expect(html).toContain('class="l-number"');
    expect(html).not.toContain('class="l-keyword"');
  });

  // The package's own copy has one. The entry replaces every query the package
  // has, so the two never mix.
  it("has no outline query when its entry does not", async () => {
    const { createHighlighter } = await import("../src/index.js");
    const entry = { revision: "js-new", highlights: "(identifier) @number" };
    const names = async (revision: string, entries: object[]) => {
      const javascript = importedAtRevision("javascript", revision, entries);
      const hl = await createHighlighter({ languages: [javascript] });
      return hl.outline("function f() {}", javascript).map(({ name }) => name);
    };

    await expect(names("js-new", [entry])).rejects.toMatchObject({ code: "no-query" });
    expect(await names("js-old", [entry])).toEqual(["f"]);
  });

  it("gives a parser one revision behind the entry that was compiled against it", async () => {
    const javascript = importedAtRevision("javascript", "js-old", [
      { revision: "js-new", highlights: "(identifier) @string" },
      { revision: "js-old", highlights: "(identifier) @number" },
    ]);

    const html = await renderImported(javascript, "const x = y");
    expect(html).toContain('class="l-number"');
    expect(html).not.toContain('class="l-string"');
  });

  // json is installed at `json-new`, and its entry colors a string as a number.
  it("runs an entry's injections whatever revision an injected grammar is installed at", async () => {
    const javascript = importedAtRevision("javascript", "js-new", [
      {
        revision: "js-new",
        requires: { json: "json-old" },
        highlights: "(identifier) @boolean",
        injections: '((string_fragment) @injection.content (#set! injection.language "json"))',
      },
    ]);

    const html = await renderImported(javascript, "const x = '\"plain\"'", ["json"]);
    expect(html).toContain('class="l-boolean"');
    expect(html).toContain('<span class="l-number">&quot;plain&quot;</span>');
  });

  it.each([
    [
      "none of whose entries was compiled against its revision",
      [
        { revision: "js-newer", highlights: "(identifier) @string" },
        { revision: "js-old", highlights: "(identifier) @string" },
      ],
    ],
    ["that the parser rejects", [{ revision: "js-new", highlights: "(not_a_js_node) @string" }]],
    [
      "that describes another language",
      [{ revision: "js-new", highlights: "(identifier) @string" }],
      "json",
    ],
    ["with an entry that has no highlights query", [{ revision: "js-new" }]],
    ["with no entries", []],
  ])(
    "leaves the language on its package's own queries for a file %s",
    async (_, entries, describes) => {
      const javascript = importedAtRevision("javascript", "js-new", entries, describes);

      const html = await renderImported(javascript, "const x = y");
      expect(html).toContain('class="l-keyword"');
      expect(html).not.toContain('class="l-string"');
    },
  );

  // An entry is matched by grammar revision, which only means something for
  // the parser the catalog names: another package can build `rust` from a
  // fork that kept the revision string.
  it("is left alone for a language its catalog package did not supply", async () => {
    const rust = importedAtRevision("rust", "rust-new", [
      { revision: "rust-new", highlights: "(identifier) @number" },
    ]);
    const forked = {
      ...rust,
      packageName: "@example/wasm-rust",
      languagePackage: { ...rust.languagePackage, packageName: "@example/wasm-rust" },
    };

    const html = await renderImported(forked, "let x = y;");
    expect(html).toContain('class="l-keyword"');
    expect(html).not.toContain('class="l-number"');
  });

  it("is dropped when `withWasm()` attaches a parser that brought none", async () => {
    const { withWasm } = await import("../src/languages.js");
    const attached = withWasm(
      { id: "rust", aliases: [], queries: { stale: true } },
      new Uint8Array(),
    );

    expect(attached).not.toHaveProperty("queries");
  });

  it("travels with the parser that `withWasm()` attaches", async () => {
    const { withWasm } = await import("../src/languages.js");
    const rust = importedAtRevision("rust", "rust-new", [
      { revision: "rust-new", highlights: "(identifier) @number" },
    ]);
    const attached = withWasm({ id: "rust", aliases: [], queries: { stale: true } }, rust);

    expect(attached.queries).toBe(rust.queries);
  });
});
