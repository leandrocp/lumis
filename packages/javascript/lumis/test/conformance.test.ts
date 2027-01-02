import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import dracula from "../../themes/dist/json/dracula.json";
import dark from "../../../../fixtures/conformance-themes/dark.json";
import light from "../../../../fixtures/conformance-themes/light.json";
import mid from "../../../../fixtures/conformance-themes/mid.json";
import css from "../langs/css.ts";
import diff from "../langs/diff.ts";
import elixir from "../langs/elixir.ts";
import go from "../langs/go.ts";
import html from "../langs/html.ts";
import javascript from "../langs/javascript.ts";
import json from "../langs/json.ts";
import lua from "../langs/lua.ts";
import markdown from "../langs/markdown.ts";
import markdownInline from "../langs/markdown_inline.ts";
import mdx from "../langs/mdx.ts";
import python from "../langs/python.ts";
import php from "../langs/php.ts";
import rust from "../langs/rust.ts";
import { createHighlighter, highlightEvents } from "../src/index.js";
import {
  bbcodeScoped,
  htmlInline,
  htmlLinked,
  htmlMultiThemes,
  terminal,
} from "../src/formatters.js";
import type { Highlighter } from "../src/core/highlighter.js";
import type { HighlightEvent, Language, Theme } from "../src/types.js";

import { loadConformanceFixtures, type ConformanceFixture } from "./conformance.js";
import { configureLocalWasmResolver } from "./wasm.js";

const conformanceFixtures = loadConformanceFixtures();
const themes: Record<string, Theme> = {
  dark,
  dracula,
  light,
  mid,
};

const langBundles: Record<string, Language> = {
  json,
  diff,
  elixir,
  go,
  html,
  javascript,
  css,
  lua,
  markdown,
  markdownInline,
  mdx,
  python,
  php,
  rust,
};

function getLanguage(id: string): Language {
  const language = langBundles[id];
  if (!language) throw new Error(`No bundle for language "${id}" in test setup`);
  return language;
}

function getTheme(id: string): Theme {
  const theme = themes[id];
  if (!theme) throw new Error(`No theme for "${id}" in test setup`);
  return theme;
}

let highlighter: Highlighter;

beforeAll(async () => {
  configureLocalWasmResolver([
    "diff",
    "elixir",
    "go",
    "json",
    "html",
    "javascript",
    "css",
    "lua",
    "markdown",
    "markdown_inline",
    "python",
    "php",
    "rust",
  ]);
  // No `wasm` overrides. Parser bytes and the package that describes them have
  // to come from the same place: CI stages freshly built parsers while
  // `ensureLocalWasm` returns the committed fixture, which is a different build
  // of the same grammar.
  highlighter = await createHighlighter({
    languages: [
      json,
      diff,
      elixir,
      go,
      html,
      javascript,
      css,
      lua,
      markdown,
      markdownInline,
      mdx,
      python,
      php,
      rust,
    ],
  });
}, 120_000);

// Browsers run web-tree-sitter too, so a fixture skipped for it is skipped
// there as well.
const runtime = process.env.LUMIS_TEST_RUNTIME === "wasm" ? "web-tree-sitter" : undefined;

// The highlighter loaded every language up front, so the time is the render's.
function renderWithin<T>(fixture: ConformanceFixture, render: () => T): T {
  const started = performance.now();
  const output = render();
  if (fixture.returnsWithin !== undefined) {
    expect(performance.now() - started).toBeLessThanOrEqual(fixture.returnsWithin);
  }
  return output;
}

describe.each(conformanceFixtures.map((f) => [f.name, f]))("%s", (_name, fixture) => {
  const options = {
    rainbowBrackets: fixture.rainbowBrackets,
    wordDiff: fixture.wordDiff,
    budget: fixture.budget,
  };
  const skipped = runtime && fixture.skip?.[runtime];
  const highlight: Highlighter["highlight"] = (...args) =>
    renderWithin(fixture, () => highlighter.highlight(...args));

  beforeEach((context) => {
    if (skipped) context.skip(skipped);
  });

  it("events", () => {
    let events: HighlightEvent[] = [];
    highlight(
      fixture.source,
      {
        language: getLanguage(fixture.language),
        render(source) {
          events = highlightEvents(source, this.language, {
            ...options,
            annotations: fixture.annotations?.map(({ range, data }) => ({
              range: { type: "offset", ...range },
              data,
            })),
          });
          return "";
        },
      },
      options,
    );
    expect(events).toEqual(fixture.events);
  });

  it("html-inline", () => {
    const output = highlight(
      fixture.source,
      htmlInline({
        language: getLanguage(fixture.language),
        structure: fixture.structure,
        theme: getTheme(fixture.theme),
      }),
      options,
    );
    expect(output).toBe(fixture.htmlInline);
  });

  it("html-linked", () => {
    const output = highlight(
      fixture.source,
      htmlLinked({
        language: getLanguage(fixture.language),
        structure: fixture.structure,
      }),
      options,
    );
    expect(output).toBe(fixture.htmlLinked);
  });

  it("html-multi-themes", () => {
    const config = fixture.htmlMultiThemesOptions;
    // Reversed on purpose. Rust holds themes in a `HashMap` and sorts before
    // emitting, so output must not depend on the order the caller inserted
    // them. Feeding them in already-sorted order would not prove that.
    const formatterThemes = config
      ? Object.fromEntries(
          Object.entries(config.themes)
            .toReversed()
            .map(([name, theme]) => [name, getTheme(theme)]),
        )
      : { main: getTheme(fixture.theme) };
    const output = highlight(
      fixture.source,
      htmlMultiThemes({
        language: getLanguage(fixture.language),
        structure: fixture.structure,
        themes: formatterThemes,
        defaultTheme: config ? config.defaultTheme : "main",
        highlightLines: config?.highlightLines?.length
          ? { lines: config.highlightLines, style: "theme" }
          : undefined,
      }),
      options,
    );
    expect(output).toBe(fixture.htmlMultiThemes);
  });

  it("bbcodeScoped", () => {
    const output = highlight(
      fixture.source,
      bbcodeScoped({
        language: getLanguage(fixture.language),
      }),
      options,
    );
    expect(output).toBe(fixture.bbcode);
  });

  it("terminal", () => {
    const output = highlight(
      fixture.source,
      terminal({
        language: getLanguage(fixture.language),
        theme: getTheme(fixture.theme),
      }),
      options,
    );
    expect(output).toBe(fixture.terminal);
  });
});
