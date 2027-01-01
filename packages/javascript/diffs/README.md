# @lumis-sh/diffs

Diff and code rendering on top of [Lumis](https://lumis.sh). It takes two versions of a file and returns a highlighted diff as finished HTML, which needs no script, no shadow root and no `style` attribute.

The package is private and under construction. [proof/README.md](./proof/README.md) shows what each step added.

## Render a diff

```ts
import { buildDiffCss, diffFiles, renderDiff } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const file = diffFiles(
  { name: "math.ts", contents: "const a = 1\n" },
  { name: "math.ts", contents: "const a = 2\n" },
);

const html = await renderDiff(file);
const css = buildDiffCss({ light: githubLight, dark: githubDark });
```

Put `css` on the page once, as a file or in a `<style>` with your policy's nonce. The language comes from the file name, and its parser package, here `@lumis-sh/wasm-typescript`, has to be installed.

Colors follow the page's `color-scheme`, so a page that sets none shows the light theme:

```css
:root {
  color-scheme: light dark;
}
```

`renderDiff` needs both versions in full. `parsePatch` reads a patch into the same data, but `renderDiff` rejects that data for now, because a patch lacks the code that its colors depend on.

## Develop

Build Lumis once, because this package imports its `dist`:

```bash
pnpm --filter @lumis-sh/lumis run build
pnpm --filter @lumis-sh/lumis run build:native
```

Types, formatting, lint and tests run as one command. No CI job runs them for this package, so run it before every commit:

```bash
pnpm --filter @lumis-sh/diffs run check
```

The proof pictures need Chromium:

```bash
pnpm --filter @lumis-sh/diffs exec playwright install chromium
pnpm --filter @lumis-sh/diffs run proof
```
