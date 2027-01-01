import { highlight } from "@lumis-sh/lumis";
import { htmlLinked } from "@lumis-sh/lumis/formatters";
import { guess } from "@lumis-sh/lumis/languages";
import { describe, expect, it } from "vitest";
import { highlightLines, loadParsers } from "../src/highlight.js";
import { parsePatch } from "../src/index.js";
import { commitFile, commitPatch } from "./fixture.js";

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
        html.replaceAll('class="l-', 'class="lumis-diffs-t-').split("\n"),
      );
    }
  });

  it("closes a token at the end of each line it spans", async () => {
    const contents = "/* one\n   two */\nlet x = 1;\n";

    expect((await highlightLines({ name: "a.rs", contents })).lines.slice(0, 2)).toEqual([
      '<span class="lumis-diffs-t-comment">/* one</span>',
      '<span class="lumis-diffs-t-comment">   two */</span>',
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
    const files = ["a.rs", "b.py", "c.go", "d.py"].map((name) => ({ name, contents: "x\n" }));

    await expect(loadParsers(files)).rejects.toThrow(
      /Install or update:\n {2}@lumis-sh\/wasm-python for b\.py\n {2}@lumis-sh\/wasm-go for c\.go$/u,
    );
    await expect(highlightLines({ name: "b.py", contents: "x\n" })).rejects.toThrow(
      "@lumis-sh/wasm-python for b.py",
    );
  });
});
