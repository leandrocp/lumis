import type { DiffLineAnnotation } from "@pierre/diffs";
import { describe, expect, expectTypeOf, it } from "vitest";
import { diffFiles, parsePatch, toPierreAnnotations } from "../src/index.js";
import type { CodeSymbol, FileDiffMetadata } from "../src/index.js";
import { commitFile, patchOf } from "./fixture.js";

const COMMIT = "testify-82767ae";

function suite(): FileDiffMetadata {
  const file = parsePatch(patchOf(COMMIT)).find(({ name }) => name === "suite/suite.go");
  if (file == null) throw new Error("The commit has no suite/suite.go");
  return file;
}

const loadDiffFiles = async ({
  name,
}: FileDiffMetadata): Promise<
  Record<"oldFile" | "newFile", { name: string; contents: string }>
> => ({
  oldFile: { name, contents: commitFile("before", name, COMMIT) },
  newFile: { name, contents: commitFile("after", name, COMMIT) },
});

function diff(name: string, before: string, after: string): FileDiffMetadata {
  return diffFiles({ name, contents: before }, { name, contents: after });
}

describe("toPierreAnnotations", () => {
  it("has the type that @pierre/diffs takes", () => {
    expectTypeOf(toPierreAnnotations).returns.resolves.toExtend<DiffLineAnnotation<CodeSymbol>[]>();
  });

  it("puts each hunk's definition on the changed line that names it", async () => {
    // The lines are from the source of each version.
    expect(await toPierreAnnotations(suite(), { loadDiffFiles })).toEqual([
      {
        side: "deletions",
        lineNumber: 18,
        metadata: { path: ["allTestsFilter"], kind: "function" },
      },
      { side: "additions", lineNumber: 118, metadata: { path: ["test"], kind: "type" } },
      { side: "additions", lineNumber: 138, metadata: { path: ["Run"], kind: "function" } },
      { side: "additions", lineNumber: 167, metadata: { path: ["Run"], kind: "function" } },
      { side: "additions", lineNumber: 236, metadata: { path: ["runTests"], kind: "function" } },
    ]);
  });

  it("has nothing for a hunk or a file without a definition, or with disableSymbols", async () => {
    const code = `import "a";\n${"\n".repeat(9)}function f() {}\n`;
    const two = diff("a.ts", code, code.replace("a", "b").replace("f()", "g()"));
    expect(two.hunks).toHaveLength(2);

    expect(await toPierreAnnotations(two)).toMatchObject([{ lineNumber: 11 }]);
    expect(await toPierreAnnotations(two, { disableSymbols: true })).toEqual([]);
    expect(await toPierreAnnotations(diff("a.css", "a {}\n", "b {}\n"))).toEqual([]);
    expect(await toPierreAnnotations(suite())).toEqual([]);
  });

  it("names the parser package that is not installed", async () => {
    for (const [name, language] of [
      ["a.java", "java"],
      ["a.rb", "ruby"],
    ] as const) {
      await expect(toPierreAnnotations(diff(name, "a\n", "b\n"))).rejects.toThrow(
        `@lumis-sh/wasm-${language} for ${name}`,
      );
    }
    const renamed = diffFiles(
      { name: "a.java", contents: "a\n" },
      { name: "b.ts", contents: "function f() {}\n" },
    );
    await expect(toPierreAnnotations(renamed)).rejects.toThrow("@lumis-sh/wasm-java for a.java");
  });
});
