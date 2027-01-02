/**
 * `outline` against the cases Rust defines.
 *
 * `mise run test-javascript` runs this file on the native addon and on
 * `web-tree-sitter`. The addon runs the Rust engine and the other a port of it,
 * so the same expectations here are what pins the two together.
 * `test/browser/outline.spec.ts` runs the same cases in browsers.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createHighlighter,
  hasOutline,
  outline,
  OutlineError,
  type Highlighter,
} from "../src/index.js";
import * as languages from "../src/languages.js";
import {
  asFixture,
  oneOfEach,
  parsersFor,
  pathsOf,
  type OutlineFixture,
} from "./outline-fixture.js";
import {
  configureLocalWasmResolver,
  localLanguagePackageResolver,
  localPackageLanguage,
} from "./wasm.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../../../fixtures/outline.json", import.meta.url), "utf8"),
) as OutlineFixture;

const numbers = (count: number): string => `[${"1,".repeat(count)}true]`;

/** json as its parser package exports it, with `query` as its outline query. */
function jsonWithOutline(query: string): ReturnType<typeof localPackageLanguage> {
  const json = localPackageLanguage("json");
  const packaged = json.languagePackage.languages.json;
  return {
    ...json,
    languagePackage: {
      ...json.languagePackage,
      languages: { json: { ...packaged, outline: query } },
    },
  };
}

describe("outline", () => {
  let hl: Highlighter;

  beforeAll(async () => {
    hl = await createHighlighter({
      languages: parsersFor(fixture).map((id) => localPackageLanguage(id)),
    });
  });

  it("loads the shared cases", () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(15);
  });

  it.each(fixture.cases)("matches the fixture for $language $name", (expected) => {
    const definitions = hl.outline(expected.source, expected.language);
    expect(asFixture(definitions)).toEqual(expected.definitions);
    expect(pathsOf(definitions, expected.source)).toEqual(expected.paths);
  });

  it.each(fixture.no_query)("says that %s has no outline query", (id) => {
    expect(() => hl.outline("{}", id)).toThrow(new OutlineError("no-query", id));
  });

  it("loads the language of a one-off call", async () => {
    languages.configurePackageResolver(localLanguagePackageResolver);
    configureLocalWasmResolver(["javascript"]);

    const source = "const é = () => {};\nfunction f() {}\n";
    expect(await outline(source, "js")).toEqual([
      {
        name: "é",
        nameRange: { start: 6, end: 8 },
        kind: "function",
        range: { start: 6, end: 19 },
        lines: [1, 1],
        hasError: false,
      },
      {
        name: "f",
        nameRange: { start: 30, end: 31 },
        kind: "function",
        range: { start: 21, end: 36 },
        lines: [2, 2],
        hasError: false,
      },
    ]);
    await expect(outline("text", "plaintext")).rejects.toMatchObject({ code: "no-query" });
  });

  it("is announced by hasOutline for every language that has it", async () => {
    const outlined = parsersFor(fixture).filter((id) => !fixture.no_query.includes(id));
    expect(outlined.length).toBeGreaterThanOrEqual(8);

    for (const id of outlined) {
      expect(await hasOutline(localPackageLanguage(id)), id).toBe(true);
    }
    for (const id of [...fixture.no_query, "not-a-language"]) {
      const installed = id === "json" ? localPackageLanguage(id) : id;
      expect(await hasOutline(installed), id).toBe(false);
    }
  });

  it("is announced by hasOutline for the language loaded under a name", async () => {
    languages.configurePackageResolver(localLanguagePackageResolver);
    expect(await hasOutline("json")).toBe(false);

    await outline("{}", jsonWithOutline("(pair key: (_) @name) @definition.variable"));
    expect(await hasOutline("json")).toBe(true);
  });

  it("keeps a definition whose kind it does not know", async () => {
    const { query, source, definitions, paths } = fixture.unknown_kind;
    const language = jsonWithOutline(query);
    const custom = await createHighlighter({ languages: [language] });

    const found = custom.outline(source, language);
    expect(asFixture(found)).toEqual(definitions);
    expect(pathsOf(found, source)).toEqual(paths);
  });

  it("knows every kind", async () => {
    const { query, source } = oneOfEach(fixture.kinds);
    const language = jsonWithOutline(query);
    const custom = await createHighlighter({ languages: [language] });

    const found = custom.outline(source, language);
    expect(found.map(({ name }) => name)).toEqual(fixture.kinds);
    expect(found.map(({ kind }) => kind)).toEqual(fixture.kinds);
  });

  it("counts a query its parser rejects as none", async () => {
    const language = jsonWithOutline("(not_a_json_node) @definition.class");
    const custom = await createHighlighter({ languages: [language] });

    expect(() => custom.outline('{"a": 1}', language)).toThrow(
      new OutlineError("no-query", "json"),
    );
  });

  // Every pattern keeps one match in progress for each number until the `true`.
  it("fails rather than leave out definitions the match limit dropped", async () => {
    const pattern = "(array (number) @name (true)) @definition.variable\n";
    const language = jsonWithOutline(pattern.repeat(100));

    const custom = await createHighlighter({ languages: [language] });
    expect(custom.outline(numbers(50), language)).toHaveLength(50);
    expect(() => custom.outline(numbers(100), language)).toThrow(
      new OutlineError("match-limit", "json"),
    );
  });
});
