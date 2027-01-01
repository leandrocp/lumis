/**
 * Puts the notes of a review agent on a diff. Writes `review.html` into a folder
 * and prints what the agent reads and which notes the diff cannot show. The notes
 * are a fixed list, so no model runs. Run it in the project that has the parser
 * packages, because Lumis looks for them from the working directory.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDiffCss, diffFiles, renderDiff, summarize, summaryToMarkdown } from "@lumis-sh/diffs";
import type { DiffPathAnnotation, UnresolvedPath } from "@lumis-sh/diffs";
import { escape } from "@lumis-sh/lumis/formatters/html";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const before = `export interface Cart {
  prices: number[];
}

export function Cart(prices: number[]): Cart {
  return { prices };
}

export function total(cart: Cart): number {
  let sum = 0;
  for (const price of cart.prices) sum += price;
  return sum;
}

export function isEmpty(cart: Cart): boolean {
  return cart.prices.length === 0;
}
`;
const after = `export interface Cart {
  prices: number[];
  currency: string;
}

export function Cart(prices: number[], currency = "EUR"): Cart {
  return { prices, currency };
}

export function total(cart: Cart): number {
  return cart.prices.reduce((sum, price) => sum + price);
}
`;

const [folder] = process.argv.slice(2);
if (folder == null) throw new Error("Pass a folder for review.html, such as out");

const file = diffFiles({ name: "cart.ts", contents: before }, { name: "cart.ts", contents: after });

// A model reads this text. `summary` has the same definitions as `path` and `kind`.
const summary = await summarize(file);
console.log(summaryToMarkdown(summary));

// What the model answers, with a `path` and a `kind` from the summary.
const notes: (DiffPathAnnotation & { message: string })[] = [
  { path: ["total"], kind: "function", message: "Throws for a cart without prices." },
  // The change deletes this function, so the note is on its removed lines.
  { path: ["isEmpty"], kind: "function", message: "Is this still called somewhere?" },
  { path: ["Cart"], kind: "function", message: "Who relies on EUR as the default?" },
  // An interface and a function have this name. Without a `kind`, the note is on neither.
  { path: ["Cart"], message: "Document the new currency." },
];

const unresolved: UnresolvedPath[] = [];
const html = await renderDiff(file, {
  annotations: notes,
  onUnresolvedPaths: (found) => {
    unresolved.push(...found);
  },
});

console.log("Notes that the diff cannot show:");
for (const { item, reason, side } of unresolved) {
  console.log(`- ${item.path.join(" › ")}: ${reason} (${side ?? "both versions"})`);
}

const shown = notes.filter((note) => !unresolved.some(({ item }) => item === note));
const list = shown.map(
  ({ path, message }) => `<li>${escape(`${path.join(" › ")}: ${message}`)}</li>`,
);

mkdirSync(folder, { recursive: true });
// With `attach` on the page, each note also shows while the mouse is on its definition.
writeFileSync(
  join(folder, "review.html"),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Review of cart.ts</title>
    <style>
      :root { color-scheme: light dark; }
      ${buildDiffCss({ light: githubLight, dark: githubDark })}
    </style>
  </head>
  <body><ul>${list.join("")}</ul>${html}</body>
</html>
`,
);
