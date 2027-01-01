import { highlight } from "@lumis-sh/lumis";
import { htmlLinked } from "@lumis-sh/lumis/formatters";
import { guess } from "@lumis-sh/lumis/languages";
import { describe, expect, it } from "vitest";
import { highlightLines, loadParsers } from "../src/highlight.js";
import { parsePatch } from "../src/index.js";
import { commitFile, commitPatch } from "./fixture.js";

/** What the CSS gets for the tokens of a line, with a mark between two bytes of it. */
async function order(
  name: string,
  contents: string,
  marked?: readonly [start: number, end: number],
): Promise<unknown[]> {
  const [start, end] = marked ?? [0, 0];
  const range = {
    type: "position",
    start: { line: 0, column: start },
    end: { line: 0, column: end },
  } as const;
  const marks = marked == null ? [] : [{ range, data: { type: "word", kind: "added" } as const }];
  const { lines } = await highlightLines({ name, contents }, {}, marks);
  return [...lines.join("").matchAll(/data-lumis-diffs-ltr="([^"]*)">([^<]*)/gu)].map(
    ([, words, text]) => [text, words],
  );
}

describe("highlightLines", () => {
  it("colors every file of a real commit as htmlLinked does", async () => {
    const names = parsePatch(commitPatch).map((file) => file.name);
    expect(names).toHaveLength(17);

    for (const name of names) {
      const contents = commitFile("after", name);
      const html = await highlight(
        contents,
        htmlLinked({ language: guess(name), structure: "inline" }),
      );

      expect((await highlightLines({ name, contents })).lines, name).toEqual(
        html.replaceAll('class="l-', 'class="ldf-t-').split("\n"),
      );
    }
  });

  it("closes a token at the end of each line it spans", async () => {
    const contents = "/* one\n   two */\nlet x = 1;\n";

    expect((await highlightLines({ name: "a.rs", contents })).lines.slice(0, 2)).toEqual([
      '<span class="ldf-t-comment">/* one</span>',
      '<span class="ldf-t-comment">   two */</span>',
    ]);
  });

  it("says which tokens a browser would draw in the wrong place", async () => {
    expect(await order("a.rs", "let x = 1; // one")).toEqual([]);
    expect(await order("a.rs", "let x = 1; // שלום")).toEqual([["// שלום", "apart"]]);
    // The mark is on the second word.
    expect(await order("a.rs", "// שלום חבר", [12, 18])).toEqual([
      ["// שלום ", "apart"],
      ["חבר", "apart"],
    ]);
    expect(await order("a.css", ".שלום, b {}")).toEqual([
      [".", "end"],
      [",", "start"],
    ]);
  });

  it("returns one entry per line, without line endings", async () => {
    expect((await highlightLines({ name: "a.unknown", contents: "a\r\n\n<b>" })).lines).toEqual([
      "a",
      "",
      "&lt;b&gt;",
    ]);
  });

  it("takes a language that the file name does not say", async () => {
    const contents = "let x = 1;\n";

    expect(await highlightLines({ name: "snippet", contents, lang: "rust" })).toEqual(
      await highlightLines({ name: "a.rs", contents }),
    );
  });

  it("names every parser package that is not installed", async () => {
    const files = ["a.rs", "b.rb", "c.java", "d.rb"].map((name) => ({ name, contents: "x\n" }));

    await expect(loadParsers(files)).rejects.toThrow(
      /Install or update:\n {2}@lumis-sh\/wasm-ruby for b\.rb\n {2}@lumis-sh\/wasm-java for c\.java$/u,
    );
    await expect(highlightLines({ name: "b.rb", contents: "x\n" })).rejects.toThrow(
      "@lumis-sh/wasm-ruby for b.rb",
    );
  });
});
