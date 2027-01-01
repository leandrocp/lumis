# @lumis-sh/vite

Highlights code in Vite HTML entry points with Lumis. The plugin uses Vite's
`transformIndexHtml` hook, so it is specifically for Vite rather than a generic
Rollup plugin.

## Install

```sh
npm install -D @lumis-sh/vite
npm install @lumis-sh/lumis @lumis-sh/themes @lumis-sh/wasm-javascript
```

## Coding agents

The [Lumis skill](https://docs.lumis.sh/installation#coding-agents) helps your coding agent set up Lumis when you ask for syntax highlighting. It has examples for Next.js, React and Node.js, and links to the guides for other setups, such as Vite:

```sh
npx skills add leandrocp/lumis --skill lumis
```

## Usage

```js
import {defineConfig} from 'vite'
import lumis from '@lumis-sh/vite'
import {htmlMultiThemes} from '@lumis-sh/lumis/formatters'
import javascript from '@lumis-sh/wasm-javascript'
import githubDark from '@lumis-sh/themes/github_dark'
import githubLight from '@lumis-sh/themes/github_light'

export default defineConfig({
  plugins: [
    lumis({
      languages: [javascript],
      formatter: (language) =>
        htmlMultiThemes({
          language,
          themes: {light: githubLight, dark: githubDark},
          defaultTheme: 'light-dark()',
        }),
    }),
  ],
})
```

Write blocks as `<pre><code class="language-javascript">...</code></pre>`, or set
`data-language` on `<pre>`. Authored attributes on both elements are preserved.
Unlabeled blocks are left untouched; set `defaultLanguage: 'plaintext'` to format
them too. Use `nohighlight` on either element to skip a block. Set `inlineCode: true`
to also highlight a labeled `<code>` outside a `<pre>`.

See the [Vite integration guide](https://docs.lumis.sh/integrations/vite) for behavior,
language preloading, and a complete example.
