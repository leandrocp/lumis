# Proofs

One picture per step, drawn from the code in this package. Regenerate them all with `pnpm --filter @lumis-sh/diffs run proof`, or one with its number.

## 01: one command gates every commit

The four steps of `check` and their results, then the lint errors for a file that uses `any`, `!`, `undefined` and a nullable string as a condition.

```bash
pnpm --filter @lumis-sh/diffs run proof 01
```

![Results of the four check steps above the lint errors for the banned patterns](./01-check.png)
