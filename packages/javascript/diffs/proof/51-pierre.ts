import { join } from "node:path";
import { build } from "esbuild";
import { toPierreAnnotations } from "../src/index.js";
import { goFile, loadDiffFiles } from "./49-paths.js";
import { proofPage } from "./page.js";

const STYLE = `
  #unified, #split { --diffs-font-size: 11px; --diffs-line-height: 17px; }
  .symbol { margin: 4px 12px; padding: 2px 10px; border: 1px solid #0969da; border-radius: 6px; background: #ddf4ff; font: 12px/20px system-ui, sans-serif; }
`;

/** JSON that cannot end the script it is in. */
function json(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", String.raw`\u003c`);
}

/** `FileDiff` of `@pierre/diffs` 1.7.3 draws the page from the data of this package. */
export async function pierreAnnotations(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [join(import.meta.dirname, "pierre-app.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2024",
    write: false,
  });
  const script = outputFiles.map(({ text }) => text).join("");
  const fileDiff = goFile([0, 1]);
  const input = {
    fileDiff,
    lineAnnotations: await toPierreAnnotations(fileDiff, { loadDiffFiles }),
  };
  return proofPage(
    "@pierre/diffs 1.7.3 draws the definition of each hunk",
    "parsePatch and toPierreAnnotations give the data, and the component of that library draws it with renderAnnotation.",
    `<style>${STYLE}</style><div id="unified"></div><h2>Split view</h2><div id="split"></div>
     <script>globalThis.pierreInput = ${json(input)}</script>
     <script>${script.replaceAll("</script", String.raw`<\/script`)}</script>`,
  );
}
