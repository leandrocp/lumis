import { readFileSync } from "node:fs";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { Parser, Query, Tree } from "web-tree-sitter";
import { createHighlighter, highlight } from "../src/index.js";
import {
  bbcodeScoped,
  htmlInline,
  htmlLinked,
  htmlMultiThemes,
  terminal,
} from "../src/formatters.js";
import * as formatterApi from "../src/formatters.js";
import type { Highlighter, Language, LanguageBundle, LanguageInput, Theme } from "../src/index.js";
import json from "../langs/json.ts";
import htmlLanguage from "../langs/html.ts";
import plaintext from "../langs/plaintext.ts";
import javascript from "../langs/javascript.ts";
import python from "../langs/python.ts";
import css from "../langs/css.ts";
import { bundledLanguages } from "../bundles/web.ts";
import { configureLocalWasmResolver, localPackageLanguage } from "./wasm.js";

import tokyonightMoon from "../../themes/dist/json/tokyonight_moon.json";
import dracula from "../../themes/dist/json/dracula.json";

interface GuessCase {
  name: string;
  input: string | null;
  source: string;
  expected: string;
}

const guessCases = JSON.parse(
  readFileSync(new URL("../../../../fixtures/language-guess-cases.json", import.meta.url), "utf8"),
) as GuessCase[];

const theme: Theme = tokyonightMoon;
const draculaTheme: Theme = dracula;
const lineNumberTheme: Theme = {
  name: "line-numbers",
  appearance: "dark",
  highlights: {
    normal: { fg: "#eeeeee", bg: "#111111" },
    highlighted: { bg: "#222222" },
    line_number: { fg: "#123456" },
    "line_number.highlighted": { fg: "#abcdef", bold: true },
    // Gutters are not language-specific. These deliberately conflicting
    // custom scopes must not affect any formatter.
    "line_number.plaintext": { fg: "#badbad" },
    "line_number.highlighted.plaintext": { fg: "#badbad" },
  },
};

/** Each `style` attribute is one injected CSS layer. */
function styledParagraphs(count: number): string {
  return Array.from({ length: count }, (_, index) => `<p style="margin: ${index}px">x</p>\n`).join(
    "",
  );
}

let hl: Highlighter;

beforeAll(async () => {
  configureLocalWasmResolver([
    "diff",
    "json",
    "javascript",
    "bash",
    "dockerfile",
    "css",
    "elixir",
    "html",
    "python",
    "ruby",
    "rust",
    "xml",
  ]);

  hl = await createHighlighter({
    languages: [json],
  });
}, 120_000);

function renderLightDarkHighlightedLine(
  lightBackground: string | undefined,
  darkBackground: string | undefined,
): string {
  const light = {
    ...theme,
    highlights: {
      ...theme.highlights,
      highlighted: {
        ...theme.highlights.highlighted,
        fg: "#111111",
        bg: lightBackground,
      },
    },
  };
  const dark = {
    ...draculaTheme,
    highlights: {
      ...draculaTheme.highlights,
      highlighted: {
        ...draculaTheme.highlights.highlighted,
        fg: "#eeeeee",
        bg: darkBackground,
      },
    },
  };

  return hl.highlight(
    '{"a": 1}',
    htmlMultiThemes({
      language: json,
      themes: { light, dark },
      defaultTheme: "light-dark()",
      highlightLines: { lines: [1], style: "theme" },
    }),
  );
}

describe("createHighlighter", () => {
  it("loads languages passed in init", () => {
    expect(hl.languages).toContain("json");
  });

  it("loads multiple languages passed in init", async () => {
    const multi = await createHighlighter({
      languages: [json, javascript],
    });

    expect(multi.languages).toContain("json");
    expect(multi.languages).toContain("javascript");
  });

  it("highlights injections when queries contain non-ASCII prefixes", async () => {
    const language = localPackageLanguage("json");
    const prefix = `; ${"é🙂".repeat(64)}\n`;
    const highlighter = await createHighlighter({
      languages: [
        {
          ...language,
          languagePackage: {
            ...language.languagePackage,
            languages: {
              json: {
                aliases: [],
                injections: `${prefix}((string_content) @injection.content (#set! injection.language "javascript"))\n`,
                locals: `${prefix}(string_content) @local.definition\n`,
                highlights: "(number) @number\n",
              },
            },
          },
        },
        javascript,
      ],
    });

    const output = highlighter.highlight(
      '{"code":"true","count":42}',
      htmlLinked({ language: "json" }),
    );

    expect(output).toContain('class="l-boolean">true</span>');
    expect(output).toContain('class="l-number">42</span>');
  });

  it("resolves an identifier-only initial language by id", async () => {
    const identifierOnly = await createHighlighter({
      languages: [{ id: "JSON", aliases: [] }],
    });

    expect(identifierOnly.languages).toContain("json");
    expect(identifierOnly.highlight('{"a": 1}', htmlLinked({ language: "JSON" }))).toContain(
      'class="l-number"',
    );
  });

  it("identifies an unknown initial language without suggesting a bundle is required", async () => {
    await expect(
      createHighlighter({ languages: [{ id: "not-a-language", aliases: [] }] }),
    ).rejects.toThrow('Unknown language "not-a-language"');
  });

  it("identifies an unknown language loaded later without suggesting a bundle is required", async () => {
    const highlighter = await createHighlighter({ languages: [] });

    await expect(highlighter.loadLanguage("not-a-language")).rejects.toThrow(
      'Unknown language "not-a-language"',
    );
  });

  it.each([
    { id: "json", aliases: [], packageName: "" },
    { id: "json", aliases: [], highlights: "(string) @string" },
    {
      id: "json",
      aliases: [],
      packageName: "@lumis-sh/wasm-json",
      highlights: "(string) @string",
    },
    {
      id: "json",
      aliases: [],
      packageName: undefined,
      highlights: "(string) @string",
      wasm: new Uint8Array(),
    },
  ])("rejects an incomplete initial language definition", async (language) => {
    await expect(createHighlighter({ languages: [language] })).rejects.toThrow(
      'Language "json" has an incomplete or conflicting load definition.',
    );
  });

  it.each([
    { aliases: [] },
    { id: "", aliases: [] },
    { id: "json" },
    { id: "json", aliases: "json" },
    { id: "json", aliases: [1] },
  ])("rejects a malformed initial language definition", async (language) => {
    await expect(
      createHighlighter({ languages: [language as unknown as Language] }),
    ).rejects.toThrow('Language definition has an invalid or missing "id" or "aliases".');
  });

  it.each(["injections", "locals", "brackets"] as const)(
    "rejects a non-string $field query at the shared boundary",
    async (field) => {
      const language = {
        id: `invalid-${field}`,
        aliases: [],
        highlights: "(string) @string",
        wasm: new Uint8Array(),
        [field]: {},
      } as unknown as Language;

      await expect(createHighlighter({ languages: [language] })).rejects.toThrow(
        `Language "invalid-${field}" has an incomplete or conflicting load definition.`,
      );
    },
  );

  it.each([
    Promise.resolve({ default: { id: "json" } }),
    async () => ({ default: { id: "json" } }),
  ])("validates the language returned by an import input", async (input) => {
    await expect(
      createHighlighter({ languages: [input as unknown as LanguageInput] }),
    ).rejects.toThrow('Language definition has an invalid or missing "id" or "aliases".');
  });

  it("validates every lazy handle in a language bundle", async () => {
    const valid = Object.assign(async () => json, { id: "json", aliases: [] });
    const invalid = Object.assign(async () => python, {
      id: "python",
      aliases: "python",
    });
    const bundle = { json: valid, python: invalid } as unknown as LanguageBundle;

    await expect(createHighlighter({ languages: [bundle] })).rejects.toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  it("validates a language returned by a lazy bundle handle", async () => {
    const invalid = Object.assign(async () => ({ id: "json" }) as unknown as Language, {
      id: "json",
      aliases: [],
    });
    const highlighter = await createHighlighter({
      languages: [{ json: invalid }],
    });

    await expect(highlighter.loadLanguage("json")).rejects.toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  it("validates a lazy bundle result resolved by an identifier-only input", async () => {
    const invalid = Object.assign(async () => ({ id: "json" }) as unknown as Language, {
      id: "json",
      aliases: [],
    });

    await expect(
      createHighlighter({
        languages: [{ json: invalid }, { id: "json", aliases: [] }],
      }),
    ).rejects.toThrow('Language definition has an invalid or missing "id" or "aliases".');
  });

  it("validates a language returned by a lazy async-helper reference", async () => {
    const invalid = Object.assign(async () => ({ id: "json" }) as unknown as Language, {
      id: "json",
      aliases: [],
    });

    await expect(highlight('{"a": 1}', htmlLinked({ language: invalid }))).rejects.toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  it("rejects an incomplete language definition loaded later", async () => {
    const highlighter = await createHighlighter();

    await expect(
      highlighter.loadLanguage({ id: "python", aliases: [], packageName: "" }),
    ).rejects.toThrow('Language "python" has an incomplete or conflicting load definition.');
  });

  it("rejects a malformed language definition loaded later", async () => {
    const highlighter = await createHighlighter();

    await expect(highlighter.loadLanguage({ id: "python" } as unknown as Language)).rejects.toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  it("rejects an incomplete language definition used by the async helper", async () => {
    const language: Language = { id: "json", aliases: [], packageName: "" };

    await expect(highlight('{"a": 1}', htmlLinked({ language }))).rejects.toThrow(
      'Language "json" has an incomplete or conflicting load definition.',
    );
  });

  it("rejects a malformed language definition used by the async helper", async () => {
    const language = { id: "json" } as unknown as Language;

    await expect(highlight('{"a": 1}', htmlLinked({ language }))).rejects.toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  it("rejects an incomplete language definition used by a sync highlighter", async () => {
    const highlighter = await createHighlighter({ languages: [json] });
    const language: Language = { id: "json", aliases: [], highlights: "" };

    expect(() => highlighter.highlight('{"a": 1}', htmlLinked({ language }))).toThrow(
      'Language "json" has an incomplete or conflicting load definition.',
    );
  });

  it("rejects a malformed language definition used by a sync highlighter", async () => {
    const highlighter = await createHighlighter({ languages: [json] });
    const language = { id: "json" } as unknown as Language;

    expect(() => highlighter.highlight('{"a": 1}', htmlLinked({ language }))).toThrow(
      'Language definition has an invalid or missing "id" or "aliases".',
    );
  });

  // What `import json from "@lumis-sh/wasm-json"` gives when the installed
  // package predates the language export: the parser's URL.
  const parserUrl = new URL("file:///app/node_modules/@lumis-sh/wasm-json/tree-sitter-json.wasm");
  const outdatedPackage = parserUrl as unknown as Language;

  it.each([
    ["createHighlighter", () => createHighlighter({ languages: [outdatedPackage] })],
    ["loadLanguage", async () => (await createHighlighter()).loadLanguage(outdatedPackage)],
    ["the async helper", () => highlight('{"a": 1}', htmlLinked({ language: outdatedPackage }))],
    [
      "a sync highlighter",
      async () =>
        (await createHighlighter({ languages: [json] })).highlight(
          '{"a": 1}',
          htmlLinked({ language: outdatedPackage }),
        ),
    ],
  ])("names an outdated parser package passed as a language to %s", async (_, use) => {
    await expect(use()).rejects.toThrow(
      `Expected a language but got the URL ${parserUrl.href}. Older @lumis-sh/wasm-* packages ` +
        "export their parser's URL instead of the language; update the package it came from.",
    );
  });

  it("always loads plaintext for fallback highlighting", () => {
    expect(hl.languages).toContain("plaintext");
  });

  it("loads languages dynamically via loadLanguage", async () => {
    await hl.loadLanguage(json);
    expect(hl.languages).toContain("json");
  });

  it("loads a lazy bundle through an ASCII-case-insensitive alias", async () => {
    const lazy = await createHighlighter({ languages: [bundledLanguages] });

    await lazy.loadLanguage("JS");

    expect(lazy.languages).toContain("javascript");
    expect(
      lazy.highlight("const value = 1", htmlInline({ language: "JS", theme: draculaTheme })),
    ).toContain('class="language-javascript"');
  });

  it("loads a catalog language through an alias before its id", async () => {
    const cold = await createHighlighter({ languages: [] });

    await cold.loadLanguage("Js");

    expect(cold.languages).toContain("javascript");
    expect(
      cold.highlight("const value = 1", htmlInline({ language: "js", theme: draculaTheme })),
    ).toContain('class="language-javascript"');
  });

  it("keeps loaded languages isolated per instance", async () => {
    const first = await createHighlighter({ languages: [json] });
    const second = await createHighlighter();

    expect(first.languages).toContain("json");
    expect(second.languages).toContain("plaintext");
    expect(second.languages).not.toContain("json");
  });

  it("restores specialized injections when a target language is loaded later", async () => {
    const source = 'element.innerHTML = "<strong>hello</strong>"';
    const dynamic = await createHighlighter({ languages: [javascript] });
    await dynamic.loadLanguage(htmlLanguage);
    const eager = await createHighlighter({ languages: [javascript, htmlLanguage] });

    expect(dynamic.highlight(source, htmlLinked({ language: javascript }))).toBe(
      eager.highlight(source, htmlLinked({ language: javascript })),
    );
  });
});

describe("hl.highlight", () => {
  it("produces inline-styled HTML with theme", () => {
    const html = hl.highlight('{"a": 1}', htmlInline({ language: json, theme }));
    expect(html).toContain('<pre class="lumis"');
    expect(html).toContain('class="language-json"');
    expect(html).toContain('data-line="1"');
    expect(html).toContain('style="color:');
  });

  it("accepts Language as language", () => {
    const html = hl.highlight('{"a": 1}', htmlInline({ language: json, theme }));
    expect(html).toMatch(/<span(?! class="l-line")/u);
    expect(html).toContain('class="language-json"');
  });

  it("accepts language aliases as strings", async () => {
    const jsHighlighter = await createHighlighter({
      languages: [javascript],
    });

    const html = jsHighlighter.highlight(
      "const x = 1",
      htmlInline({ language: "js", theme: draculaTheme }),
    );

    expect(html).toContain('class="language-javascript"');
    expect(html).toMatch(/<span(?! class="l-line")/u);
  });

  it("highlights Python class scopes when captures omit match metadata", async () => {
    const pythonHighlighter = await createHighlighter({ languages: [python] });
    const source = `from dataclasses import dataclass

@dataclass(frozen=True)
class User:
    name: str
    active: bool = True
`;

    const html = pythonHighlighter.highlight(source, htmlInline({ language: python, theme }));

    expect(html).toContain('class="language-python"');
    expect(html).toContain("User");
    expect(html).toMatch(/<span(?! class="l-line")/u);
  });

  it("adds custom class to pre element", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlInline({ language: json, theme, preClass: "code-block" }),
    );
    expect(html).toContain('class="lumis code-block"');
  });

  it("merges preAttrs and codeAttrs in every HTML formatter", () => {
    const attrs = {
      preClass: "shorthand",
      preAttrs: {
        class: "shorthand authored",
        style: "outline: 1px solid red",
        id: 'pre"&',
      },
      codeAttrs: {
        class: "copyable language-json",
        translate: "yes",
        tabindex: -1,
        id: 'code"&',
      },
    };
    const outputs = [
      hl.highlight('{"a": 1}', htmlInline({ language: json, theme, ...attrs })),
      hl.highlight('{"a": 1}', htmlLinked({ language: json, ...attrs })),
      hl.highlight(
        '{"a": 1}',
        htmlMultiThemes({ language: json, themes: { dark: theme }, ...attrs }),
      ),
    ];

    for (const html of outputs) {
      const pre = html.match(/^<pre[^>]*>/u)?.[0] ?? "";
      const code = html.match(/<code[^>]*>/u)?.[0] ?? "";

      expect(pre).toContain('id="pre&quot;&amp;"');
      expect(pre).toContain("outline: 1px solid red");
      expect(pre.match(/\bshorthand\b/gu)).toHaveLength(1);
      expect(pre.match(/\bauthored\b/gu)).toHaveLength(1);
      expect(code).toContain('class="language-json copyable"');
      expect(code).toContain('translate="yes"');
      expect(code).toContain('tabindex="-1"');
      expect(code).toContain('id="code&quot;&amp;"');
    }
  });

  it("writes boolean attributes bare and drops a default set to false", () => {
    const attrs = {
      preAttrs: { inert: true },
      codeAttrs: { translate: false },
    };
    const outputs = [
      hl.highlight('{"a": 1}', htmlInline({ language: json, theme, ...attrs })),
      hl.highlight('{"a": 1}', htmlLinked({ language: json, ...attrs })),
      hl.highlight(
        '{"a": 1}',
        htmlMultiThemes({ language: json, themes: { dark: theme }, ...attrs }),
      ),
    ];

    for (const html of outputs) {
      const pre = html.match(/^<pre[^>]*>/u)?.[0] ?? "";
      const code = html.match(/<code[^>]*>/u)?.[0] ?? "";

      expect(pre).toContain(" inert>");
      expect(code).not.toContain("translate");
      expect(code).toContain('tabindex="0"');
    }
  });

  it("refuses an attribute name that would break out of the tag", () => {
    expect(() =>
      hl.highlight(
        '{"a": 1}',
        htmlLinked({ language: json, preAttrs: { "x onclick=alert(1)": "y" } }),
      ),
    ).toThrow(/invalid HTML attribute name/u);
  });

  it("does not repeat a preClass that names one of the themes", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({ language: json, themes: { dark: theme }, preClass: theme.name }),
    );

    expect(html).toContain('class="lumis lumis-themes tokyonight_moon"');
  });

  it("writes only the token spans with the inline structure", () => {
    const source = "[1,\r\n2]\n";
    const outputs = [
      hl.highlight(source, htmlInline({ language: json, theme, structure: "inline" })),
      hl.highlight(source, htmlLinked({ language: json, structure: "inline" })),
      hl.highlight(
        source,
        htmlMultiThemes({
          language: json,
          themes: { dark: theme },
          defaultTheme: "dark",
          structure: "inline",
        }),
      ),
    ];

    expect(outputs[1]).toBe(
      '<span class="l-punctuation-bracket">[</span><span class="l-number">1</span><span class="l-punctuation-delimiter">,</span>\n<span class="l-number">2</span><span class="l-punctuation-bracket">]</span>',
    );
    for (const html of outputs) {
      expect(html).not.toMatch(/<pre|<code|l-line/u);
      expect(html.split("\n")).toHaveLength(2);
    }
  });

  it("ignores the options that describe a block with the inline structure", () => {
    const source = "[1,\n2]";
    const block = {
      preClass: "code",
      preAttrs: { id: "pre" },
      codeAttrs: { id: "code" },
      highlightLines: { lines: [1] },
      lineNumbers: true,
      header: { openTag: "<figure>", closeTag: "</figure>" },
    };
    const multiThemes = { language: json, themes: { dark: theme }, defaultTheme: "dark" };
    const pairs = [
      [
        htmlInline({ language: json, theme, structure: "inline" }),
        htmlInline({ language: json, theme, structure: "inline", ...block }),
      ],
      [
        htmlLinked({ language: json, structure: "inline" }),
        htmlLinked({ language: json, structure: "inline", ...block }),
      ],
      [
        htmlMultiThemes({ ...multiThemes, structure: "inline" }),
        htmlMultiThemes({ ...multiThemes, structure: "inline", ...block }),
      ],
    ] as const;

    for (const [spans, withBlockOptions] of pairs) {
      expect(hl.highlight(source, withBlockOptions)).toBe(hl.highlight(source, spans));
    }
  });

  it("refuses a structure other than block or inline", () => {
    const formatters = [
      // @ts-expect-error -- the value untyped JavaScript could pass
      htmlInline({ language: json, structure: "sentence" }),
      // @ts-expect-error -- the value untyped JavaScript could pass
      htmlLinked({ language: json, structure: "sentence" }),
      // @ts-expect-error -- the value untyped JavaScript could pass
      htmlMultiThemes({ language: json, themes: { dark: theme }, structure: "sentence" }),
    ];

    const render = (formatter: (typeof formatters)[number]) => () =>
      hl.highlight('{"a": 1}', formatter);

    for (const formatter of formatters) {
      expect(render(formatter)).toThrow('structure must be "block" or "inline", got "sentence"');
    }
  });

  it("accepts italic option", () => {
    const html = hl.highlight('{"a": 1}', htmlInline({ language: json, theme, italic: true }));
    expect(html).toContain('class="language-json"');
    expect(html).toContain("style=");
  });

  it("adds data-highlight attributes when enabled", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlInline({ language: json, theme, includeHighlights: true }),
    );
    expect(html).toContain("data-highlight=");
  });

  it("wraps output with header element", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlInline({
        language: json,
        theme,
        header: {
          openTag: '<div class="wrapper">',
          closeTag: "</div>",
        },
      }),
    );
    expect(html).toMatch(/^<div class="wrapper">/u);
    expect(html).toMatch(/<\/div>$/u);
  });

  it("produces CSS-class HTML for htmlLinked", () => {
    const html = hl.highlight('{"a": 1}', htmlLinked({ language: json }));
    expect(html).toContain('<pre class="lumis">');
    expect(html).toContain('class="language-json"');
    expect(html).toMatch(/class="l-(string|number|punctuation)/u);
  });

  it("produces nested bbcodeScoped tags and escapes raw brackets", async () => {
    const jsHighlighter = await createHighlighter({
      languages: [json, javascript],
    });

    const output = jsHighlighter.highlight(
      'const x = "[url=x]"\n',
      bbcodeScoped({ language: javascript }),
    );
    expect(output).toContain("[keyword-javascript]const[/keyword-javascript]");
    expect(output).toContain('[string-javascript]"&#91;url=x&#93;"[/string-javascript]');
  });

  it("wraps htmlLinked output with header", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlLinked({
        language: json,
        header: {
          openTag: '<div class="linked-wrapper">',
          closeTag: "</div>",
        },
      }),
    );
    expect(html).toMatch(/^<div class="linked-wrapper">/u);
    expect(html).toMatch(/<\/div>$/u);
  });

  it("throws for unloaded language", () => {
    expect(() =>
      hl.highlight("code", htmlInline({ language: { id: "python", aliases: [] }, theme })),
    ).toThrow(/not loaded/u);
  });

  it("uses plaintext when language is omitted", () => {
    const html = hl.highlight("plain text", htmlInline({ theme }));
    expect(html).toContain('class="language-plaintext"');
  });

  it("accepts a match limit without changing output on ordinary source", () => {
    const source = '{"a": 1, "b": [2, 3]}';
    const formatter = htmlInline({ language: json, theme });

    expect(hl.highlight(source, formatter, { budget: { matchLimit: 16_384 } })).toBe(
      hl.highlight(source, formatter),
    );
  });

  it("rejects a match limit tree-sitter would not accept", () => {
    const formatter = htmlInline({ language: json, theme });

    const render = (matchLimit: number) => () =>
      hl.highlight("[]", formatter, { budget: { matchLimit } });

    for (const matchLimit of [0, 65_537, 1.5, Number.NaN]) {
      expect(render(matchLimit)).toThrow(
        `budget.matchLimit must be an integer from 1 to 65536, got ${matchLimit}`,
      );
    }
    expect(render(65_536)).not.toThrow();
  });

  // A limit below the bracket depth starves the bracket query of capture lists,
  // so pairs drop out of the output. Only the addon runs a fresh cursor per
  // query; web-tree-sitter reuses one whose pool earlier tests have already
  // grown past any small limit, so there the call itself is what can be checked.
  it.runIf(process.env.LUMIS_TEST_RUNTIME === "native")(
    "applies the match limit to the rainbow bracket query",
    () => {
      const source = `${"[".repeat(8)}1${"]".repeat(8)}`;
      const formatter = htmlInline({ language: json, theme });
      const render = (matchLimit: number) =>
        hl.highlight(source, formatter, { rainbowBrackets: true, budget: { matchLimit } });

      expect(render(1)).not.toBe(render(4096));
      expect(render(65_536)).toBe(render(4096));
    },
  );

  it.runIf(process.env.LUMIS_TEST_RUNTIME === "wasm")(
    "passes the match limit to the rainbow bracket query",
    () => {
      const source = `${"[".repeat(8)}1${"]".repeat(8)}`;
      const formatter = htmlInline({ language: json, theme });
      const matches = vi.spyOn(Query.prototype, "matches");
      try {
        hl.highlight(source, formatter, { rainbowBrackets: true, budget: { matchLimit: 1 } });
        const withBrackets = matches.mock.calls.length;
        for (const [, options] of matches.mock.calls) {
          expect(options).toMatchObject({ matchLimit: 1 });
        }
        matches.mockClear();
        hl.highlight(source, formatter, { budget: { matchLimit: 1 } });
        expect(withBrackets).toBeGreaterThan(matches.mock.calls.length);
      } finally {
        matches.mockRestore();
      }
    },
  );
});

describe("budget", () => {
  let budgetHl: Highlighter;
  let injectingHl: Highlighter;

  // 20k unclosed brackets is the shape a budget exists for: the byte count
  // predicts nothing, and error recovery does far more work than it suggests.
  // 50 ms is not enough for it under either runtime, so these do not depend on
  // how fast the machine running them is. It is deliberately not larger: the
  // query pass is interruptible only where tree-sitter calls back, and on this
  // input shape web-tree-sitter goes minutes between callbacks once the
  // document is big enough, which would bound the render far past its limit
  // and make the suite crawl.
  const pathological = "[".repeat(20_000);
  const ordinary = '{"a": 1, "b": [2, 3]}';
  // The json highlight query keeps too little in progress for any document to
  // reach a match limit of 1; javascript's nests enough to.
  const nested = "const value = (1 + (2 * (3 - 4)));";

  beforeAll(async () => {
    budgetHl = await createHighlighter({ languages: [json, javascript] });
    injectingHl = await createHighlighter({ languages: [htmlLanguage, css] });
  });

  it("returns the whole document as plain text when the time budget is spent", () => {
    const html = budgetHl.highlight(pathological, htmlLinked({ language: json }), {
      budget: { timeLimit: 50 },
    });

    expect(html).toContain('data-lumis-budget="time"');
    expect(html).not.toMatch(/<span(?! class="l-line")/u);
    expect(html).toContain(pathological);
  });

  it("marks the pre on every html formatter", () => {
    for (const formatter of [
      htmlLinked({ language: json }),
      htmlInline({ language: json, theme }),
      htmlMultiThemes({ language: json, themes: { main: theme }, defaultTheme: "main" }),
    ]) {
      const html = budgetHl.highlight(pathological, formatter, { budget: { timeLimit: 50 } });
      expect(html).toContain('data-lumis-budget="time"');
    }
  });

  it("leaves a render inside its budget unmarked", () => {
    const html = budgetHl.highlight(ordinary, htmlLinked({ language: json }));

    expect(html).toMatch(/<span(?! class="l-line")/u);
    expect(html).not.toContain("data-lumis-budget");
  });

  // Only the addon runs a fresh cursor per query. web-tree-sitter reuses one
  // whose match pool earlier tests may already have grown past any small limit,
  // so whether the limit binds there depends on what ran before it — the same
  // reason the rainbow bracket match-limit test above is addon-only.
  it.runIf(process.env.LUMIS_TEST_RUNTIME !== "wasm")(
    "marks the pre and keeps highlighting when the match budget is spent",
    () => {
      const html = budgetHl.highlight(nested, htmlLinked({ language: javascript }), {
        budget: { matchLimit: 1 },
      });

      expect(html).toContain('data-lumis-budget="matches"');
      expect(html).toMatch(/<span(?! class="l-line")/u);
    },
  );

  // A capture pass whose last progress callback came just before the deadline
  // finishes past it. Rust checks the clock after every query pass and returns
  // the document plain when it ran out, so this runtime has to as well. The
  // clock is frozen and moved past the deadline only once `captures()` returns.
  it.runIf(process.env.LUMIS_TEST_RUNTIME === "wasm")(
    "returns the document plain when the deadline passes during the capture pass",
    () => {
      const capturesWithoutDelay = Object.getOwnPropertyDescriptor(Query.prototype, "captures")
        ?.value as Query["captures"];
      vi.useFakeTimers({ toFake: ["Date"] });
      const captures = vi.spyOn(Query.prototype, "captures").mockImplementation(function (
        this: Query,
        ...args: Parameters<Query["captures"]>
      ) {
        const result = capturesWithoutDelay.apply(this, args);
        vi.setSystemTime(Date.now() + 1000);
        return result;
      });
      try {
        const html = budgetHl.highlight(ordinary, htmlLinked({ language: json }), {
          budget: { timeLimit: 1000 },
        });

        expect(captures).toHaveBeenCalledOnce();
        expect(html).toContain('data-lumis-budget="time"');
        expect(html).not.toMatch(/<span(?! class="l-line")/u);
      } finally {
        captures.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  // Merging the layers into one stream comes after the last query, and nothing in
  // tree-sitter calls back during it. Deleting the tree comes right before, so
  // that is where the clock moves.
  it.runIf(process.env.LUMIS_TEST_RUNTIME === "wasm")(
    "returns the document plain when the deadline passes after the last query",
    () => {
      const deleteWithoutDelay = Object.getOwnPropertyDescriptor(Tree.prototype, "delete")
        ?.value as Tree["delete"];
      vi.useFakeTimers({ toFake: ["Date"] });
      const deleted = vi.spyOn(Tree.prototype, "delete").mockImplementation(function (this: Tree) {
        deleteWithoutDelay.call(this);
        vi.setSystemTime(Date.now() + 1000);
      });
      try {
        const source = JSON.stringify(Array.from({ length: 200 }, (_, index) => index));
        const html = budgetHl.highlight(source, htmlLinked({ language: json }), {
          budget: { timeLimit: 1000 },
        });

        expect(deleted).toHaveBeenCalledOnce();
        expect(html).toContain('data-lumis-budget="time"');
        expect(html).not.toMatch(/<span(?! class="l-line")/u);
        expect(html).toContain(source);
      } finally {
        deleted.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it.runIf(process.env.LUMIS_TEST_RUNTIME === "wasm")(
    "parses no further injection once the deadline has passed",
    () => {
      const parseWithoutDelay = Object.getOwnPropertyDescriptor(Parser.prototype, "parse")
        ?.value as Parser["parse"];
      vi.useFakeTimers({ toFake: ["Date"] });
      const parse = vi.spyOn(Parser.prototype, "parse").mockImplementation(function (
        this: Parser,
        ...args: Parameters<Parser["parse"]>
      ) {
        const tree = parseWithoutDelay.apply(this, args);
        if (parse.mock.calls.length === 2) vi.setSystemTime(Date.now() + 1000);
        return tree;
      });
      try {
        const html = injectingHl.highlight(
          styledParagraphs(20),
          htmlLinked({ language: htmlLanguage }),
          { budget: { timeLimit: 1000 } },
        );

        // The document, then the first of its 20 attributes.
        expect(parse).toHaveBeenCalledTimes(2);
        expect(html).toContain('data-lumis-budget="time"');
      } finally {
        parse.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  // CPU time rather than wall clock, which also counts the time a busy machine
  // gives to other processes.
  const leastCpuTime = (layers: number, runs: number) => {
    const source = styledParagraphs(layers);
    const times = Array.from({ length: runs }, () => {
      const started = process.cpuUsage();
      injectingHl.highlight(source, htmlLinked({ language: htmlLanguage }), {
        budget: { timeLimit: 0 },
      });
      const { user, system } = process.cpuUsage(started);
      return user + system;
    });
    return Math.min(...times);
  };

  // 16 times the injected layers should cost about 16 times as much. Searching
  // every layer at every boundary made it more than 100 times.
  it("takes time in proportion to the number of injected layers", { timeout: 120_000 }, () => {
    const few = leastCpuTime(250, 10);
    expect(leastCpuTime(4000, 2) / few).toBeLessThan(50);
  });

  it("leaves an ordinary document well inside its budget", () => {
    // The parser is already loaded by `beforeAll`, so this is not the
    // parser-load exclusion test — the CLI and Elixir suites own that, because
    // their processes do the loading. What it pins is that an explicit budget
    // is still a working budget, not one everything degrades under.
    //
    // 1 s against a render measured in microseconds. The assertion is that the
    // budget was not hit, so the headroom is deliberately large: the deadline
    // is wall clock, and a loaded runner can deschedule this process for longer
    // than a tight limit would allow.
    const html = budgetHl.highlight(ordinary, htmlLinked({ language: json }), {
      budget: { timeLimit: 1000 },
    });

    expect(html).toMatch(/<span(?! class="l-line")/u);
    expect(html).not.toContain("data-lumis-budget");
  });

  it("treats budget.timeLimit 0 as no limit", () => {
    const html = budgetHl.highlight(ordinary, htmlLinked({ language: json }), {
      budget: { timeLimit: 0 },
    });

    expect(html).toMatch(/<span(?! class="l-line")/u);
    expect(html).not.toContain("data-lumis-budget");
  });

  it("degrades under a formatter with nowhere to put the marker", () => {
    const text = budgetHl.highlight(pathological, terminal({ language: json, theme }), {
      budget: { timeLimit: 50 },
    });

    expect(text).toBe(pathological);
  });

  it("has nowhere to put the marker with the inline structure", () => {
    for (const formatter of [
      htmlLinked({ language: json, structure: "inline" }),
      htmlInline({ language: json, theme, structure: "inline" }),
      htmlMultiThemes({
        language: json,
        themes: { main: theme },
        defaultTheme: "main",
        structure: "inline",
      }),
    ]) {
      const html = budgetHl.highlight(pathological, formatter, { budget: { timeLimit: 50 } });
      expect(html).toBe(pathological);
    }
  });

  it("rejects a time limit that is not a whole number of milliseconds", () => {
    const formatter = htmlLinked({ language: json });
    const render = (timeLimit: number) => () =>
      budgetHl.highlight("[]", formatter, { budget: { timeLimit } });

    for (const timeLimit of [-1, 1.5, Number.NaN]) {
      expect(render(timeLimit)).toThrow(
        `budget.timeLimit must be a whole number of milliseconds, got ${timeLimit}`,
      );
    }
    expect(render(0)).not.toThrow();
  });
});

describe("plaintext", () => {
  let plaintextHl: Highlighter;

  beforeAll(async () => {
    plaintextHl = await createHighlighter({
      languages: [json, plaintext],
    });
  });

  it("renders when language is omitted (html_inline)", () => {
    const html = plaintextHl.highlight("just text\nwith <html> & stuff", htmlInline({ theme }));
    expect(html).toContain('class="language-plaintext"');
    expect(html).toContain("&lt;html&gt;");
    expect(html).toContain("&amp;");
    expect(html).toContain('data-line="1"');
    expect(html).toContain('data-line="2"');
    expect(html).not.toMatch(/<span(?! class="l-line")/u);
  });

  it("renders when language is omitted (html_linked)", () => {
    const html = plaintextHl.highlight("plain text", htmlLinked());
    expect(html).toContain('class="language-plaintext"');
    expect(html).toContain("plain text");
  });

  it("renders with language: plaintext", () => {
    const html = plaintextHl.highlight("hello world", htmlInline({ language: plaintext, theme }));
    expect(html).toContain('class="language-plaintext"');
    expect(html).not.toMatch(/<span(?! class="l-line")/u);
  });

  it("renders with plaintext Language", () => {
    const html = plaintextHl.highlight("hello world", htmlInline({ language: plaintext, theme }));
    expect(html).toContain('class="language-plaintext"');
    expect(html).not.toMatch(/<span(?! class="l-line")/u);
  });

  it("works with stateless highlight()", async () => {
    const html = await highlight("hello", htmlInline({ language: plaintext, theme }));
    expect(html).toContain('class="language-plaintext"');
  });

  it("adds custom class to pre element", () => {
    const html = plaintextHl.highlight(
      "text",
      htmlInline({ language: plaintext, theme, preClass: "my-class" }),
    );
    expect(html).toContain('class="lumis my-class"');
  });

  it("wraps with header element", () => {
    const html = plaintextHl.highlight(
      "text",
      htmlInline({
        language: plaintext,
        theme,
        header: { openTag: "<div>", closeTag: "</div>" },
      }),
    );
    expect(html).toMatch(/^<div>/u);
    expect(html).toMatch(/<\/div>$/u);
  });

  it("renders when createHighlighter() is created without explicit languages", async () => {
    const defaultHl = await createHighlighter();
    const html = defaultHl.highlight("plain text", htmlInline({ theme }));
    expect(html).toContain('class="language-plaintext"');
  });
});

describe("highlight() async", () => {
  it("auto-loads Language", async () => {
    const html = await highlight('{"a": 1}', htmlInline({ language: json, theme }));
    expect(html).toMatch(/<span(?! class="l-line")/u);
    expect(html).toContain('class="language-json"');
  });

  it("renders plaintext when language is omitted", async () => {
    const html = await highlight("hello", htmlInline({ theme }));
    expect(html).toContain('class="language-plaintext"');
  });

  it.each(guessCases)("guesses language internally: $name", async ({ input, source, expected }) => {
    const html = await highlight(
      source,
      htmlInline({ ...(input == null ? {} : { language: input }), theme: draculaTheme }),
    );
    expect(html).toContain(`class="language-${expected}"`);
  });
});

describe("htmlMultiThemes", () => {
  it("renders with two themes and CSS variables", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        defaultTheme: "light",
      }),
    );
    expect(html).toContain("lumis-themes");
    expect(html).toContain('class="language-json"');
    expect(html).toContain("--lumis");
  });

  it("inlines the default theme colors", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        defaultTheme: "dark",
      }),
    );
    expect(html).toContain("lumis-themes");
    expect(html).toContain("style=");
  });

  it("uses custom CSS variable prefix", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        defaultTheme: "light",
        cssVariablePrefix: "--my-prefix",
      }),
    );
    expect(html).toContain("--my-prefix");
  });

  it("adds custom class to pre element", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        preClass: "custom-class",
      }),
    );
    expect(html).toContain("custom-class");
  });

  it("accepts italic option", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        defaultTheme: "light",
        italic: true,
      }),
    );
    expect(html).toContain("lumis-themes");
    expect(html).toContain("style=");
  });

  it("adds data-highlight attributes when enabled", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        includeHighlights: true,
      }),
    );
    expect(html).toContain("data-highlight=");
  });

  it("highlights lines with the default theme's own colour", () => {
    const dark = {
      ...draculaTheme,
      highlights: {
        ...draculaTheme.highlights,
        highlighted: { ...draculaTheme.highlights.highlighted, fg: "#eeeeee" },
      },
    };
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark },
        defaultTheme: "dark",
        highlightLines: { lines: [1], style: "theme" },
      }),
    );
    expect(html).toContain(
      'style="display: inline-block; width: 100%; min-height: 1lh; vertical-align: top; color: #eeeeee; background-color: #44475a;"',
    );
  });

  it("highlights lines in both colour schemes", () => {
    const html = renderLightDarkHighlightedLine("#2f334d", "#44475a");

    expect(html).toContain(
      'style="display: inline-block; width: 100%; min-height: 1lh; vertical-align: top; background-color: #2f334d; background-color: light-dark(#2f334d, #44475a);"',
    );
  });

  it.each([
    ["light", undefined, "#44475a"],
    ["dark", "#2f334d", undefined],
  ])("keeps line layout without the %s highlighted background", (_theme, lightBg, darkBg) => {
    const html = renderLightDarkHighlightedLine(lightBg, darkBg);

    expect(html).toContain(
      '<span class="l-line" style="display: inline-block; width: 100%; min-height: 1lh; vertical-align: top;" data-line="1">',
    );
  });

  it("wraps output with header element", () => {
    const html = hl.highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
        header: {
          openTag: '<div class="multi-wrapper">',
          closeTag: "</div>",
        },
      }),
    );
    expect(html).toMatch(/^<div class="multi-wrapper">/u);
    expect(html).toMatch(/<\/div>$/u);
  });

  it("works with stateless highlight()", async () => {
    const html = await highlight(
      '{"a": 1}',
      htmlMultiThemes({
        language: json,
        themes: { light: theme, dark: draculaTheme },
      }),
    );
    expect(html).toContain("lumis-themes");
    expect(html).toContain('class="language-json"');
  });
});

describe("terminal", () => {
  it("produces ANSI escape codes with theme", () => {
    const output = hl.highlight('{"a": 1}', terminal({ language: json, theme }));
    expect(output).toContain("\u001B[");
  });

  it("outputs plain text without theme", () => {
    const output = hl.highlight('{"a": 1}', terminal({ language: json }));
    expect(output).toContain('{"a": 1}');
    expect(output).not.toContain("\u001B[");
  });

  it("works with stateless highlight()", async () => {
    const output = await highlight('{"a": 1}', terminal({ language: json, theme }));
    expect(output).toContain("\u001B[");
  });

  // The native addon formats in Rust and the Wasm runtime formats in
  // JavaScript. Every terminal option has to survive whichever boundary it
  // crosses; `background` and `width` did not, and nothing noticed.
  it("honours background and width on whichever runtime formats", () => {
    const output = hl.highlight(
      '{"a": 1}',
      terminal({ language: json, theme, background: "theme", width: 40 }),
    );

    // tokyonight_moon's `normal` background, #222436.
    expect(output).toContain("48;2;34;36;54");
    expect(output).toContain("      ");
  });
});

describe("highlightLines", () => {
  it("htmlInline: highlighted lines get style attribute", () => {
    const html = hl.highlight(
      '{"a": 1}\n{"b": 2}\n{"c": 3}',
      htmlInline({
        language: json,
        theme,
        highlightLines: { lines: [[2, 2]] },
      }),
    );
    expect(html).toMatch(/style="[^"]*"[^>]*data-line="2"|data-line="2"[^>]*style="/u);
  });

  it("htmlInline: highlighted lines with custom class", () => {
    const html = hl.highlight(
      '{"a": 1}\n{"b": 2}\n{"c": 3}',
      htmlInline({
        language: json,
        theme,
        highlightLines: { lines: [[1, 1]], class: "my-highlight" },
      }),
    );
    expect(html).toContain("my-highlight");
  });

  it("htmlInline: highlighted lines with custom style string", () => {
    const html = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      htmlInline({
        language: json,
        theme,
        highlightLines: {
          lines: [[1, 2]],
          style: "background-color: yellow",
        },
      }),
    );
    expect(html).toContain("background-color: yellow");
  });

  it("htmlLinked: highlighted lines get default class", () => {
    const html = hl.highlight(
      '{"a": 1}\n{"b": 2}\n{"c": 3}',
      htmlLinked({
        language: json,
        highlightLines: { lines: [[2, 2]] },
      }),
    );
    expect(html).toContain("highlighted");
  });

  it("htmlLinked: highlighted lines with custom class name", () => {
    const html = hl.highlight(
      '{"a": 1}\n{"b": 2}\n{"c": 3}',
      htmlLinked({
        language: json,
        highlightLines: { lines: [[1, 3]], class: "hl-line" },
      }),
    );
    expect(html).toContain("hl-line");
  });

  it("terminal: a highlighted line takes the theme's highlighted background", () => {
    const output = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      terminal({ language: json, theme, highlightLines: { lines: [[1, 1]] } }),
    );

    // tokyonight_moon's `highlighted` background, #2f334d.
    expect(output).toContain("48;2;47;51;77");
  });

  it("terminal: an explicit background wins over the theme", () => {
    const output = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      terminal({
        language: json,
        theme,
        highlightLines: { lines: [[2, 2]], background: "#ff0000" },
      }),
    );

    expect(output).toContain("48;2;255;0;0");
  });

  it("bbcodeScoped: a highlighted line is wrapped in [highlighted]", () => {
    const output = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      bbcodeScoped({ language: json, highlightLines: { lines: [[1, 1]] } }),
    );

    expect(output).toContain("[highlighted]");
    expect(output).toContain("[/highlighted]");
  });

  it("bbcodeScoped: no lines means no line structure at all", () => {
    const plain = hl.highlight('{"a": 1}\n{"b": 2}', bbcodeScoped({ language: json }));

    expect(plain).not.toContain("[highlighted]");
  });
});

// Whichever runtime formats — the native addon in Rust, or the Wasm runtime in
// JavaScript — has to render the same gutter, so these run on both.
describe("lineNumbers", () => {
  const threeLines = '{"a": 1}\n{"b": 2}\n{"c": 3}';

  it("htmlInline: each line carries a gutter element", () => {
    const html = hl.highlight(
      threeLines,
      htmlInline({ language: json, theme: lineNumberTheme, lineNumbers: true }),
    );

    expect(html).toContain(
      '<span class="l-line-number" style="-webkit-user-select: none; user-select: none; color: #123456;" aria-hidden="true">1</span>',
    );
    expect(html).toContain(
      '<span class="l-line-number" style="-webkit-user-select: none; user-select: none; color: #123456;" aria-hidden="true">3</span>',
    );
  });

  it("htmlInline: nothing is added without the option", () => {
    const html = hl.highlight(threeLines, htmlInline({ language: json, theme }));

    expect(html).not.toContain("l-line-number");
  });

  it("htmlLinked: the gutter carries the number data-line does", () => {
    const html = hl.highlight(threeLines, htmlLinked({ language: json, lineNumbers: true }));

    expect(html).toContain('data-line="1"><span class="l-line-number" aria-hidden="true">1</span>');
    expect(html).toContain('data-line="3"><span class="l-line-number" aria-hidden="true">3</span>');
  });

  it("HTML: a highlighted gutter uses the CursorLineNr class and style", () => {
    const inline = hl.highlight(
      threeLines,
      htmlInline({
        language: json,
        theme: lineNumberTheme,
        lineNumbers: true,
        highlightLines: { lines: [[2, 2]] },
      }),
    );
    const linked = hl.highlight(
      threeLines,
      htmlLinked({
        language: json,
        lineNumbers: true,
        highlightLines: { lines: [[2, 2]] },
      }),
    );

    expect(inline).toContain(
      '<span class="l-line-number l-line-number-highlighted" style="-webkit-user-select: none; user-select: none; color: #abcdef; font-weight: bold;" aria-hidden="true">2</span>',
    );
    expect(linked).toContain(
      '<span class="l-line-number l-line-number-highlighted" aria-hidden="true">2</span>',
    );
  });

  it("htmlMultiThemes: each line carries a gutter element", () => {
    const html = hl.highlight(
      threeLines,
      htmlMultiThemes({
        language: json,
        themes: { dark: lineNumberTheme },
        defaultTheme: "dark",
        lineNumbers: true,
        highlightLines: { lines: [[2, 2]] },
      }),
    );

    expect(html).toContain(
      '<span class="l-line-number" style="-webkit-user-select: none; user-select: none; color:#123456; --lumis-dark-font-style:normal; --lumis-dark-font-weight:normal; --lumis-dark-text-decoration:none;" aria-hidden="true">1</span>',
    );
    expect(html).toContain(
      '<span class="l-line-number l-line-number-highlighted" style="-webkit-user-select: none; user-select: none; color:#abcdef; font-weight:bold; --lumis-dark-font-style:normal; --lumis-dark-font-weight:bold; --lumis-dark-text-decoration:none;" aria-hidden="true">2</span>',
    );
  });

  it("terminal: the gutter is padded to the widest number", () => {
    const tenLines = Array.from({ length: 10 }, (_, index) => `{"a": ${index}}`).join("\n");
    const output = hl.highlight(tenLines, terminal({ language: json, lineNumbers: true }));

    expect(output).toContain(" 1 ");
    expect(output).toContain("10 ");
  });

  it("terminal: regular and highlighted gutters use their Neovim styles", () => {
    const output = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      terminal({
        language: json,
        theme: lineNumberTheme,
        lineNumbers: true,
        highlightLines: { lines: [[2, 2]] },
      }),
    );

    expect(output).toContain("38;2;18;52;86m1 ");
    expect(output).toContain("38;2;171;205;239m");
    expect(output).toContain("\u001B[1m2 ");
  });

  // Neovim draws the number column with `CursorLineNr` alone, so `CursorLine`
  // does not reach it: a highlighted line's background starts at its text.
  it("terminal: a highlighted line does not paint its gutter", () => {
    const output = hl.highlight(
      '{"a": 1}\n{"b": 2}',
      terminal({
        language: json,
        lineNumbers: true,
        highlightLines: { lines: [[1, 1]], background: "#ff0000" },
      }),
    );

    expect(output.startsWith("1 ")).toBe(true);
    expect(output).toContain("48;2;255;0;0");
  });

  it("terminal: nothing is added without the option", () => {
    const output = hl.highlight(threeLines, terminal({ language: json }));

    expect(output.startsWith("1 ")).toBe(false);
  });

  // A terminal writes nothing at all for the line a trailing newline opens, so
  // numbering it would leave a bare number after the output.
  it("terminal: the line a trailing newline opens carries no number", () => {
    const output = hl.highlight('{"a": 1}\n', terminal({ language: json, lineNumbers: true }));

    expect(output.startsWith("1 ")).toBe(true);
    expect(output.endsWith("\n")).toBe(true);
    expect(output).not.toContain("2 ");
  });
});

describe("package exports", () => {
  it("does not expose defineFormatter on the formatter entrypoint", () => {
    expect("defineFormatter" in formatterApi).toBe(false);
  });
});

describe("elements that keep many matches open", () => {
  it("preserves Tree-sitter capture precedence for other query families", async () => {
    const cssHighlighter = await createHighlighter({ languages: [css] });

    const output = cssHighlighter.highlight("* { }", bbcodeScoped({ language: css }));

    expect(output).toBe(
      "[character-special-css][operator-css]*[/operator-css][/character-special-css] " +
        "[punctuation-bracket-css]{[/punctuation-bracket-css] " +
        "[punctuation-bracket-css]}[/punctuation-bracket-css]",
    );
  });

  it("keeps the trailing text scope of an element wrapping thousands of nodes", async () => {
    // Each html `(element (start_tag (tag_name) @_tag) (text) @markup.*)` pattern
    // stays in progress from `<code>` until a direct `(text)` child arrives, so
    // every capture inside the element finishes behind it. Replaying captures
    // from matches() keeps the capture list pool at the matches genuinely in
    // progress, so the `<code>` match is never evicted and its trailing text
    // keeps `markup.raw`.
    const spans = Array.from({ length: 4000 }, (_, i) => `<span class="tok">t${i}</span>`).join("");
    const source = `<pre><code>${spans}() {}</code></pre>\n`;
    const htmlHighlighter = await createHighlighter({ languages: [htmlLanguage] });

    const output = htmlHighlighter.highlight(source, bbcodeScoped({ language: htmlLanguage }));

    expect(output).toContain("[markup-raw-html]() {}[/markup-raw-html]");
  });
});
