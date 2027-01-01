// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { diffFiles, renderDiff, renderFile } from "../src/index.js";
import type { FileContents, RenderFileOptions } from "../src/index.js";
import { commitFile } from "./fixture.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

async function render(file: FileContents, options?: RenderFileOptions): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderFile(file, options);
  return page;
}

function texts(parent: Element, selector: string): string[] {
  return [...parent.querySelectorAll(selector)].map((element) => element.textContent);
}

function rowHtml(page: Element): string[] {
  return [...page.querySelectorAll(".lumis-diffs-row")].map((row) => row.outerHTML);
}

describe("renderFile", () => {
  it("numbers every line of a real file", async () => {
    const contents = commitFile("after", NAME);
    const page = await render({ name: NAME, contents });

    expect(texts(page, ".lumis-diffs-code").join("")).toBe(contents);
    expect(texts(page, ".lumis-diffs-number")).toEqual(
      contents
        .trimEnd()
        .split("\n")
        .map((_, index) => String(index + 1)),
    );
    expect(texts(page, ".lumis-diffs-name")).toEqual([NAME]);
    expect(page.querySelectorAll(".lumis-diffs-digits-3")).toHaveLength(1);
    expect(page.querySelectorAll("[style], .lumis-diffs-sign")).toHaveLength(0);
  });

  it("colors a line as renderDiff does", async () => {
    const contents = commitFile("after", NAME);
    const before = { name: NAME, contents: commitFile("before", NAME) };
    const diff = document.createElement("div");
    diff.innerHTML = await renderDiff(diffFiles(before, { name: NAME, contents }), {
      lineDiffType: "none",
    });
    const page = await render({ name: NAME, contents });
    const lines = [...page.querySelectorAll(".lumis-diffs-code")].map((code) => code.innerHTML);

    const rows = [...diff.querySelectorAll(".lumis-diffs-context, .lumis-diffs-added")];
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      const number = Number(row.querySelectorAll(".lumis-diffs-number")[1]?.textContent);
      expect(row.querySelector(".lumis-diffs-code")?.innerHTML).toBe(lines[number - 1]);
    }
  });

  it("takes the options that renderDiff takes", async () => {
    const page = await render(
      { name: "a.rs", contents: "let x = 1;\n\nlet y = 2;" },
      { disableFileHeader: true, disableLineNumbers: true, overflow: "wrap" },
    );

    expect(page.querySelectorAll(".lumis-diffs-header, .lumis-diffs-number")).toHaveLength(0);
    expect(page.querySelectorAll(".lumis-diffs-wrap")).toHaveLength(1);
    expect(texts(page, ".lumis-diffs-row")).toEqual(["let x = 1;\n", "\n", "let y = 2;\n"]);
  });

  it("shows a range of lines with the numbers and colors they have in the whole file", async () => {
    // Line 99 is inside a comment that starts above the range.
    const contents = `${"\n".repeat(96)}/*\nlet a = 1;\nlet b = 2;\n*/\nlet c = 3;\nlet d = 4;\n`;
    const file = { name: "a.rs", contents };
    const whole = await render(file);

    const part = await render(file, { lines: [99, 101] });
    expect(texts(part, ".lumis-diffs-number")).toEqual(["99", "100", "101"]);
    expect(rowHtml(part)).toEqual(rowHtml(whole).slice(98, 101));
    expect(texts(part, ".lumis-diffs-t-keyword")).toEqual(["let"]);
    expect(part.querySelectorAll(".lumis-diffs-digits-3")).toHaveLength(1);

    const upTo99 = await render(file, { lines: [99, 99] });
    expect(texts(upTo99, ".lumis-diffs-number")).toEqual(["99"]);
    expect(upTo99.querySelectorAll(".lumis-diffs-digits-2")).toHaveLength(1);
  });

  it("stops a range at the end of the file, and rejects one without a line", async () => {
    const file = { name: "a.rs", contents: "let a = 1;\nlet b = 2;\n" };

    const page = await render(file, { lines: [2, 1000] });
    expect(texts(page, ".lumis-diffs-number")).toEqual(["2"]);
    expect(page.querySelectorAll(".lumis-diffs-digits-1")).toHaveLength(1);
    for (const lines of [
      [3, 4],
      [0, 1],
      [2, 1],
      [1.5, 2],
      [1, Number.NaN],
    ] as const) {
      await expect(renderFile(file, { lines })).rejects.toThrow(
        /^lines \[.*\] holds no line of a\.rs, which has 2 lines$/u,
      );
    }
  });

  it("draws a file without colors when it reaches the time limit", async () => {
    const contents = "let x = f(1);\n".repeat(30_000);
    const options = { budget: { timeLimit: 20 }, lines: [1, 2] } as const;
    const page = await render({ name: "slow.rs", contents }, options);

    expect(page.querySelectorAll("[data-lumis-diffs-colors='none']")).toHaveLength(1);
    expect(texts(page, ".lumis-diffs-header")).toEqual(["slow.rsnot highlighted: time limit"]);
    expect(texts(page, ".lumis-diffs-code")).toEqual(["let x = f(1);\n", "let x = f(1);\n"]);
    expect(page.querySelectorAll("[class^='lumis-diffs-t-']")).toHaveLength(0);
  });

  it("renders an empty file and escapes its name", async () => {
    const page = await render({ name: "<b>.txt", contents: "" });

    expect(texts(page, ".lumis-diffs")).toEqual(["<b>.txt"]);
  });

  it("rejects a language with no parser", async () => {
    await expect(renderFile({ name: "a.py", contents: "x\n" })).rejects.toThrow(
      "@lumis-sh/wasm-python for a.py",
    );
  });
});
