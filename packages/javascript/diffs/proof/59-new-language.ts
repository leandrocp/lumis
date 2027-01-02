import { diffFiles, renderDiff } from "../src/index.js";
import { JSON_OUTLINE, loadJsonOutline } from "../test/json-outline.js";
import { DIFF_CSS, proofPage } from "./page.js";

const BEFORE = `{
  "name": "store",
  "version": "1.4.0",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"],
  "scripts": {
    "build": "tsc",
    "lint": "oxlint .",
    "format": "oxfmt .",
    "test": "vitest"
  },
  "dependencies": {
    "diff": "^10.0.1"
  }
}
`;
const AFTER = BEFORE.replace("index.d.ts", "types.d.ts").replace('"vitest"', '"vitest run"');

export async function newLanguage(): Promise<string> {
  await loadJsonOutline();
  const name = "package.json";
  const html = await renderDiff(diffFiles({ name, contents: BEFORE }, { name, contents: AFTER }));
  return proofPage(
    "A language with a new outline query has names",
    `JSON was not in the list that this package had. Here Lumis has loaded it with the outline query ${JSON_OUTLINE}, and nothing in the package changed for it.`,
    `<style>${DIFF_CSS}</style>${html}`,
  );
}
