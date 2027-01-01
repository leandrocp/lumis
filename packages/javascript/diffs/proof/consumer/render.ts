/** Runs in the project that proof 32 installs the package into. Prints the HTML and CSS of a diff. */
import { readFileSync } from "node:fs";
import { buildDiffCss, renderDiff } from "@lumis-sh/diffs";
import type { FileDiffMetadata } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const file: FileDiffMetadata = JSON.parse(readFileSync("file.json", "utf8"));
const html = await renderDiff(file);
const css = buildDiffCss({ light: githubLight, dark: githubDark });
console.log(JSON.stringify({ html, css }));

// Fails when TypeScript does not find the types, since then this is no error.
// @ts-expect-error -- HTML is a string
export const wrong: number = html;
