// @vitest-environment jsdom
/** The definition that each hunk is in. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { outline, OutlineError } from "@lumis-sh/lumis";
import { describe, expect, it, vi } from "vitest";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { OUTLINED_LANGUAGES } from "../src/symbols.js";
import { commitFile, commitPatch, patchOf } from "./fixture.js";

vi.mock(import("@lumis-sh/lumis"), async (load) => {
  const lumis = await load();
  return { ...lumis, outline: vi.fn<typeof lumis.outline>(lumis.outline) };
});

function diff(before: string, after: string, name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: before }, { name, contents: after });
}

/** The path that a hunk names in its attribute, and what it shows behind `@@`. */
async function headings(
  files: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions = {},
): Promise<[path: string | null, text: string][]> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(files, options);
  return [...page.querySelectorAll(".ldf-hunk")].map((row) => [
    row.getAttribute("data-lumis-diffs-symbol"),
    (row.textContent ?? "").trim().replace(/^@@ .*? @@ ?/u, ""),
  ]);
}

/**
 * Written by hand from the source of each version, without `outline()`: the
 * named definitions around the first added line of each hunk that is in one, or
 * around the first removed line that is in one.
 */
const COMMITS: readonly (readonly [
  commit: string,
  paths: Readonly<Record<string, readonly (string | null)[]>>,
])[] = [
  [
    "605f3b65d",
    {
      "crates/lumis-core/src/formatter/html.rs": [
        // Starts with the documentation of the function.
        "light_dark",
        "push_light_dark_inline_styles",
        "multi_themes_pre_style",
        "tests › light_dark_writes_a_shared_non_color_property_as_a_plain_declaration",
        "tests › light_dark_drops_a_non_color_property_both_themes_leave_at_its_initial_value",
        "tests › light_dark_leaves_a_disputed_non_color_property_to_variables_alone",
        "tests › test_open_multi_themes_pre_tag_with_light_dark",
      ],
      "crates/lumis-core/src/formatter/html_multi_themes.rs": [
        "HtmlMultiThemes › light_dark_highlight_style",
        "tests › render_uses_multi_themes_pre_tag_helper",
        "tests › theme_highlight_lines_follow_the_colour_scheme",
      ],
      // Starts with the documentation.
      "packages/javascript/lumis/src/core/light-dark.ts": ["lightDark"],
      "packages/javascript/lumis/src/formatter/html-multi-themes.ts": [
        null,
        "lightDarkHighlightStyle",
      ],
      "packages/javascript/lumis/src/formatter/html.ts": [
        null,
        "appendLightDarkStyles",
        "lightDarkPreStyles",
      ],
    },
  ],
  [
    "bf430e6fb",
    {
      "packages/javascript/lumis/src/core/native-languages.ts": [
        null,
        null,
        "createNativeLanguagesModule › NativeHighlighterRuntime › loadThroughAddon › define",
        "createNativeLanguagesModule › NativeHighlighterRuntime › outline",
      ],
    },
  ],
  [
    "rich-b17c616",
    {
      "rich/logging.py": [
        null,
        "RichHandler › emit",
        "RichHandler › render_message",
        "RichHandler › render",
        "RichHandler › render",
      ],
    },
  ],
  [
    "testify-82767ae",
    {
      // The first hunk only removes, so its path comes from the old file.
      "suite/suite.go": ["allTestsFilter", "test", "Run", "Run", "runTests"],
    },
  ],
];

describe.each(COMMITS)("the hunks of %s", (commit, paths) => {
  it.each(Object.entries(paths))("name what they change in %s", async (name, expected) => {
    const patch = commit === "605f3b65d" ? commitPatch : patchOf(commit);
    const file = parsePatch(patch).find((other) => other.name === name);
    if (file == null) throw new Error(`${commit} has no ${name}`);
    const git = file.hunks.map((hunk) => hunk.hunkContext ?? "");

    const shown = await headings(file, {
      loadDiffFiles: async () => ({
        oldFile: { name, contents: commitFile("before", name, commit) },
        newFile: { name, contents: commitFile("after", name, commit) },
      }),
    });

    expect(shown.map(([path]) => path)).toEqual(expected);
    // Git's text stays where there is no path.
    expect(shown.map(([, text]) => text)).toEqual(
      expected.map((path, index) => path ?? git[index]),
    );
  });
});

/** Why each file has no symbols, or null where it says nothing. */
async function reasons(
  files: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions = {},
): Promise<(string | null)[]> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(files, options);
  return [...page.querySelectorAll(".ldf-file")].map((file) =>
    file.getAttribute("data-lumis-diffs-no-symbols"),
  );
}

/** Two classes with the same method, and something else in the first one. */
const twoClasses = (body: string, error: string): string =>
  `class A {\n  ok() {\n    ${body};\n  }\n${error}}\nclass B {\n  ok() {\n    ${body};\n  }\n}\n`;

describe("the symbol of a hunk", () => {
  it("comes from the old file when the hunk only removes", async () => {
    const before = "function gone() {\n  a();\n}\nfunction kept() {\n  b();\n}\n";
    const after = "function kept() {\n  b();\n}\n";
    expect(await headings(diff(before, after))).toEqual([["gone", "gone"]]);
  });

  it("comes from the first changed line in a definition, past those outside of all", async () => {
    const kept = "function kept() {}\n";
    const added = "// About one.\nfunction one() {}\n\nfunction two() {}\n";
    expect(await headings(diff(kept, kept + added))).toEqual([["one", "one"]]);
    expect(await headings(diff(kept + added, kept))).toEqual([["one", "one"]]);
    // The one added line is an import, and a removed one is in a function.
    expect(await headings(diff(kept + added, `import "a";\n${kept}`))).toEqual([["one", "one"]]);
    expect(await headings(diff(kept, `import "a";\n${kept}`))).toEqual([[null, ""]]);
  });

  it("is that of the first added line, also after a removed one", async () => {
    const before = "function one() {\n  a();\n  b();\n}\nfunction two() {\n  c();\n}\n";
    const after = "function one() {\n  b();\n}\nfunction two() {\n  c();\n  d();\n}\n";
    expect(await headings(diff(before, after))).toEqual([["two", "two"]]);
  });

  it("is missing when the definition or one around it has a syntax error", async () => {
    const broken = "  bad() {\n    let = = ;\n  }\n\n\n\n\n\n\n\n\n";
    const fixed = broken.replace("let = = ;", "let a = 1;");

    expect(await headings(diff(twoClasses("1", broken), twoClasses("2", broken)))).toEqual([
      [null, ""],
      ["B › ok", "B › ok"],
    ]);
    expect(await headings(diff(twoClasses("1", fixed), twoClasses("2", fixed)))).toEqual([
      ["A › ok", "A › ok"],
      ["B › ok", "B › ok"],
    ]);
  });

  it("does not pass a definition with a syntax error to name the next one", async () => {
    const after = "function bad() {\n  let b = 2;\n}\nfunction good() {\n  let a = 2;\n}\n";
    const before = after.replaceAll("2", "1");
    expect(await headings(diff(before, after))).toEqual([["bad", "bad"]]);
    expect(await headings(diff(before, after.replace("let b", "let =")))).toEqual([[null, ""]]);
  });

  it("is missing when only the old version has definitions to name", async () => {
    const before = "function f() {\n  a();\n}\n";
    vi.mocked(outline).mockRejectedValueOnce(new OutlineError("time-limit", "typescript"));
    expect(await headings(diff(before, before.replace("a", "b")))).toEqual([[null, ""]]);
  });

  it("is missing for a line that two definitions share", async () => {
    expect(await headings(diff("const a = 1, b = 2;\n", "const a = 1, b = 3;\n"))).toEqual([
      [null, ""],
    ]);
  });

  it("is on the left of a split view, and stays above wholeFileMaxLines", async () => {
    const file = diff("function f() {\n  a();\n}\n", "function f() {\n  b();\n}\n");
    expect(await headings(file, { diffStyle: "split" })).toEqual([
      ["f", "f"],
      [null, ""],
    ]);
    expect(await headings(file, { wholeFileMaxLines: 0 })).toEqual([["f", "f"]]);
  });

  it("is that of the definition when only its comment changes", async () => {
    const before = "function one() {}\n\n// A.\n// B.\nfunction two() {}\n";
    expect(await headings(diff(before, before.replace("A.", "C.")))).toEqual([["two", "two"]]);
    const apart = before.replace("B.\n", "B.\n\n");
    expect(await headings(diff(apart, apart.replace("A.", "C.")))).toEqual([[null, ""]]);
  });

  it("has the type of a method that is outside of it", async () => {
    const before = "package a\n\nfunc (a ByAge) Len() int {\n\treturn 1\n}\n";
    expect(await headings(diff(before, before.replace("1", "2"), "a.go"))).toEqual([
      ["ByAge › Len", "ByAge › Len"],
    ]);
  });

  it("has the names of a test and of its group", async () => {
    const before = `defmodule MyApp.StoreTest do
  describe "load/1" do
    test "loads a user" do
      assert load(7) == 1
    end
  end
end
`;
    const path = "MyApp.StoreTest › load/1 › loads a user";
    expect(await headings(diff(before, before.replace("== 1", "== 2"), "store_test.exs"))).toEqual([
      [path, path],
    ]);
  });

  it("stays text in the header and in the attribute", async () => {
    const name = `"><img src=x onerror=alert(1)>`;
    const code = (value: number): string => `class A {\n  '${name}'() {\n    ${value};\n  }\n}\n`;
    const [[path, text] = []] = await headings(diff(code(1), code(2)));
    expect(path).toContain(name);
    expect(text).toBe(path);
  });
});

describe("a file without symbols", () => {
  const change = "function f() {\n  a();\n}\n";
  const file = diff(change, change.replace("a", "b"));

  it("says that only its patch is known", async () => {
    const files = parsePatch(commitPatch).filter(({ type }) => type === "change");
    expect(files.length).toBeGreaterThan(10);
    expect(new Set(await reasons(files))).toEqual(new Set(["patch"]));
  });

  it("says that Lumis has no query for its language, without a call of outline()", async () => {
    vi.mocked(outline).mockClear();
    expect(await reasons([diff("a {}\n", "b {}\n", "a.css"), diff("a\n", "b\n", "a.txt")])).toEqual(
      ["no-query", "no-query"],
    );
    expect(outline).not.toHaveBeenCalled();
  });

  it("says when the installed queries are too old, and why outline() failed", async () => {
    for (const [code, reason] of [
      ["no-query", "old-queries"],
      ["parse-failed", "parse-failed"],
      ["time-limit", "time-limit"],
      ["match-limit", "match-limit"],
    ] as const) {
      vi.mocked(outline).mockRejectedValueOnce(new OutlineError(code, "typescript"));
      expect(await reasons(file)).toEqual([reason]);
    }
    vi.mocked(outline).mockRejectedValueOnce(new Error("something else"));
    expect(await reasons(file)).toEqual(["parse-failed"]);
  });

  it("is as git has it with disableSymbols, without a call and without a reason", async () => {
    const files = [...parsePatch(commitPatch), file];
    vi.mocked(outline).mockClear();

    expect(new Set(await reasons(files, { disableSymbols: true }))).toEqual(new Set([null]));
    expect(await headings(files, { disableSymbols: true })).toEqual(
      files.flatMap(({ hunks }) => hunks.map(({ hunkContext = "" }) => [null, hunkContext])),
    );
    expect(outline).not.toHaveBeenCalled();
  });

  it("is parsed once in each version that has a line in the diff", async () => {
    vi.mocked(outline).mockClear();
    await renderDiff([file, diff(change, ""), diff(`${change}a();\n`, change)]);
    expect(vi.mocked(outline).mock.calls.map(([source]) => source)).toEqual([
      change.replace("a", "b"),
      change,
      change,
      `${change}a();\n`,
      change,
    ]);
  });

  it("says nothing when it has symbols, or nothing to name", async () => {
    expect(await reasons([file, diff(change, change)])).toEqual([null, null]);
  });

  it("knows the languages that the installed queries have an outline for", () => {
    const fromLumis = createRequire(import.meta.resolve("@lumis-sh/wasm-typescript"));
    const read = (path: string): string =>
      readFileSync(fromLumis.resolve(`@lumis-sh/queries/${path}.json`), "utf8");
    const { lumis }: { lumis: { languages: string[] } } = JSON.parse(read("package"));
    const hasOutline = (id: string): boolean => {
      const { entries }: { entries: { outline?: string }[] } = JSON.parse(read(`queries/${id}`));
      return entries.some((entry) => entry.outline != null);
    };

    expect(lumis.languages.length).toBeGreaterThan(100);
    expect(lumis.languages.filter((id) => hasOutline(id)).toSorted()).toEqual(
      [...OUTLINED_LANGUAGES].toSorted(),
    );
  });
});
