// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type {
  DiffCodeAnnotation,
  DiffFold,
  FileDiffMetadata,
  RenderDiffOptions,
} from "../src/index.js";

const BEFORE = "a;\nb;\nc;\nd;\ne;\n";
/** `b;` and `c;` become `X;`, and `d2;` is new. */
const AFTER = "a;\nX;\nd;\nd2;\ne;\n";

function change(name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: BEFORE }, { name, contents: AFTER });
}

async function render(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions,
): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(input, options);
  return page;
}

function codes(rows: Iterable<Element>): string[] {
  return [...rows].map((row) => row.querySelector(".ldf-code")?.textContent.trim() ?? "");
}

/** The rows from top to bottom, where a fold is a list that starts with its closed row. */
function outline(parent: Element): unknown[] {
  return [...parent.children].flatMap((child): unknown[] => {
    if (child.matches(".ldf-summary")) return [child.textContent];
    if (child.matches(".ldf-fold")) return [outline(child)];
    return child.matches(".ldf-row") ? codes([child]) : outline(child);
  });
}

function fold(side: DiffFold["side"], lines: DiffFold["lines"], label = "x"): DiffFold {
  return { side, lines, label };
}

/** The rows that a file says it has. */
function rowCount(page: Element): number {
  return [...(page.querySelector("section")?.classList ?? [])]
    .filter((name) => name.startsWith("ldf-rows-"))
    .reduce((sum, name) => sum + Number(name.slice("ldf-rows-".length)), 0);
}

describe("folds", () => {
  it("puts the lines of each side into one closed row", async () => {
    const folds = [fold("deletions", [2, 3], "old <body>"), fold("additions", [5, 5], "end")];
    const page = await render(change(), { folds, disableFileHeader: true });

    expect(outline(page)).toEqual([
      "@@ -1,5 +1,5 @@",
      "a;",
      ["old <body> 2 lines", "b;", "c;"],
      "X;",
      "d;",
      "d2;",
      ["end 1 line", "e;"],
    ]);
    expect(page.querySelectorAll("details[open]")).toHaveLength(0);
  });

  it("takes the rows of the other side that are between its lines", async () => {
    const page = await render(change(), { folds: [fold("deletions", [1, 4])] });

    const [details] = page.querySelectorAll(".ldf-fold");
    expect(codes(details?.querySelectorAll(".ldf-row") ?? [])).toEqual([
      "a;",
      "b;",
      "c;",
      "X;",
      "d;",
    ]);
    expect(details?.querySelector(".ldf-summary")?.textContent).toBe("x 4 lines");
  });

  it("covers both sides of a split view", async () => {
    for (const overflow of ["scroll", "wrap"] as const) {
      const page = await render(change(), {
        folds: [fold("additions", [2, 4])],
        diffStyle: "split",
        overflow,
      });
      const sides = (parent: Element, side: 0 | 1): string[] =>
        [...parent.querySelectorAll(".ldf-split")].flatMap((split) => {
          const half = split.children[side];
          if (half == null) return [];
          return codes(half.matches(".ldf-row") ? [half] : half.querySelectorAll(".ldf-row"));
        });
      const [details] = page.querySelectorAll(".ldf-fold");
      if (details == null) throw new Error("No fold");

      expect(sides(details, 0)).toEqual(["b;", "c;", "d;", ""]);
      expect(sides(details, 1)).toEqual(["X;", "", "d;", "d2;"]);
      expect(sides(page, 0)).toEqual(["@@ -1,5 +1,5 @@", "a;", "b;", "c;", "d;", "", "e;"]);
    }
  });

  it("counts a closed fold as one row of a file off screen", async () => {
    const options = { disableFileHeader: true };

    expect(rowCount(await render(change(), options))).toBe(8);
    expect(
      rowCount(await render(change(), { ...options, folds: [fold("deletions", [1, 4])] })),
    ).toBe(4);
  });

  it("changes nothing for lines that a patch does not show", async () => {
    const patch = "--- a/a.ts\n+++ b/a.ts\n@@ -40,2 +50,2 @@\n one;\n-two;\n+TWO;\n";

    const page = await render(parsePatch(patch), { folds: [fold("additions", [1, 10])] });
    expect(page.querySelectorAll(".ldf-fold")).toHaveLength(0);
  });

  it("rejects folds that overlap or hold no line, and needs the file in a longer diff", async () => {
    const reject = async (folds: readonly DiffFold[], message: string): Promise<void> => {
      await expect(renderDiff(change(), { folds })).rejects.toThrow(message);
    };
    await reject(
      [fold("additions", [1, 3]), fold("additions", [3, 4])],
      "[1, 3] and [3, 4] overlap",
    );
    await reject([fold("additions", [3, 2])], "[3, 2] is no range");
    await reject([fold("additions", [0, 2])], "[0, 2] is no range");
    await expect(
      renderDiff([change("a.ts"), change("b.ts")], { folds: [fold("additions", [1, 2])] }),
    ).rejects.toThrow(/need the name of their file/u);
  });
});

/** Lines `1;` to `count;`, where `changes` replaces some of them. */
function numbered(count: number, changes: Readonly<Record<number, string>> = {}): string {
  return Array.from({ length: count }, (_, index) => changes[index + 1] ?? `${index + 1};\n`).join(
    "",
  );
}

/** Lines `from;` to `to;` as a reader sees them. */
function codesOf(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `${from + index};`);
}

/** Line 10 is removed, and two lines are new behind line 24. */
const GAPS = {
  before: numbered(30),
  after: numbered(30, { 10: "", 24: "24;\nX;\nY;\n" }),
};

function gaps(name = "a.ts"): FileDiffMetadata {
  return diffFiles({ name, contents: GAPS.before }, { name, contents: GAPS.after });
}

/** The line numbers of each row in a fold. */
function foldedNumbers(page: Element): string[] {
  return [...page.querySelectorAll(".ldf-fold .ldf-row")].map((row) =>
    [...row.querySelectorAll(".ldf-number")].map((cell) => cell.textContent).join(" "),
  );
}

async function foldedGaps(...folds: readonly DiffFold[]): Promise<unknown[]> {
  return outline(await render(gaps(), { expandUnchanged: true, disableFileHeader: true, folds }));
}

/** Marks the first two characters of a line. */
function mark(side: DiffFold["side"], line: number): DiffCodeAnnotation {
  return { side, start: { line, column: 0 }, end: { line, column: 2 } };
}

describe("expandUnchanged", () => {
  const options = { expandUnchanged: true, disableFileHeader: true };

  it("adds the lines before, between and after the hunks as closed rows", async () => {
    const page = await render(gaps(), options);

    expect(outline(page)).toEqual([
      ["6 unchanged lines", ...codesOf(1, 6)],
      "@@ -7,7 +7,6 @@",
      ...codesOf(7, 13),
      ["8 unchanged lines", ...codesOf(14, 21)],
      "@@ -22,6 +21,8 @@",
      ...codesOf(22, 24),
      "X;",
      "Y;",
      ...codesOf(25, 27),
      ["3 unchanged lines", ...codesOf(28, 30)],
    ]);
    expect(page.querySelectorAll("details[open]")).toHaveLength(0);
    expect(rowCount(page)).toBe(20);
  });

  it("gives each line its number in both files", async () => {
    const unified = foldedNumbers(await render(gaps(), options));

    expect(unified.slice(0, 2)).toEqual(["1 1", "2 2"]);
    expect(unified.slice(6, 8)).toEqual(["14 13", "15 14"]);
    expect(unified.slice(-1)).toEqual(["30 31"]);

    const split = await render(gaps(), { ...options, diffStyle: "split", overflow: "wrap" });
    expect(foldedNumbers(split).slice(12, 14)).toEqual(["14", "13"]);
  });

  it("finds the lines around a hunk without context", async () => {
    const before = "a;\nb;\nc;\nd;\n";
    const patch = [
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1,0 +2,1 @@",
      "+new;",
      "@@ -3,1 +3,0 @@",
      "-c;",
      "",
    ].join("\n");
    const page = await render(parsePatch(patch), {
      ...options,
      loadDiffFiles: async () => ({
        oldFile: { name: "a.ts", contents: before },
        newFile: { name: "a.ts", contents: "a;\nnew;\nb;\nd;\n" },
      }),
    });

    expect(outline(page)).toEqual([
      ["1 unchanged line", "a;"],
      "@@ -1,0 +2 @@",
      "new;",
      ["1 unchanged line", "b;"],
      "@@ -3 +3,0 @@",
      "c;",
      ["1 unchanged line", "d;"],
    ]);
  });

  it("colors the lines from the whole file, also when the hunk only removes lines", async () => {
    const before = `/*\n${numbered(8)}*/\nlast;\n`;
    const file = diffFiles(
      { name: "a.ts", contents: before },
      { name: "a.ts", contents: before.replace("last;\n", "") },
    );
    const page = await render(file, options);

    const [details] = page.querySelectorAll(".ldf-fold");
    const rows = [...(details?.querySelectorAll(".ldf-row") ?? [])];
    expect(rows).toHaveLength(7);
    for (const row of rows) expect(row.querySelector(".ldf-t-comment")).not.toBeNull();
  });

  it("changes nothing for a patch alone, and for a new, deleted or unchanged file", async () => {
    const file = { name: "a.ts", contents: BEFORE };
    const empty = { name: "a.ts", contents: "" };
    for (const input of [
      parsePatch("--- a/a.ts\n+++ b/a.ts\n@@ -40,2 +50,2 @@\n one;\n-two;\n+TWO;\n"),
      diffFiles(empty, file),
      diffFiles(file, empty),
      diffFiles(file, file),
    ]) {
      expect(await renderDiff(input, { expandUnchanged: true })).toBe(await renderDiff(input));
    }
  });

  it("takes folds that cover a closed row, end in one or stay in one", async () => {
    expect((await foldedGaps(fold("deletions", [1, 7]))).slice(0, 2)).toEqual([
      ["x 7 lines", ["6 unchanged lines", ...codesOf(1, 6)], "@@ -7,7 +7,6 @@", "7;"],
      "8;",
    ]);
    const crossing = await foldedGaps(fold("deletions", [13, 15]));
    expect(crossing.slice(7, 10)).toEqual([
      "12;",
      ["x 1 line", "13;"],
      ["8 unchanged lines", ["x 2 lines", "14;", "15;"], ...codesOf(16, 21)],
    ]);
    expect((await foldedGaps(fold("additions", [2, 3])))[0]).toEqual([
      "6 unchanged lines",
      "1;",
      ["x 2 lines", "2;", "3;"],
      ...codesOf(4, 6),
    ]);
  });

  it("marks annotations of either side in them", async () => {
    for (const diffStyle of ["unified", "split"] as const) {
      const page = await render(gaps(), {
        ...options,
        diffStyle,
        annotations: [mark("deletions", 15), mark("additions", 16)],
      });
      const marked = [...page.querySelectorAll(".ldf-fold .ldf-range")].map(
        (range) => range.textContent,
      );
      // Line 16 of the new file is line 17 of the old one.
      expect(marked).toEqual(["15", "17"]);
    }
  });
});
