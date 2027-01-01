import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // V8 compiles the parsers inside the first test of each file, which takes
    // seconds on the WebAssembly runtime and many more when other work has the CPUs.
    testTimeout: 60_000,
  },
});
