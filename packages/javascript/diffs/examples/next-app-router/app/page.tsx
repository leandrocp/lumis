/** A server component, so the highlighter and the parsers stay on the server. */
import type { ReactNode } from "react";
import { buildDiffCss, diffFiles, renderDiff } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import { Review } from "./review";

const before = `export const retries = 3;
export const timeout = 1000;
`;
const after = `export const retries = 5;
export const timeout = 1000;
`;

const css = `:root { color-scheme: light dark; }
${buildDiffCss({ light: githubLight, dark: githubDark })}`;

export default async function Page(): Promise<ReactNode> {
  const file = diffFiles(
    { name: "config.ts", contents: before },
    { name: "config.ts", contents: after },
  );
  return (
    <main>
      <style>{css}</style>
      <Review html={await renderDiff(file)} />
    </main>
  );
}
