import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { DIFF_CSS, proofPage } from "./page.js";

/** What a page can do with the attribute. */
const CSS = `
  .ldf-file[data-lumis-diffs-no-symbols]::after {
    content: "No symbols: " attr(data-lumis-diffs-no-symbols);
    display: block;
    padding: 4px 12px;
    background: #fff8c5;
  }
`;

function change(name: string, code: string): FileDiffMetadata {
  return diffFiles(
    { name, contents: code },
    { name, contents: code.replace("const one = 1", "const one = 2").replace("red", "blue") },
  );
}

const CODE = "function first() {\n  const one = 1;\n  return one;\n}\n";

const PATCH = `--- src/patch-alone.ts
+++ src/patch-alone.ts
@@ -12,3 +12,3 @@ function first() {
   start();
-  const one = 1;
+  const one = 2;
   return one;
`;

export async function noSymbols(): Promise<string> {
  const files = [
    change("src/with-symbols.ts", CODE),
    change("src/with-a-syntax-error.ts", CODE.replace("return one", "return = one")),
    change("src/style.css", "a {\n  color: red;\n}\n"),
    ...parsePatch(PATCH),
  ];
  return proofPage(
    "A file says why it has no symbols",
    "The yellow line comes from a rule of this page for the attribute of the file. The function with a syntax error in it has no path, because its name and its end are a guess.",
    `<style>${DIFF_CSS}${CSS}</style>${await renderDiff(files)}`,
  );
}
