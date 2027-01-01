import { join } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import vue from "@vitejs/plugin-vue";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { renderDiff, renderFile } from "./src/index.js";

/** Runs the tests of the client scripts in real browsers, with HTML that Node renders. */
export default defineConfig({
  plugins: [
    {
      name: "render-in-node",
      enforce: "pre",
      resolveId: (id, importer) =>
        id === "../src/index.js" && importer?.includes("/test/") === true
          ? join(import.meta.dirname, "test/render-in-node.ts")
          : null,
    },
    vue(),
    svelte({ configFile: false }),
  ],
  resolve: {
    alias: { "@lumis-sh/diffs/attach": join(import.meta.dirname, "src/attach.ts") },
  },
  // Vite would find these during the first run and load the page again.
  optimizeDeps: {
    include: [
      "diff",
      "react",
      "react/jsx-dev-runtime",
      "react-dom/client",
      "react-dom/server",
      "vue",
    ],
  },
  test: {
    setupFiles: ["test/browser-setup.ts"],
    include: ["test/attach.test.ts", "test/react.test.tsx", "test/frameworks.browser.ts"],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      commands: {
        renderDiff: (_context, ...input: Parameters<typeof renderDiff>) => renderDiff(...input),
        renderFile: (_context, ...input: Parameters<typeof renderFile>) => renderFile(...input),
      },
      instances: [{ browser: "chromium" }, { browser: "firefox" }, { browser: "webkit" }],
    },
  },
});
