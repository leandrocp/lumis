/** Stands for `src/index.ts` in the tests that run in a browser, where no parser is. */
import { commands } from "vitest/browser";
import type { renderDiff as RenderDiff, renderFile as RenderFile } from "../src/index.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    renderDiff: typeof RenderDiff;
    renderFile: typeof RenderFile;
  }
}

export { diffFiles } from "../src/diff-files.js";
export { parsePatch } from "../src/parse-patch.js";
export const { renderDiff, renderFile } = commands;
