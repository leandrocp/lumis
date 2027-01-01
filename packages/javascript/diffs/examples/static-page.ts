/**
 * Writes the changes between two commits to `diff.html` and `diff.css`. Takes the
 * path of a Git repository, the two commits and a folder for the files. Run it in
 * the project that has the parser packages, because Lumis looks for them from the
 * working directory.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDiffCss, parsePatch, renderDiff } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const [repository, from, to, folder] = process.argv.slice(2);
if (repository == null || from == null || to == null || folder == null) {
  throw new Error("Pass a repository, two commits and a folder, such as . HEAD~1 HEAD out");
}

function git(repo: string, ...args: readonly string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 2 ** 30 });
}

const files = parsePatch(git(repository, "diff", from, to));
const html = await renderDiff(files, {
  diffStyle: "split",
  // A patch has only the lines around each change, and the colors need the whole file.
  loadDiffFiles: async ({ name, prevName = name }) => ({
    oldFile: { name: prevName, contents: git(repository, "show", `${from}:${prevName}`) },
    newFile: { name, contents: git(repository, "show", `${to}:${name}`) },
  }),
});

mkdirSync(folder, { recursive: true });
writeFileSync(
  join(folder, "diff.css"),
  `:root { color-scheme: light dark; }\n${buildDiffCss({ light: githubLight, dark: githubDark })}`,
);
writeFileSync(
  join(folder, "diff.html"),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Changes</title>
    <link rel="stylesheet" href="diff.css">
  </head>
  <body>${html}</body>
</html>
`,
);
console.log(`Wrote diff.html and diff.css for ${files.length} changed files`);
