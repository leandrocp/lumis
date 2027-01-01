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
