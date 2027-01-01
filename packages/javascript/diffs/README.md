# @lumis-sh/diffs

Diff and code rendering on top of [Lumis](https://lumis.sh). It will take a patch or two versions of a file and return a highlighted diff as finished HTML.

The package is private and under construction. [proof/README.md](./proof/README.md) shows what each step added.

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
