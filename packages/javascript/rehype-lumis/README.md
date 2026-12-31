# @lumis-sh/rehype-lumis

[rehype](https://github.com/rehypejs/rehype) plugin for [Lumis](https://lumis.sh) syntax highlighting.

Finds `<pre><code class="language-*">` elements in the hast tree and replaces them with highlighted output.
Authored classes, styles, ids, ARIA attributes, and data attributes on both elements are preserved.

## Install

```sh
npm install @lumis-sh/rehype-lumis @lumis-sh/lumis @lumis-sh/themes \
  @lumis-sh/wasm-javascript @lumis-sh/wasm-bundle-web
```

## Coding agents

The [Lumis skill](https://docs.lumis.sh/installation#coding-agents) gives your coding agent working Lumis code to copy when you ask for syntax highlighting:

```sh
npx skills add leandrocp/lumis --skill lumis
```

## Quick start

```typescript
import rehypeParse from 'rehype-parse'
import rehypeStringify from 'rehype-stringify'
import { unified } from 'unified'
import rehypeLumis from '@lumis-sh/rehype-lumis'
import { htmlInline } from '@lumis-sh/lumis/formatters'
import javascript from '@lumis-sh/wasm-javascript'
import dracula from '@lumis-sh/themes/dracula'

const result = await unified()
  .use(rehypeParse, { fragment: true })
  .use(rehypeLumis, {
    formatter: (language) => htmlInline({ language, theme: dracula }),
    languages: [javascript],
  })
  .use(rehypeStringify)
  .process('<pre><code class="language-javascript">const x = 1</code></pre>')

console.log(String(result))
```

`formatter` receives the language detected from the code block and returns a Lumis [Formatter](https://github.com/leandrocp/lumis/tree/main/packages/javascript/lumis#output-formats). Any built-in or custom formatter works.

Each language loads from its installed package the first time a matching code block is found. Code blocks with unavailable languages render as plain text.

## Theme names

When you only need to choose themes, name them. This also works where options must be plain values, such as `next.config.mjs`:

```typescript
unified().use(rehypeLumis, { theme: 'dracula' })
```

Names load from the installed `@lumis-sh/themes` in Node. In code bundled for the browser, pass the theme object.

## Multiple themes

```typescript
import { htmlMultiThemes } from '@lumis-sh/lumis/formatters'
import githubLight from '@lumis-sh/themes/github_light'
import githubDark from '@lumis-sh/themes/github_dark'

unified()
  .use(rehypeLumis, {
    formatter: (language) => htmlMultiThemes({
      language,
      themes: { light: githubLight, dark: githubDark },
    }),
    languages: [javascript],
  })
```

## Using bundles

You can pass a [bundle](https://github.com/leandrocp/lumis/tree/main/packages/javascript/lumis#bundles) to make a group of languages available:

```typescript
import web from '@lumis-sh/wasm-bundle-web'

unified()
  .use(rehypeLumis, {
    formatter: (language) => htmlInline({ language, theme: dracula }),
    languages: [web],
  })
```

## Language detection

The plugin reads the language from (in order):

1. `class="language-*"` on the `<code>` element
2. `class="language-*"` on the `<pre>` element
3. `data-language` attribute on the `<pre>` element
4. `language` attribute on the `<pre>` element

Unlabeled blocks render as plain text. Set `defaultLanguage` to another language,
or `false` to skip them. A `nohighlight` or `no-highlight` class on either element
skips that block. See the [integration guide](https://docs.lumis.sh/integrations/rehype-lumis).

## Options

Pass exactly one of `theme`, `themes` or `formatter`.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `theme` | `string \| Theme` | | One theme, by `@lumis-sh/themes` name or as an object |
| `themes` | `Record<string, string \| Theme>` | | Several themes, such as `{ light: 'github_light', dark: 'github_dark' }` |
| `defaultTheme` | `string` | | With `themes`, the key written inline, or `'light-dark()'` |
| `formatter` | `(language: string \| undefined) => Formatter` | | Creates a Lumis formatter for each code block |
| `languages` | `LanguageInput[]` | `[]` | Languages to make available. Accepts Language objects or bundles. |
| `defaultLanguage` | `string \| false` | `"plaintext"` | Language for unlabeled blocks, or `false` to leave them untouched. |
| `inlineCode` | `boolean` | `false` | Also highlight inline `<code>` that names its language, such as `` `x = 1{:python}` ``. See [Inline code](https://docs.lumis.sh/integrations/rehype-lumis#inline-code). |
