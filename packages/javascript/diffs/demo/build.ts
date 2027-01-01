/**
 * Writes `demo/out/index.html`, one page that needs no network. Takes a nonce for
 * its policy. The default is for trying the page, since a nonce in a file is no
 * protection on a real site.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import { buildDiffCss, diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation, RenderDiffOptions } from "../src/index.js";
import { commitFile, commitPatch } from "../test/fixture.js";
import { PAGE_CSS } from "./page-css.js";

const [nonce = "lumis-diffs-demo"] = process.argv.slice(2);

const LIGHT_DARK = "packages/javascript/lumis/src/core/light-dark.ts";
const HTML_RS = "crates/lumis-core/src/formatter/html.rs";

/** Marks some text on a line of the new file. */
function message(name: string, line: number, text: string, note: string): DiffCodeAnnotation {
  const code = commitFile("after", name).split("\n")[line - 1] ?? "";
  const column = code.indexOf(text);
  if (column === -1) throw new Error(`Line ${line} of ${name} has no ${text}`);
  return {
    name,
    side: "additions",
    start: { line, column },
    end: { line, column: column + text.length },
    message: note,
  };
}

const OPTIONS: RenderDiffOptions = {
  expandUnchanged: true,
  folds: [{ name: LIGHT_DARK, side: "additions", lines: [1, 5], label: "documentation" }],
  annotations: [
    message(
      HTML_RS,
      255,
      "light_dark",
      "New helper for the format! calls that this commit removes below.",
    ),
    message(
      HTML_RS,
      256,
      "{property}: {light}; ",
      "A browser without light-dark() keeps this declaration and drops the next one.",
    ),
    message(
      LIGHT_DARK,
      6,
      "lightDark",
      "The same helper as light_dark in html.rs, for the JavaScript formatters.",
    ),
  ],
};

const files = parsePatch(commitPatch).map(({ name }) =>
  diffFiles(
    { name, contents: commitFile("before", name) },
    { name, contents: commitFile("after", name) },
  ),
);
const unified = await renderDiff(files, OPTIONS);
const split = await renderDiff(files, { ...OPTIONS, diffStyle: "split" });
const { outputFiles } = await build({
  entryPoints: [join(import.meta.dirname, "client.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  write: false,
});
const script = outputFiles.map(({ text }) => text).join("");
const css = buildDiffCss({ light: githubLight, dark: githubDark });
const policy = `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lumis Diffs demo</title>
<style nonce="${nonce}">${css}${PAGE_CSS}</style>
</head>
<body>
<header>
<h1>Lumis Diffs demo</h1>
<p>Lumis commit 605f3b65d in ${files.length} files, rendered on a server.</p>
<ul>
<li>Click a line to write a comment.</li>
<li>Click a line number to select the line. Shift extends the selection, and Ctrl or ⌘ adds a range. Alt, or Option on a Mac, selects the whole function around it. Arrow keys and Enter do the same from a number.</li>
<li>Point at an underlined range to read its message. There are two in the first file and one in light-dark.ts.</li>
<li>Click a row such as “unchanged” to open it.</li>
</ul>
</header>
<div class="bar">
<fieldset>
<legend>View</legend>
<label><input type="radio" name="view" value="unified" checked> Unified</label>
<label><input type="radio" name="view" value="split"> Split</label>
</fieldset>
<output>Nothing selected</output>
</div>
<main>${unified}</main>
<template>${split}</template>
<script nonce="${nonce}">${script}</script>
</body>
</html>
`;

const folder = join(import.meta.dirname, "out");
mkdirSync(folder, { recursive: true });
const path = join(folder, "index.html");
writeFileSync(path, html);
console.log(`${path}, ${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB, nonce ${nonce}`);
