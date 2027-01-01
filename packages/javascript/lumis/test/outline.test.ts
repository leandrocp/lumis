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
import { createHighlighter, outline, OutlineError, type Highlighter } from "../src/index.js";
import * as languages from "../src/languages.js";
import { asFixture, parsersFor, pathsOf, type OutlineFixture } from "./outline-fixture.js";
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
        kind: "function",
        range: { start: 6, end: 19 },
        lines: [1, 1],
        hasError: false,
      },
      {
        name: "f",
        kind: "function",
        range: { start: 21, end: 36 },
        lines: [2, 2],
        hasError: false,
      },
    ]);
    await expect(outline("text", "plaintext")).rejects.toMatchObject({ code: "no-query" });
  });

  it.each([
    ["its parser rejects", "(not_a_json_node) @definition.class"],
    ["that names a kind this runtime does not know", "(pair key: (_) @name) @definition.gizmo"],
  ])("counts a query %s as none", async (_, query) => {
    const language = jsonWithOutline(query);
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
