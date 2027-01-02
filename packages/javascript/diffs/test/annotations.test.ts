// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff, renderFile } from "../src/index.js";
import type {
  CodeAnnotation,
  DiffCodeAnnotation,
  FileDiffMetadata,
  RenderDiffOptions,
} from "../src/index.js";

type Place = readonly [line: number, column: number];

function at([line, column]: Place): { line: number; column: number } {
  return { line, column };
}

function range(start: Place, end: Place): CodeAnnotation {
  return { start: at(start), end: at(end) };
}

/** The annotated characters of each row that has some, as `line:text`. */
function ranges(page: Element): string[] {
  return [...page.querySelectorAll(".ldf-row")].flatMap((row) => {
    const spans = [...row.querySelectorAll(".ldf-range")];
    if (spans.length === 0) return [];
    const number = [...row.querySelectorAll(".ldf-number")].at(-1)?.textContent;
    return [`${number}:${spans.map((span) => span.textContent).join("|")}`];
  });
}

async function file(contents: string, ...annotations: CodeAnnotation[]): Promise<HTMLElement> {
  const page = document.createElement("div");
  const html = await renderFile({ name: "a.ts", contents }, { annotations });
  page.innerHTML = html;
  // A parser changes HTML whose tags do not nest. It also writes some characters differently.
  expect(page.innerHTML.replaceAll("&quot;", '"')).toBe(html.replaceAll("&quot;", '"'));
  const code = [...page.querySelectorAll(".ldf-code")].map((cell) => cell.textContent).join("");
  expect(code).toBe(contents.replaceAll("\r", ""));
  return page;
}

describe("annotations on a file", () => {
  it("covers a string, an operator and an identifier with one span", async () => {
    const page = await file('const a = "x" + b;\n', range([1, 10], [1, 17]));

    expect(ranges(page)).toEqual(['1:"x" + b']);
    const [span] = page.querySelectorAll(".ldf-range");
    expect([...(span?.children ?? [])].map((child) => child.className)).toEqual([
      "ldf-t-string",
      "ldf-t-operator",
      "ldf-t-variable",
    ]);
  });

  it("starts inside a string and crosses two line breaks", async () => {
    const page = await file('f("one");\ng();\nh(two);\n', range([1, 4], [3, 3]));

    expect(ranges(page)).toEqual(['1:ne");', "2:g();", "3:h(t"]);
    const strings = [...page.querySelectorAll(".ldf-t-string")].map((token) => token.textContent);
    expect(strings.join("")).toBe('"one"');
  });

  it("marks a blank line, on its own and inside a range", async () => {
    expect(ranges(await file("a;\n\nb;\n", range([2, 0], [2, 0])))).toEqual(["2:"]);
    expect(ranges(await file("a;\n\nb;\n", range([1, 0], [3, 1])))).toEqual(["1:a;", "2:", "3:b"]);
  });

  it("counts an astral character as two columns", async () => {
    // U+1F600 has two UTF-16 units and four UTF-8 bytes, and é has one and two.
    const line = 'const s = "😀é", t = 1;';
    const column = line.indexOf("t = 1");
    expect(column).toBe(17);
    expect(ranges(await file(`${line}\n`, range([1, 17], [1, 22])))).toEqual(["1:t = 1"]);
    expect(ranges(await file(`${line}\n`, range([1, 11], [1, 13])))).toEqual(["1:😀"]);
    await expect(file(`${line}\n`, range([1, 12], [1, 13]))).rejects.toThrow(/splits a character/u);
  });

  it("nests ranges that overlap", async () => {
    const page = await file("abc + def;\n", range([1, 0], [1, 7]), range([1, 4], [1, 9]));

    const spans = [...page.querySelectorAll(".ldf-range")].map((span) => span.textContent);
    expect(spans).toEqual(["abc + d", "+ d", "ef"]);
  });

  it("writes classes and data values, escaped", async () => {
    const page = await file("abc;\n", {
      ...range([1, 0], [1, 3]),
      class: 'warn "x"',
      data: { severity: "error", "rule-id": '<"no">' },
    });
    const [span] = page.querySelectorAll<HTMLElement>(".ldf-range");

    expect(span?.className).toBe('ldf-range warn "x"');
    expect(span?.dataset.severity).toBe("error");
    expect(span?.dataset.ruleId).toBe('<"no">');
    await expect(
      file("abc;\n", { ...range([1, 0], [1, 3]), data: { "x onclick": "" } }),
    ).rejects.toThrow(/data-x onclick is no attribute/u);
  });

  it("stops at the end of a line and of the file, and rejects what is no range", async () => {
    expect(ranges(await file("abc;\r\nd;\n", range([1, 1], [1, 999])))).toEqual(["1:bc;"]);
    expect(ranges(await file("abc;\nd;\n", range([2, 0], [3, 0])))).toEqual(["2:d;"]);
    for (const [start, end] of [
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 2],
        [1, 1],
      ],
      [
        [1, 0.5],
        [1, 1],
      ],
      [
        [3, 0],
        [3, 1],
      ],
    ] as const) {
      await expect(file("abc;\nd;\n", range(start, end))).rejects.toThrow(RangeError);
    }
  });
});

const BEFORE = "one;\ntwo;\nthree;\n";
const AFTER = "zero;\none;\ntwo;\nTHREE;\n";

function change(name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: BEFORE }, { name, contents: AFTER });
}

function on(side: "deletions" | "additions", line: number): DiffCodeAnnotation {
  return { side, ...range([line, 0], [line, 3]) };
}

async function diff(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions,
): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(input, options);
  return page;
}

describe("annotations on a diff", () => {
  it("marks the lines of each side", async () => {
    const annotations = [on("deletions", 3), on("additions", 4), on("additions", 2)];

    expect(ranges(await diff(change(), { annotations }))).toEqual(["2:one", "3:thr", "4:THR"]);
  });

  it("shows a mark on an unchanged line of the old file on that line", async () => {
    // Line 2 of the old file is line 3 of the new one.
    const annotations = [on("deletions", 2)];
    expect(ranges(await diff(change(), { annotations }))).toEqual(["3:two"]);

    const split = await diff(change(), { annotations, diffStyle: "split" });
    const [left, right] = [...split.querySelectorAll(".ldf-scroll")].map((side) => ranges(side));
    expect(left).toEqual(["2:two"]);
    expect(right).toEqual([]);
  });

  it("finds the lines of a patch by their numbers, and skips one it does not hold", async () => {
    const patch = "--- a/a.ts\n+++ b/a.ts\n@@ -40,2 +50,2 @@\n one;\n-two;\n+TWO;\n";
    const annotations = [on("additions", 51), on("deletions", 41), on("deletions", 7)];

    expect(ranges(await diff(parsePatch(patch), { annotations }))).toEqual(["41:two", "51:TWO"]);
  });

  it("keeps its marks on a file that reaches the time limit", async () => {
    const lines = "let x = f(1);\n".repeat(30_000);
    const slow = diffFiles(
      { name: "a.ts", contents: lines },
      { name: "a.ts", contents: `${lines}y` },
    );
    const annotations = [on("additions", 30_000)];
    const page = await diff(slow, {
      annotations,
      budget: { timeLimit: 20 },
      wholeFileMaxLines: Infinity,
    });

    expect(page.querySelectorAll("[data-lumis-diffs-colors='none']")).toHaveLength(1);
    expect(ranges(page)).toEqual(["30000:let"]);
  });

  it("goes to the file it names", async () => {
    const files = [change("a.ts"), change("b.ts")];
    const page = await diff(files, { annotations: [{ ...on("additions", 1), name: "b.ts" }] });

    expect([...page.querySelectorAll("section")].map((section) => ranges(section))).toEqual([
      [],
      ["1:zer"],
    ]);
    await expect(renderDiff(files, { annotations: [on("additions", 1)] })).rejects.toThrow(
      /need the name of their file/u,
    );
    await expect(
      renderDiff(files, { annotations: [{ ...on("additions", 1), name: "c.ts" }] }),
    ).rejects.toThrow("The diff has no file c.ts");
  });
});
