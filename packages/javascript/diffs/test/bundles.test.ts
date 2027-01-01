import { join } from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";

/** What the browser has to load beside this package. A highlighter would be in the list. */
it.each([
  ["attach.ts", []],
  ["react.tsx", ["react", "react-dom", "react/jsx-runtime"]],
])("%s imports only %j", async (entry, packages) => {
  const { metafile } = await build({
    entryPoints: [join(import.meta.dirname, "../src", entry)],
    bundle: true,
    format: "esm",
    packages: "external",
    metafile: true,
    write: false,
  });
  const imports = Object.values(metafile.outputs).flatMap((output) => output.imports);
  expect(imports.map(({ path }) => path).toSorted()).toEqual(packages);
});
