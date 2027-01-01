# Proofs

One picture per step, drawn from the code in this package. Regenerate them all with `pnpm --filter @lumis-sh/diffs run proof`, or one with its number.

## 01: one command gates every commit

The four steps of `check` and their results, then the lint errors for a file that uses `any`, `!`, `undefined` and a nullable string as a condition.

```bash
pnpm --filter @lumis-sh/diffs run proof 01
```

![Results of the four check steps above the lint errors for the banned patterns](./01-check.png)

## 02: `parsePatch` reads git patches

The data `parsePatch` returns for two patches, beside git's own count for the same text. The first patch is Lumis commit `605f3b65d`. The second holds one file of each kind: new, mode change, CRLF, deleted, renamed, empty, binary, no final newline, and names with a space or an accent.

```bash
pnpm --filter @lumis-sh/diffs run proof 02
```

![Tables of parsed files, each beside git's diffstat of the same patch](./02-parse-patch.png)

## 03: `diffFiles` compares two versions of a file

`diffFiles` gets the files of the same commit before and after it, and never sees the patch. Its counts match git's diffstat, and its hunk ranges match the ones in git's patch.

```bash
pnpm --filter @lumis-sh/diffs run proof 03
```

![Table of compared files beside git's diffstat, above the hunk ranges from both](./03-diff-files.png)

## 04: one HTML string per line, colored from the whole file

Ten lines of a real file, cut from a highlight of the whole file, beside the same lines highlighted alone. Below them are the HTML of one line and the error that names every parser package to install.

```bash
pnpm --filter @lumis-sh/diffs run proof 04
```

![Two columns of the same code, with the lines that lose their classes marked in yellow, above an HTML string and an error](./04-highlight-lines.png)
