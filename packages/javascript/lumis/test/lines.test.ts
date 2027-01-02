/**
 * `lines` changes how much is highlighted, never how.
 *
 * `mise run test-javascript` runs this file on the native addon and on
 * `web-tree-sitter`. Comparing each with its own whole-file output is what pins
 * the two together, since the conformance fixtures pin that output.
 */
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { createHighlighter, type Highlighter } from "../src/index.js";
import { htmlLinked } from "../src/formatters.js";
import { guess } from "../src/languages.js";
import type { HighlightEvent, HighlightOptions, LineSpec } from "../src/types.js";
import { localPackageLanguage } from "./wasm.js";

const SAMPLES = new URL("../../../../samples/", import.meta.url);
const LANGUAGES = [
  "bash",
  "comment",
  "css",
  "diff",
  "elixir",
  "go",
  "html",
  "java",
  "javascript",
  "json",
  "markdown",
  "markdown_inline",
  "python",
  "rust",
  "tsx",
  "typescript",
];

/** What each byte of each line holds. */
function byLine(source: string, painted: string[]): string[][] {
  let start = 0;
  return source.split(/(?<=\n)/u).map((line) => {
    const end = start + Buffer.byteLength(line);
    const scope = painted.slice(start, end);
    start = end;
    return scope;
  });
}

describe("lines", () => {
  let hl: Highlighter;

  beforeAll(async () => {
    hl = await createHighlighter({ languages: LANGUAGES.map((id) => localPackageLanguage(id)) });
  });

  /**
   * The open scopes and decorations of every byte, outermost first. The events
   * must cover each byte once, in order, or a dropped one would read as plain.
   */
  function scopes(source: string, language: string, options: HighlightOptions = {}): string[] {
    let events: readonly HighlightEvent[] = [];
    hl.highlight(
      source,
      {
        language,
        render(_source, rendered) {
          events = rendered;
          return "";
        },
      },
      options,
    );

    const pieces = events.filter((event) => event.type === "source");
    expect([...pieces.map((piece) => piece.start), Buffer.byteLength(source)]).toEqual([
      0,
      ...pieces.map((piece) => piece.end),
    ]);

    const painted = Array.from<string>({ length: Buffer.byteLength(source) });
    const open: string[] = [];
    for (const event of events) {
      if (event.type === "start") open.push(`${event.scope}.${event.language}`);
      else if (event.type === "decorationStart") open.push(JSON.stringify(event.decoration));
      else if (event.type === "annotationStart") open.push("annotation");
      else if (event.type === "source") painted.fill(open.join(" "), event.start, event.end);
      else open.pop();
    }
    return painted;
  }

  /** The 1-based lines of `source` that hold any highlight. */
  function highlighted(source: string, lines: LineSpec[]): number[] {
    const painted = scopes(source, "rust", { lines });
    return byLine(source, painted).flatMap((scope, index) =>
      scope.some((value) => value !== "") ? [index + 1] : [],
    );
  }

  it("keeps the scopes of every sample in the lines, and none outside", () => {
    let compared = 0;
    for (const name of readdirSync(SAMPLES)) {
      const source = readFileSync(new URL(name, SAMPLES), "utf8");
      const language = guess(name, source);
      const count = source.split("\n").length;
      if (!LANGUAGES.includes(language) || count < 6 || count > 2000) continue;

      const budget = { timeLimit: 0 };
      const whole = byLine(source, scopes(source, language, { budget }));
      const third = Math.floor(count / 3);
      const half = Math.floor(count / 2);
      const few: LineSpec[] = [[half + 1, half + 5], third];
      const many = Array.from({ length: Math.floor(count / 7) }, (_, index) => index * 7 + 3);
      for (const lines of [few, many]) {
        const inside = (line: number): boolean =>
          lines.some((spec) =>
            typeof spec === "number" ? spec === line : spec[0] <= line && line <= spec[1],
          );
        const expected = whole.map((scope, index) =>
          inside(index + 1) ? scope : scope.map(() => ""),
        );
        expect(byLine(source, scopes(source, language, { budget, lines })), name).toEqual(expected);
      }
      compared += 1;
    }
    expect(compared).toBeGreaterThanOrEqual(14);
  });

  it("renders the whole source, with colors in the lines only", () => {
    const source = "function load(options) {\n  return options;\n}\n";
    const html = hl.highlight(source, htmlLinked({ language: "typescript" }), { lines: [2] });

    expect(html).toBe(
      '<pre class="lumis"><code class="language-typescript" translate="no" tabindex="0">' +
        '<span class="l-line" data-line="1">function load(options) {</span>\n' +
        '<span class="l-line" data-line="2">  <span class="l-keyword-return">return</span> ' +
        '<span class="l-variable-parameter">options</span>' +
        '<span class="l-punctuation-delimiter">;</span></span>\n' +
        '<span class="l-line" data-line="3">}</span></code></pre>',
    );
  });

  it("takes lines in any order, and ignores those the source does not have", () => {
    const source = "let a = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;";

    expect(highlighted(source, [[3, 4], 1])).toEqual([1, 3, 4]);
    expect(
      highlighted(source, [
        [2, 3],
        [1, 2],
      ]),
    ).toEqual([1, 2, 3]);
    expect(highlighted(source, [[0, 1]])).toEqual([1]);
    expect(highlighted(source, [[4, Number.POSITIVE_INFINITY]])).toEqual([4]);
    expect(highlighted(source, [[9, 12]])).toEqual([]);
    expect(highlighted(source, [[3, 1]])).toEqual([]);
    expect(highlighted(source, [])).toEqual([]);
  });

  it("counts lines in a source that is not ASCII", () => {
    expect(highlighted('let é = "日本";\nlet b = "🙂";\nlet c = 3;\n', [2])).toEqual([2]);
  });

  it("marks rainbow brackets in the lines only, at their depth in the source", () => {
    const source = "fn a() {\n    b((1));\n}\n";
    const whole = scopes(source, "rust", { rainbowBrackets: true });
    const some = scopes(source, "rust", { rainbowBrackets: true, lines: [2] });

    expect(whole[15]).toContain('{"type":"rainbowBracket","depth":2}');
    expect(some.slice(9, 21)).toEqual(whole.slice(9, 21));
    expect(some.slice(0, 9).every((scope) => scope === "")).toBe(true);
  });

  it("marks changed words in the lines only", () => {
    const source = "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n";
    const lines = byLine(source, scopes(source, "diff", { wordDiff: true, lines: [3] }));

    expect(lines[2].join()).toContain("diffWord");
    expect(lines[1].join("")).toBe("");
  });

  it("places annotations outside the lines", () => {
    const painted = scopes("let a = 1;\nlet b = 2;\n", "rust", {
      lines: [2],
      annotations: [{ range: { type: "offset", start: 4, end: 5 }, data: "note" }],
    });
    expect(painted[4]).toBe("annotation");
  });
});
