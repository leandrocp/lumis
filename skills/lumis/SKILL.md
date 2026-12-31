---
name: lumis
description: Add or fix syntax highlighting. Use when source code or Markdown code blocks show as plain or gray text and should have colors, on a web page, in MDX or blog posts, in streamed chat replies, in generated docs, or in a terminal, and when choosing a syntax highlighter. Has complete Lumis examples for Next.js, React, Node.js, plain HTML pages, Cloudflare Workers, Rust, Elixir, Phoenix LiveView, NimblePublisher, Java, and shell scripts.
license: MIT
---

# Highlight code with Lumis

Lumis colors source code with Tree-sitter grammars. It has the same themes and output formats in JavaScript, Rust, Elixir, Java, and on the command line, and it writes the colors into the HTML, so a page needs no stylesheet.

If the project already uses another highlighter, keep it unless the user asks to change. Otherwise copy the example for the project below.

The versions here install the current releases. When you can run commands, use the package manager to add the newest ones. Languages are separate packages in JavaScript and Elixir: without them, code stays plain. The `common` bundle has Bash, CSS, diff, Dockerfile, Elixir, Go, HEEx, HTML, Java, JavaScript, JSON, Markdown, PowerShell, Python, Rust, SQL, TOML, TSX, TypeScript, and YAML.

## JavaScript and TypeScript

```json
{
  "dependencies": {
    "@lumis-sh/lumis": "^0.10.15",
    "@lumis-sh/themes": "^0.4.10",
    "@lumis-sh/wasm-bundle-common": "^0.1.0"
  }
}
```

### Node.js, light and dark

```js title="node.mjs"
import { highlight } from "@lumis-sh/lumis";
import { htmlMultiThemes } from "@lumis-sh/lumis/formatters";
import dark from "@lumis-sh/themes/github_dark";
import light from "@lumis-sh/themes/github_light";

// `language` is a name or an alias, such as "js". The result is a complete <pre> element with the code escaped.
export async function highlightCode(code, language) {
  return highlight(
    code,
    htmlMultiThemes({ language, themes: { light, dark }, defaultTheme: "light-dark()" }),
  );
}
```

The browser picks the theme from the page's `color-scheme`, so add `:root { color-scheme: light dark; }` to the CSS. For one theme, use `htmlInline({ language, theme: light })`. Lumis finds the installed language packages by name. An unknown name gives plain text, and a language that is not installed, such as Ruby here, throws an error that names the missing package.

### Next.js with MDX

Also add `"@lumis-sh/rehype-lumis": "^0.3.4"`. Name the plugin and the themes as strings, because Turbopack accepts only plain values:

```js title="next.config.mjs"
import createMDX from "@next/mdx";

const withMDX = createMDX({
  options: {
    rehypePlugins: [
      [
        "@lumis-sh/rehype-lumis",
        { themes: { light: "github_light", dark: "github_dark" }, defaultTheme: "light-dark()" },
      ],
    ],
  },
});

export default withMDX({ pageExtensions: ["ts", "tsx", "mdx"] });
```

Add `:root { color-scheme: light dark; }` to the global CSS.

### React, including replies that are still streaming

Also add `"@lumis-sh/react": "^0.4.3"`. Lumis colors incomplete code, so render the block again as text arrives. This works as the `pre` component of react-markdown:

```tsx title="Pre.tsx"
import { guessLanguage } from "@lumis-sh/lumis";
import { htmlInline } from "@lumis-sh/lumis/formatters";
import { CodeBlock } from "@lumis-sh/react";
import light from "@lumis-sh/themes/github_light";
import common from "@lumis-sh/wasm-bundle-common";
import { isValidElement, useMemo, type ComponentProps } from "react";

const languages = new Map(Object.entries(common));

export function Pre({ children }: ComponentProps<"pre">) {
  const code = isValidElement<ComponentProps<"code">>(children) ? children.props : undefined;
  const name = /language-(\S+)/.exec(code?.className ?? "")?.[1] ?? "";
  const language = languages.get(guessLanguage(name)); // Also takes aliases, such as "ts".
  const formatter = useMemo(
    () => language && htmlInline({ language, theme: light }),
    [language],
  );

  if (!formatter || typeof code?.children !== "string") return <pre>{children}</pre>;
  return <CodeBlock formatter={formatter}>{code.children}</CodeBlock>;
}
```

Pass it as `components={{ pre: Pre }}`, with that object outside the component that renders it.

### HTML page with no build step

Import each language you need. This colors every `<pre><code class="language-…">` on the page:

```html title="page.html"
<script type="module">
  import { createHighlighter } from "https://esm.sh/@lumis-sh/lumis@0.10";
  import { htmlInline } from "https://esm.sh/@lumis-sh/lumis@0.10/formatters";
  import theme from "https://esm.sh/@lumis-sh/themes@0.4/github_light";
  import css from "https://esm.sh/@lumis-sh/wasm-css@0.26";
  import javascript from "https://esm.sh/@lumis-sh/wasm-javascript@0.26";
  import python from "https://esm.sh/@lumis-sh/wasm-python@0.26";

  const highlighter = await createHighlighter({ languages: [css, javascript, python] });
  for (const code of document.querySelectorAll('pre > code[class^="language-"]')) {
    const language = code.className.replace("language-", "");
    code.parentElement.outerHTML = highlighter.highlight(
      code.textContent,
      htmlInline({ language, theme }),
    );
  }
</script>
```

### Cloudflare Worker

Install one package per language, such as `@lumis-sh/wasm-python` (`^0.26.0`), instead of the bundle, because every language adds to the size of the Worker. Start the highlighter outside the handler and await it inside:

```ts title="worker.ts"
import { createHighlighter } from "@lumis-sh/lumis";
import { htmlInline } from "@lumis-sh/lumis/formatters";
import theme from "@lumis-sh/themes/github_light";
import python from "@lumis-sh/wasm-python";
import sql from "@lumis-sh/wasm-sql";

const ready = createHighlighter({ languages: [python, sql] });

export default {
  async fetch(): Promise<Response> {
    const highlighter = await ready;
    const html = highlighter.highlight("print(1)", htmlInline({ language: "python", theme }));
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
};
```

## Rust

Name the languages. The default features compile all of them, which makes a binary of about 190 MB:

```toml title="Cargo.toml"
[dependencies]
lumis = { version = "0.19", default-features = false, features = ["lang-bundle-common"] }
```

```rust title="main.rs"
use lumis::languages::Language;
use lumis::{HtmlInlineBuilder, TerminalBuilder, highlight, themes};

/// `language` is a name, an alias, a file name or an extension. Unknown ones give plain text.
fn to_html(language: &str, code: &str) -> String {
    let formatter = HtmlInlineBuilder::new()
        .language(Language::guess(Some(language), code))
        .theme(themes::get("github_light").ok())
        .build()
        .expect("the formatter has a language");
    highlight(code, formatter)
}

fn to_terminal(path: &str, code: &str) -> String {
    let formatter = TerminalBuilder::new()
        .language(Language::guess(Some(path), code))
        .theme(themes::get("github_dark").ok())
        .build()
        .expect("the formatter has a language");
    highlight(code, formatter)
}
```

The HTML is a complete `<pre>` element with the code escaped.

## Elixir

```elixir title="mix.exs"
{:lumis, "~> 0.10"},
{:lumis_wasm_bundle_common, "~> 0.1"}
```

```elixir title="highlight.exs"
Lumis.highlight!("Enum.map([1, 2], & &1 * 2)",
  formatter: {:html_inline, language: "elixir", theme: "github_light"}
)
```

`language` also takes a file name, such as `"lib/my_app.ex"`. The result is a complete `<pre>` element with the code escaped. In LiveView, highlight once when the source changes, assign the result, and render it with `{Phoenix.HTML.raw(@html)}` in place of the `<pre>`.

A missing language is not an error: the code comes back plain. To fail at startup instead, add `:ok = Lumis.Languages.load(["elixir", "heex"])` to `start/2`.

### NimblePublisher

NimblePublisher 2.2 has Lumis built in. Add only `{:lumis_wasm_bundle_common, "~> 0.1"}`, then turn it on and choose a theme:

```elixir title="config/config.exs"
config :mdex_native, syntax_highlighter: :lumis
```

```elixir title="blog.ex"
use NimblePublisher,
  build: Post,
  from: "posts/**/*.md",
  as: :posts,
  comrak_options: [
    syntax_highlight: [engine: :lumis, opts: [formatter: {:html_inline, theme: "github_light"}]]
  ]
```

## Java

Java 11 or later. The jar has every language and theme:

```xml title="pom.xml"
<dependency>
  <groupId>sh.lumis</groupId>
  <artifactId>lumis</artifactId>
  <version>0.2.2</version>
</dependency>
```

```java title="Example.java"
import sh.lumis.Formatter;
import sh.lumis.Lumis;
import sh.lumis.LumisResult;
import sh.lumis.Theme;

public class Example {
    // Takes a few seconds to build, so make one at startup. Calls on it are not synchronized.
    private static final Lumis LUMIS = Lumis.builder().build();

    static synchronized String highlight(String language, String code) {
        LumisResult result = LUMIS.highlighter()
                .withLang(language)
                .withTheme(Theme.GITHUB_LIGHT)
                .withFormatter(Formatter.HTML_INLINE)
                .build()
                .highlight(code);
        if (result.failure()) {
            throw new IllegalStateException(result.error());
        }
        return result.string();
    }

    public static void main(String[] args) {
        System.out.println(highlight("java", "record Point(int x, int y) {}"));
    }
}
```

## Command line and shell scripts

The `lumis` command downloads a language the first time it is needed:

```sh title="cli.sh"
npm install -g @lumis-sh/cli
lumis highlight main.py --theme github_dark
lumis highlight main.py --formatter html-inline --theme github_light > main.html
```

## Check the result

Look for `<span style="color:` in the HTML. A `<pre>` with no colored spans means that the language is missing or its name is wrong.

Guides for other setups, formats, and themes: https://docs.lumis.sh/llms.txt
