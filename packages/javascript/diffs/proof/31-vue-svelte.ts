import { join } from "node:path";
import type { Browser } from "@playwright/test";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import vue from "@vitejs/plugin-vue";
import { build } from "vite";
import { diffFiles, renderDiff } from "../src/index.js";
import { record } from "./recording.js";

const CSS = `
  textarea { display: block; width: 420px; height: 40px; margin: 6px 12px; font: 13px/1.5 system-ui, sans-serif; }
`;

/** Builds the client script of both examples, as an app would for production. */
async function clientBundle(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "warn",
    plugins: [vue(), svelte({ configFile: false })],
    resolve: {
      alias: { "@lumis-sh/diffs/attach": join(import.meta.dirname, "../src/attach.ts") },
    },
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      lib: {
        entry: join(import.meta.dirname, "framework-apps.ts"),
        formats: ["iife"],
        name: "examples",
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap((output) => ("output" in output ? output.output : []))
    .map((file) => (file.type === "chunk" ? file.code : ""))
    .join("");
}

export async function frameworkComments(browser: Browser, path: string): Promise<number> {
  const name = "limits.ts";
  const html = await renderDiff(
    diffFiles(
      { name, contents: "export const retries = 3;\nexport const timeout = 1000;\n" },
      { name, contents: "export const retries = 5;\nexport const timeout = 1000;\n" },
    ),
    { disableFileHeader: true },
  );
  const scene = {
    title: "Comment rows in Vue and Svelte",
    note: "examples/vue/DiffReview.vue and examples/svelte/DiffReview.svelte show the same HTML from the server. A click on a line opens a field that the framework draws.",
    body: `<h2>Vue</h2><div id="vue">${html}</div><h2>Svelte</h2><div id="svelte">${html}</div>`,
    css: CSS,
    script: await clientBundle(),
    hasOwnBundle: true,
    height: 640,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    for (const [id, text] of [
      ["vue", "Why five?"],
      ["svelte", "Was three too few?"],
    ] as const) {
      const example = page.locator(`#${id}`);
      await recorder.moveTo(example.locator(".ldf-added .ldf-code"), { x: 90 });
      await recorder.click();
      await recorder.moveTo(example.locator("textarea"));
      await recorder.click();
      await page.keyboard.type(text);
      await recorder.hold(500);
      await recorder.moveTo(example.locator(".ldf-row .ldf-code").last(), { x: 120 });
      await recorder.click();
    }
  });
}
