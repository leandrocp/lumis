/**
 * A language one highlighter loaded is ready for another highlighter's walk to
 * descend into, without that highlighter naming it, because instantiating a
 * parser whose bytes are already here is synchronous.
 */
import type { Formatter, Language } from "../../src/types.ts";
import { createHighlighter } from "../../src/index.browser.ts";
import { importedLanguage } from "./imported-language.ts";

export interface InjectionOutcome {
  /** Fenced languages the markdown-only highlighter highlighted. */
  injected?: string[];
  /** A Python-only document, after a Rust package claimed the alias `python`. */
  injectedClaimedAlias?: string[];
  /** The same, from a highlighter with a resolver of its own. */
  injectedWithResolver?: string[];
  error?: string;
}

declare global {
  interface Window {
    lumisInjection?: InjectionOutcome;
  }
}

function injectedLanguages(language: Language): Formatter {
  return {
    language,
    render(_source, events) {
      const seen = new Set<string>();
      for (const event of events) {
        if (event.type === "start" && !event.language.startsWith("markdown")) {
          seen.add(event.language);
        }
      }
      return [...seen].sort().join(",");
    },
  };
}

const pythonDocument = ["```python", "x = 1", "```", ""].join("\n");
const document = ["```rust", "fn main() {}", "```", "", "```python", "x = 1", "```", ""].join("\n");

try {
  const markdown = await importedLanguage("markdown", [await importedLanguage("markdown_inline")]);
  await createHighlighter({ languages: [await importedLanguage("rust", undefined, ["python"])] });

  const plain = await createHighlighter({ languages: [markdown] });
  const resolved = await createHighlighter({
    languages: [markdown],
    wasmResolver: () => {
      throw new Error("not reached: every parser here is imported");
    },
  });
  window.lumisInjection = {
    injected: plain.highlight(document, injectedLanguages(markdown)).split(","),
    injectedClaimedAlias: plain
      .highlight(pythonDocument, injectedLanguages(markdown))
      .split(",")
      .filter(Boolean),
    injectedWithResolver: resolved
      .highlight(document, injectedLanguages(markdown))
      .split(",")
      .filter(Boolean),
  };
} catch (error) {
  window.lumisInjection = { error: String(error) };
}
