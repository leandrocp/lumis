/** What a diff changes, counted by definition. */
import { describe, expect, it, vi } from "vitest";
import { diffFiles, parsePatch, summarize, summaryToMarkdown } from "../src/index.js";
import type {
  DiffSummary,
  FileDiffContentsLoader,
  FileDiffMetadata,
  FileSummary,
  LineCounts,
} from "../src/index.js";
import { commitFile, commitPatch, gitCases, patchOf } from "./fixture.js";

function diff(before: string, after: string, name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: before }, { name, contents: after });
}

async function summarizeCommit(commit: string, patch = patchOf(commit)): Promise<DiffSummary> {
  return summarize(parsePatch(patch), {
    loadDiffFiles: async ({ name }) => ({
      oldFile: { name, contents: commitFile("before", name, commit) },
      newFile: { name, contents: commitFile("after", name, commit) },
    }),
  });
}

/** Each definition as `kind path +added -removed`. */
function definitionsOf({ definitions }: FileSummary): string[] {
  return definitions.map(
    ({ kind, path, additions, deletions }) =>
      `${kind} ${path.join(" › ")} +${additions} -${deletions}`,
  );
}

/** The `+` and `-` lines of each file of a patch, without a parser of this package. */
function signs(patch: string): LineCounts[] {
  return patch
    .split(/^diff --git .*\n/mu)
    .slice(1)
    .map((file) => {
      const lines = file.slice(file.search(/^@@/mu)).split("\n");
      const count = (sign: string): number => lines.filter((line) => line.startsWith(sign)).length;
      return { additions: count("+"), deletions: count("-") };
    });
}

/** Counted by hand in the patch of each commit, with the source of both versions beside it. */
const COMMITS = [
  {
    commit: "testify-82767ae",
    definitions: [
      "function allTestsFilter +0 -1",
      "type test +4 -0",
      "function Run +4 -4",
      "function runTests +2 -10",
      "interface runner +0 -2",
      "method runner › Run +0 -1",
    ],
    // The empty lines around a new and a removed type.
    other: { additions: 1, deletions: 1 },
    total: { additions: 11, deletions: 19 },
  },
  {
    commit: "rich-b17c616",
    definitions: [
      "method RichHandler › emit +2 -0",
      "method RichHandler › render_message +1 -1",
      "method RichHandler › render +3 -3",
    ],
    // The imports.
    other: { additions: 12, deletions: 6 },
    total: { additions: 18, deletions: 10 },
  },
];

describe("summarize", () => {
  it.each(COMMITS)(
    "counts the lines of each definition in $commit",
    async ({ commit, definitions, other, total }) => {
      const summary = await summarizeCommit(commit);
      const [file] = summary.files;
      if (file == null) throw new Error("No file");

      expect(definitionsOf(file)).toEqual(definitions);
      expect(file).toMatchObject({ ...total, other, noSymbols: null });
      expect(summary).toMatchObject(total);
    },
  );

  it("counts every line of every file of a commit once", async () => {
    const { files } = await summarizeCommit("605f3b65d", commitPatch);

    expect(files).toHaveLength(17);
    expect(files.map(({ additions, deletions }) => ({ additions, deletions }))).toEqual(
      signs(commitPatch),
    );
    expect(files.filter(({ definitions }) => definitions.length > 0).length).toBeGreaterThan(5);
    for (const { additions, deletions, definitions, other } of files) {
      const parts = [...definitions, other];
      expect(parts.reduce((sum, part) => sum + part.additions, 0)).toBe(additions);
      expect(parts.reduce((sum, part) => sum + part.deletions, 0)).toBe(deletions);
    }
  });

  it("counts a line for the innermost definition, in the version that has it", async () => {
    const before = "class A {\n  a = 1;\n  old() {\n    x();\n  }\n}\n";
    const after = "class A {\n  a = 2;\n  now() {\n    x();\n  }\n}\nlast();\n";
    const { files } = await summarize(diff(before, after));

    expect(files).toEqual([
      {
        name: "a.ts",
        prevName: null,
        language: "typescript",
        status: "change",
        additions: 3,
        deletions: 2,
        definitions: [
          { path: ["A"], kind: "class", additions: 1, deletions: 1 },
          { path: ["A", "old"], kind: "method", additions: 0, deletions: 1 },
          { path: ["A", "now"], kind: "method", additions: 1, deletions: 0 },
        ],
        other: { additions: 1, deletions: 0 },
        noSymbols: null,
      },
    ]);
  });

  it("tells methods of one name by the type that they are for", async () => {
    const code = ["ByAge", "ByName"]
      .map((type) => `func (a ${type}) Len() int {\n\treturn 1\n}\n`)
      .join("");
    const before = `package a\n${code}`;
    const { files } = await summarize(diff(before, before.replaceAll("1", "2"), "a.go"));
    expect(files.map((file) => definitionsOf(file))).toEqual([
      ["method ByAge › Len +1 -1", "method ByName › Len +1 -1"],
    ]);
  });

  it("counts the comment directly above a definition for it", async () => {
    const before = `// Of the file.

/** One. */
class A {
  // One.
  f() {}
}

const last = 1; // One.
`;
    const { files } = await summarize(
      diff(before, before.replace("file", "module").replaceAll("One.", "Two.")),
    );
    expect(files.map((file) => definitionsOf(file))).toEqual([
      ["class A +1 -1", "method A › f +1 -1", "variable last +1 -1"],
    ]);
    // A blank line is between the first comment and the class.
    expect(files).toMatchObject([{ other: { additions: 1, deletions: 1 } }]);
  });

  it("names nothing in a definition with a syntax error", async () => {
    const code = "class A {\n  ok() {\n    one;\n  }\n  bad() {\n    let = = ;\n  }\n}\n";
    const { files } = await summarize(diff(code, code.replace("one", "two")));
    expect(files).toMatchObject([{ definitions: [], other: { additions: 1, deletions: 1 } }]);
  });

  it("has every field for every kind of file, and says why one has no symbols", async () => {
    const files = parsePatch(gitCases);
    const summary = await summarize(files);

    const fields = new Set(summary.files.map((file) => Object.keys(file).join(" ")));
    expect(fields).toEqual(
      new Set(["name prevName language status additions deletions definitions other noSymbols"]),
    );
    expect(new Set(summary.files.map(({ status }) => status))).toEqual(
      new Set(["change", "deleted", "new", "rename-changed", "rename-pure"]),
    );
    const reasons = new Map(summary.files.map(({ name, noSymbols }) => [name, noSymbols]));
    expect(reasons.get("src/hunks.rs")).toBe("patch");
    expect(JSON.parse(JSON.stringify(summary))).toEqual(summary);
  });

  it("only counts lines with disableSymbols", async () => {
    const file = diff("function f() {\n  a();\n}\n", "function f() {\n  b();\n}\n");
    const [summary] = (await summarize(file, { disableSymbols: true })).files;
    expect(summary).toMatchObject({
      definitions: [],
      other: { additions: 1, deletions: 1 },
      noSymbols: null,
    });
  });

  it("says which files need a parser package, and counts the lines of all", async () => {
    const changed = "function f() {\n  a();\n}\n";
    const { files } = await summarize([
      diff("a\n", "b\n", "a.java"),
      diff(changed, changed.replace("a", "b")),
      diff("a\n", "b\n", "a.rb"),
      diff("a\n", "b\n", "a.txt"),
    ]);
    const lines = { additions: 1, deletions: 1 };
    const none = { additions: 0, deletions: 0 };
    expect(files).toMatchObject([
      { language: "java", other: lines, noSymbols: "no-parser" },
      { language: "typescript", other: none, noSymbols: null },
      { language: "ruby", other: lines, noSymbols: "no-parser" },
      { language: "plaintext", other: lines, noSymbols: "no-query" },
    ]);
  });

  it("loads the versions of a patch once", async () => {
    const loadDiffFiles = vi.fn<FileDiffContentsLoader>(async () => ({
      oldFile: { name: "a.ts", contents: "function f() {\n  a();\n}\n" },
      newFile: { name: "a.ts", contents: "function f() {\n  b();\n}\n" },
    }));
    const patch = "--- a/a.ts\n+++ b/a.ts\n@@ -2 +2 @@\n-  a();\n+  b();\n";
    const { files } = await summarize(parsePatch(patch), { loadDiffFiles });
    expect(files.map((file) => definitionsOf(file))).toEqual([["function f +1 -1"]]);
    expect(loadDiffFiles).toHaveBeenCalledOnce();
  });
});

describe("summaryToMarkdown", () => {
  it("lists each file and the definitions in it", async () => {
    const renamed = diffFiles(
      { name: "old.ts", contents: "class A {\n  a() {\n    x();\n  }\n}\n" },
      { name: "new.ts", contents: "class A {\n  a() {\n    y();\n  }\n}\nlast();\n" },
    );
    const files = [renamed, diff("a {}\n", "", "a.css"), diff("", "let a;\n")];

    expect(summaryToMarkdown(await summarize(files))).toBe(
      [
        "3 files, +3 -2",
        "",
        "- `old.ts` → `new.ts` renamed and changed, +2 -1",
        "  - method `A › a` +1 -1",
        "  - other lines +1 -0",
        "- `a.css` deleted, +0 -1, no symbols: no-query",
        "- `a.ts` added, +1 -0",
        "  - variable `a` +1 -0",
        "",
      ].join("\n"),
    );
  });

  it("keeps hostile names inside of code", async () => {
    const names = ["`a`.css", "a``<img src=x>.css", "a\n# b.css", " a .css ", "‮a.css"];
    const files = names.map((name) => Object.assign(diff("a\n", "b\n", "a.css"), { name }));
    const markdown = summaryToMarkdown(await summarize(files));

    expect(markdown.split("\n").slice(2, -1)).toEqual(
      [
        "`` `a`.css ``",
        "```a``<img src=x>.css```",
        "`a[U+000A]# b.css`",
        "`  a .css  `",
        "`[U+202E]a.css`",
      ].map((name) => expect.stringContaining(`- ${name} changed, +1 -1`)),
    );
  });
});
