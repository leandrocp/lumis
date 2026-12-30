import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const packagesDir = resolve(import.meta.dirname, "../../../target/benchmarks/language-packages");

// A parser package's grammar, which the benchmarks pair with Lumis's own
// definition through `withWasm`. The bytes come from the copy
// `prepare:languages` checked against that definition's queries.
export async function parserBytes(id) {
  return new Uint8Array(
    await readFile(resolve(packagesDir, `wasm-${id}`, `tree-sitter-${id}.wasm`)),
  );
}
