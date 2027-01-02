// @vitest-environment jsdom
/** Annotations and folds that name a definition by its path. */
import { outline, OutlineError } from "@lumis-sh/lumis";
import { describe, expect, it, vi } from "vitest";
import { diffFiles, parsePatch, renderDiff, summarize, UnresolvedPathError } from "../src/index.js";
import type {
  DiffPathAnnotation,
  DiffPathFold,
  FileDiffMetadata,
  RenderDiffOptions,
  UnresolvedPath,
} from "../src/index.js";
import { commitFile, patchOf } from "./fixture.js";

vi.mock(import("@lumis-sh/lumis"), async (load) => {
  const lumis = await load();
  return { ...lumis, outline: vi.fn<typeof lumis.outline>(lumis.outline) };
});

function diff(before: string, after: string, name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: before }, { name, contents: after });
}

async function render(
  files: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions,
): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(files, options);
  return page;
}

/** A row as `-3` or `+4`, or `4` for an unchanged one, which has the number of the new file. */
function rowName(row: Element): string {
  const number = [...row.querySelectorAll(".ldf-number")].at(-1)?.textContent ?? "";
  if (row.matches(".ldf-removed")) return `-${number}`;
  return row.matches(".ldf-added") ? `+${number}` : number;
}

/** The marked text of each row that has some. Nested marks count twice. */
function marked(page: Element, selector = ".ldf-range"): string[] {
  return [...page.querySelectorAll(".ldf-row")].flatMap((row) => {
    const text = [...row.querySelectorAll(selector)].map((span) => span.textContent).join("");
    return text === "" ? [] : [`${rowName(row)} ${text}`];
  });
}

/** What `onUnresolvedPaths` gets, without the items, and the diff that is drawn all the same. */
async function unresolvedIn(
  files: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions,
): Promise<{ page: HTMLElement; unresolved: readonly UnresolvedPath[] }> {
  const onUnresolvedPaths = vi.fn<(unresolved: readonly UnresolvedPath[]) => void>();
  const page = await render(files, { ...options, onUnresolvedPaths });
  expect(onUnresolvedPaths.mock.calls.length).toBeLessThan(2);
  return { page, unresolved: onUnresolvedPaths.mock.calls[0]?.[0] ?? [] };
}

async function reasonFor(
  files: FileDiffMetadata | readonly FileDiffMetadata[],
  item: DiffPathAnnotation,
  options: RenderDiffOptions = {},
): Promise<string> {
  const { page, unresolved } = await unresolvedIn(files, { ...options, annotations: [item] });
  const [{ reason, side } = {}] = unresolved;
  expect(marked(page).length > 0).toBe(reason == null);
  return `${reason} ${side}`;
}

const STORE = `import "x";

class Store {
  load() {
    return 1;
  }

  save() {}
}
`;
const NEW_STORE = STORE.replace('import "x";\n', "").replace("return 1;", "return 2;\n    // Two.");

describe("an annotation with a path", () => {
  it("marks the definition in each version that has it", async () => {
    const annotations = [{ path: ["Store", "load"] }];
    const unified = await render(diff(STORE, NEW_STORE), { annotations });
    expect(marked(unified)).toEqual([
      "3 load() {",
      "-5     return 1;",
      "+4     return 2;",
      "+5     // Two.",
      "6   }",
    ]);

    const split = await render(diff(STORE, NEW_STORE), { annotations, diffStyle: "split" });
    const [left, right] = [...split.querySelectorAll(".ldf-scroll")].map((side) => marked(side));
    expect(left).toEqual(["4 load() {", "-5     return 1;", "6   }"]);
    expect(right).toEqual(["3 load() {", "+4     return 2;", "+5     // Two.", "6   }"]);
  });

  it("marks one version with a side, and a definition that only one version has", async () => {
    const file = diff(STORE, NEW_STORE);
    const old = { path: ["Store", "load"], side: "deletions" } as const;
    expect(marked(await render(file, { annotations: [old] }))).toEqual([
      "3 load() {",
      "-5     return 1;",
      "6   }",
    ]);
    const gone = diff(STORE, STORE.replace("  save() {}\n", ""));
    expect(marked(await render(gone, { annotations: [{ path: ["Store", "save"] }] }))).toEqual([
      "-8 save() {}",
    ]);
  });

  it("marks the name alone, and counts characters that are not ASCII", async () => {
    const before = "/* é😀 */ function größe() { return 1; }\n";
    const file = diff(before, before.replace("1", "2"));
    const annotations = [
      { path: ["größe"], part: "name", class: "note", data: { id: "1" }, message: "Hi" },
    ] as const;
    const page = await render(file, { annotations });

    expect(marked(page)).toEqual(["-1 größe", "+1 größe"]);
    expect(marked(page, ".ldf-definition")).toEqual([]);
    expect(marked(page, '.note[data-id="1"][data-lumis-diffs-message="Hi"]')).toHaveLength(2);
    expect(marked(await render(file, { annotations: [{ path: ["größe"] }] }))).toEqual([
      "-1 function größe() { return 1; }",
      "+1 function größe() { return 2; }",
    ]);
  });

  it("takes every definition that summarize returns for a real commit", async () => {
    const commit = "rich-b17c616";
    const name = "rich/logging.py";
    const files = parsePatch(patchOf(commit)).filter((file) => file.name === name);
    const loadDiffFiles = async (): ReturnType<
      NonNullable<RenderDiffOptions["loadDiffFiles"]>
    > => ({
      oldFile: { name, contents: commitFile("before", name, commit) },
      newFile: { name, contents: commitFile("after", name, commit) },
    });
    const {
      files: [summary],
    } = await summarize(files, { loadDiffFiles });
    const annotations = (summary?.definitions ?? []).map(({ path, kind }) => ({
      name,
      path,
      kind,
      data: { path: path.join(".") },
    }));
    expect(annotations).toHaveLength(3);

    for (const wholeFileMaxLines of [10_000, 0]) {
      const page = await render(files, { loadDiffFiles, annotations, wholeFileMaxLines });
      // The one change in the method, read from the source of both versions.
      const emit = marked(page, '[data-path="RichHandler.emit"]').filter((row) =>
        /^[-+]/u.test(row),
      );
      expect(emit).toEqual(["+150             from .traceback import Traceback"]);
      for (const { data } of annotations) {
        expect(marked(page, `[data-path="${data.path}"]`).length, data.path).toBeGreaterThan(0);
      }
    }
  });
});

/** A function below a comment of some lines. */
const documented = (lines: number, first = "First."): string =>
  `start();\n\n  // ${first}\n${"  // More.\n".repeat(lines - 1)}  function f() {\n    a();\n  }\n`;

describe("an annotation of a definition with a comment", () => {
  const annotations = [{ path: ["f"] }];

  it("is on the definition alone", async () => {
    const file = diff(documented(2), documented(2, "Changed."));
    expect(marked(await render(file, { annotations }))).toEqual(["5 function f() {", "6     a();"]);
  });

  it("is on the comment when the diff shows nothing else of the definition", async () => {
    const file = diff(documented(5), documented(5, "Changed."));
    expect(marked(await render(file, { annotations }))).toEqual([
      "-3 // First.",
      "+3 // Changed.",
      "4   // More.",
      "5   // More.",
      "6   // More.",
    ]);
    expect(await reasonFor(file, { path: ["f"], part: "name" })).toBe("not-shown null");
  });

  it("takes every definition that summarize returns", async () => {
    const file = diff(documented(9), documented(9, "Changed."));
    const { files } = await summarize(file);
    const notes = files.flatMap(({ definitions }) =>
      definitions.map(({ path, kind }) => ({ path, kind })),
    );
    expect(notes).toHaveLength(1);
    const { unresolved } = await unresolvedIn(file, { annotations: notes });
    expect(unresolved).toEqual([]);
  });
});

const len = (type: string, value = 1): string =>
  `func (a *${type}) Len() int {\n\treturn ${value}\n}\n`;
const FUNCTION = "func Len() int {\n\treturn 1\n}\n";

/** The lines that a note marks between two versions of a Go file, or why it marks none. */
async function goNote(
  before: string,
  after: string,
  item: DiffPathAnnotation,
): Promise<string[] | string> {
  const file = diff(`package a\n${before}`, `package a\n${after}`, "a.go");
  const { page, unresolved } = await unresolvedIn(file, { annotations: [item] });
  const [problem] = unresolved;
  return problem == null
    ? marked(page).map((row) => row.split(" ", 1)[0] ?? "")
    : `${problem.reason} ${problem.side}`;
}

describe("the path of a method outside its type", () => {
  const both = len("ByAge") + len("ByName");
  const changed = len("ByAge") + len("ByName", 2);

  it("has the type in front", async () => {
    const note = { path: ["ByName", "Len"] };
    expect(await goNote(both, changed, note)).toEqual(["5", "-6", "+6", "7"]);
    expect(await goNote(both, changed, { path: ["Other", "Len"] })).toBe("no-definition null");
  });

  it("can leave the type out when that means one definition", async () => {
    const note = { path: ["Len"] };
    expect(await goNote(len("ByAge"), len("ByAge", 2), note)).toEqual(["2", "-3", "+3", "4"]);
    expect(await goNote(both, changed, note)).toBe("ambiguous deletions");
    expect(await goNote(len("ByAge"), both, note)).toBe("ambiguous additions");
  });

  it("does not mean another type in each version", async () => {
    const note = { path: ["Len"] };
    const [before, after] = [len("ByAge"), len("ByName")];
    expect(await goNote(before, after, note)).toBe("ambiguous null");
    expect(await goNote(before, after, { ...note, side: "additions" })).toEqual(["+2", "3", "4"]);
  });

  it("is not meant by the path of a function, also when only one version has that", async () => {
    const note = { path: ["Len"] };
    expect(await goNote(FUNCTION, FUNCTION + len("ByAge"), note)).toEqual(["2", "3", "4"]);
    expect(await goNote(FUNCTION, len("ByAge"), note)).toEqual(["-2", "3", "4"]);
    expect(await goNote(FUNCTION, len("ByAge"), { ...note, kind: "method" })).toEqual([
      "+2",
      "3",
      "4",
    ]);
  });
});

const RUST = "struct A;\nimpl A {\n  fn new() {}\n}\n";

describe("a path that names nothing to draw", () => {
  const file = diff(STORE, NEW_STORE);

  it("gets its reason", async () => {
    const methods = "class A {\n  f() {}\n  f() {}\n}\n";
    const broken = "function f() {\n  let = ;\n}\n";
    const long = `function f() {\n${"  a();\n".repeat(20)}}\n`;
    const load = { path: ["Store", "load"] };

    expect(await reasonFor(file, load)).toBe("undefined undefined");
    expect(await reasonFor(file, { ...load, name: "b.ts" })).toBe("no-file null");
    expect(await reasonFor(file, { path: ["load"] })).toBe("no-definition null");
    expect(await reasonFor(file, { path: [] })).toBe("no-definition null");
    expect(await reasonFor(file, { ...load, kind: "class" })).toBe("no-definition null");
    expect(await reasonFor(diff(broken, "function f() {}\n"), { path: ["f"] })).toBe(
      "syntax-error deletions",
    );
    expect(await reasonFor(diff(long, `${long}f();\n`), { path: ["f"], part: "name" })).toBe(
      "not-shown null",
    );
    expect(await reasonFor(diff(long, `${long}f();\n`), { path: ["f"] })).toBe(
      "undefined undefined",
    );
    expect(await reasonFor(diff("a {}\n", "b {}\n", "a.css"), { path: ["a"] })).toBe(
      "no-query deletions",
    );
    const [patch] = parsePatch("--- a.ts\n+++ a.ts\n@@ -1 +1 @@\n-function f() {}\n+f();\n");
    expect(patch == null ? "" : await reasonFor(patch, { path: ["f"] })).toBe("patch deletions");
    expect(await reasonFor(file, load, { disableSymbols: true })).toBe("disabled null");
    expect(await reasonFor(diff(STORE, STORE), load)).toBe("not-shown null");

    vi.mocked(outline).mockRejectedValueOnce(new OutlineError("time-limit", "typescript"));
    expect(await reasonFor(file, load)).toBe("time-limit deletions");

    // Two in the new version alone.
    const doubled = diff(methods.replace("  f() {}\n", ""), methods);
    expect(await reasonFor(doubled, { path: ["A", "f"] })).toBe("ambiguous additions");
    expect(await reasonFor(doubled, { path: ["A", "f"], side: "deletions" })).toBe(
      "undefined undefined",
    );
  });

  it("needs the parser package of an old version that the diff has no colors of", async () => {
    const code = "function f() {\n  a();\n}\n";
    const renamed = diffFiles(
      { name: "a.java", contents: code },
      { name: "b.ts", contents: code.replace("}", "  b();\n}") },
    );
    await expect(renderDiff(renamed)).resolves.toContain("ldf-hunk");
    await expect(renderDiff(renamed, { annotations: [{ path: ["f"] }] })).rejects.toThrow(
      "@lumis-sh/wasm-java for a.java",
    );
  });

  it("is told from another definition with its path by the kind", async () => {
    const rust = diff(RUST, RUST.replace("new", "old"), "a.rs");
    expect(await reasonFor(rust, { path: ["A"] })).toBe("ambiguous deletions");
    const page = await render(rust, { annotations: [{ path: ["A"], kind: "struct" }] });
    expect(marked(page)).toEqual(["1 struct A;"]);
  });

  it("reaches the caller in one call, and the others are drawn", async () => {
    const annotations = [
      { path: ["Store", "load"], message: "one" },
      { path: ["Store", "gone"], message: "two" },
      { path: ["Store"], part: "name", message: "three" },
    ] as const;
    const folds = [{ path: ["lost"], label: "x" }];
    const { page, unresolved } = await unresolvedIn(file, { annotations, folds });

    expect(unresolved).toEqual([
      { item: annotations[1], reason: "no-definition", side: null },
      { item: folds[0], reason: "no-definition", side: null },
    ]);
    expect(unresolved[0]?.item).toBe(annotations[1]);
    expect(marked(page, '[data-lumis-diffs-message="one"]').length).toBeGreaterThan(0);
    expect(marked(page, '[data-lumis-diffs-message="three"]')).toEqual(["2 Store"]);
    expect(page.querySelectorAll(".ldf-fold")).toHaveLength(0);
  });

  it("throws without onUnresolvedPaths, with every path in the message and as data", async () => {
    const annotations = [
      { path: ["Store", "gone"], name: "a.ts" },
      { path: ["Store", "load"], name: "b.ts" },
    ];
    const error = await renderDiff(file, { annotations }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(UnresolvedPathError);
    expect(error).toMatchObject({
      unresolved: [{ reason: "no-definition" }, { reason: "no-file" }],
      message: expect.stringMatching(
        /\n {2}Store › gone in a\.ts: no-definition\n {2}Store › load in b\.ts: no-file$/u,
      ),
    });
  });

  it("does not name its file in a diff of several", async () => {
    const several = [file, diff(STORE, NEW_STORE, "b.ts")];
    await expect(renderDiff(several, { annotations: [{ path: ["Store"] }] })).rejects.toThrow(
      /need the name of their file/u,
    );
    const annotations = [{ path: ["Store"], part: "name", name: "b.ts" }] as const;
    const page = await render(several, { annotations });
    expect([...page.querySelectorAll("section")].map((section) => marked(section))).toEqual([
      [],
      ["2 Store"],
    ]);
  });
});

/** Closed rows with the names of their rows, and the other rows, from top to bottom. */
function closed(parent: Element): unknown[] {
  return [...parent.children].flatMap((child): unknown[] => {
    if (child.matches(".ldf-summary")) return [child.textContent];
    if (child.matches(".ldf-fold")) return [closed(child)];
    if (child.matches(".ldf-file-header, .ldf-hunk")) return [];
    return child.matches(".ldf-row") ? [rowName(child)] : closed(child);
  });
}

async function folded(
  file: FileDiffMetadata,
  paths: readonly string[][],
  options: RenderDiffOptions = {},
): Promise<unknown[]> {
  const folds = paths.map((path): DiffPathFold => ({ path, label: path.join(".") }));
  const page = await render(file, { ...options, folds, disableFileHeader: true });
  return closed(page);
}

describe("a fold with a path", () => {
  it("is one closed row for both versions", async () => {
    expect(await folded(diff(STORE, NEW_STORE), [["Store", "load"]])).toEqual([
      "-1",
      "1",
      "2",
      ["Store.load 3 → 4 lines", "3", "-5", "+4", "+5", "6"],
      "7",
      "8",
    ]);
  });

  it("counts the lines of each version, the same in both views", async () => {
    const short = "function f() { a(); }\n";
    const long = "function f() {\n  a();\n  b();\n}\n";
    const cases = [
      [short, long, "f 1 → 4 lines"],
      [long, short, "f 4 → 1 line"],
      [long, long.replace("a", "c"), "f 4 lines"],
      [short, short.replace("a", "c"), "f 1 line"],
      [long, "", "f 4 lines"],
    ] as const;
    for (const [before, after, text] of cases) {
      for (const diffStyle of ["unified", "split"] as const) {
        const file = diff(`${before}d();\n`, `${after}d();\n`);
        const page = await render(file, { diffStyle, folds: [{ path: ["f"], label: "f" }] });
        const labels = [...page.querySelectorAll(".ldf-summary")].map((row) => row.textContent);
        expect(labels, diffStyle).toEqual([text]);
      }
    }
  });

  it("closes the comment with the definition", async () => {
    const file = diff(documented(2), documented(2, "Changed."));
    expect(await folded(file, [["f"]])).toEqual([
      "1",
      "2",
      ["f 4 lines", "-3", "+3", "4", "5", "6"],
    ]);
    const long = diff(documented(5), documented(5, "Changed."));
    expect(await folded(long, [["f"]], { diffStyle: "split" })).toContainEqual(
      expect.arrayContaining(["f 4 lines"]),
    );
  });

  it("is one for each version when something else is between them", async () => {
    const f = "function f() {\n  a();\n}\n";
    const g = "function g() {\n  b();\n}\n";
    // `f` moves below `g`.
    expect(await folded(diff(f + g, g + f), [["f"]])).toEqual([
      ["f 3 lines", "-1", "-2", "-3"],
      "1",
      "2",
      "3",
      ["f 3 lines", "+4", "+5", "+6"],
    ]);
    // Both change as a whole, and the removed `g` is between the two versions of `f`.
    const before = "function f() { a(); }\nfunction g() { b(); }\n";
    const after = "function f() { c(); }\nfunction g() { d(); }\n";
    expect(await folded(diff(before, after), [["f"]])).toEqual([
      ["f 1 line", "-1"],
      "-2",
      ["f 1 line", "+1"],
      "+2",
    ]);
    expect(await folded(diff(before, after), [["f"]], { diffStyle: "split" })).toHaveLength(3);
  });

  it("goes over hunks and over the unchanged lines between them", async () => {
    const before = `function f() {\n  a(1);\n${"  b();\n".repeat(12)}  c(1);\n}\nd();\n`;
    const file = diff(before, before.replaceAll("1", "2"));
    expect(file.hunks).toHaveLength(2);
    for (const expandUnchanged of [false, true]) {
      const [fold, ...rest] = await folded(file, [["f"]], { expandUnchanged });
      expect(fold).toContain(expandUnchanged ? "f 16 lines" : "f 10 lines");
      expect(rest).toEqual(["17"]);
    }
  });

  it("cannot be in another one", async () => {
    await expect(folded(diff(STORE, NEW_STORE), [["Store"], ["Store", "load"]])).rejects.toThrow(
      /overlap/u,
    );
  });
});
