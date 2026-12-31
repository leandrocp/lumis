import { readFile } from "node:fs/promises";
import { highlight } from "@lumis-sh/lumis";
import { htmlMultiThemes } from "@lumis-sh/lumis/formatters";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import common from "@lumis-sh/wasm-bundle-common";

export async function home() {
  const example = await highlight(
    await readFile("examples/deploy.js", "utf8"),
    htmlMultiThemes({
      language: common.javascript,
      themes: { light: githubLight, dark: githubDark },
      defaultTheme: "light-dark()",
    }),
  );
  return `<h1>Handbook</h1>\n${example}`;
}
