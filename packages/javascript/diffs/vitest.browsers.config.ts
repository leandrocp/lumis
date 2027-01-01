import { join } from "node:path";
import { devices } from "@playwright/test";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import vue from "@vitejs/plugin-vue";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { renderDiff, renderFile } from "./src/index.js";
import { swipeLeft, tap } from "./test/touch-commands.js";

/** A browser that acts like one on a phone, with touch input. */
function phone(browser: "chromium" | "webkit", device: string, include: string[]) {
  const { viewport, ...contextOptions } = devices[device] ?? {};
  if (viewport == null) throw new Error(`Playwright has no device ${device}`);
  const provider = playwright({ contextOptions: { ...contextOptions, viewport } });
  return { browser, name: device, viewport, include, provider };
}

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
    include: [
      "test/attach.test.ts",
      "test/react.test.tsx",
      "test/frameworks.browser.ts",
      "test/sideways.browser.ts",
      "test/messages.browser.ts",
      "test/closed-rows.browser.ts",
      "test/right-to-left.browser.ts",
      "test/controls.browser.ts",
      "test/token-order.browser.ts",
      "test/definition-selection.browser.ts",
    ],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      commands: {
        renderDiff: (_context, ...input: Parameters<typeof renderDiff>) => renderDiff(...input),
        renderFile: (_context, ...input: Parameters<typeof renderFile>) => renderFile(...input),
        tap,
        swipeLeft,
      },
      instances: [
        { browser: "chromium" },
        { browser: "firefox" },
        { browser: "webkit" },
        phone("chromium", "Pixel 7", ["test/touch.browser.ts", "test/swipe.browser.ts"]),
        phone("webkit", "iPhone 15", ["test/touch.browser.ts"]),
      ],
    },
  },
});
