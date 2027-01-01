// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { DiffFold, FileDiffMetadata, RenderDiffOptions } from "../src/index.js";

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
