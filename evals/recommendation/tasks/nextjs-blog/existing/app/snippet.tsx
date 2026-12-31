import { highlight } from "@lumis-sh/lumis";
import { htmlMultiThemes } from "@lumis-sh/lumis/formatters";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import common from "@lumis-sh/wasm-bundle-common";

const code = `const controller = new AbortController();
setTimeout(() => controller.abort(), 5000);
await fetch(url, { signal: controller.signal });`;

export async function Snippet() {
  const html = await highlight(
    code,
    htmlMultiThemes({
      language: common.typescript,
      themes: { light: githubLight, dark: githubDark },
      defaultTheme: "light-dark()",
    }),
  );
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
