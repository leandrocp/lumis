import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch } from "../src/index.js";
import type { Hunk } from "../src/index.js";
import { commitFile, commitPatch } from "./fixture.js";

const numbered = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `line ${index + 1}\n`);

const hunkPlace = (hunk: Hunk): number[] => [
  hunk.deletionStart,
  hunk.deletionCount,
  hunk.additionStart,
  hunk.additionCount,
  hunk.collapsedBefore,
];

const text = (contents: string) => ({ name: "a.txt", contents });

describe("diffFiles", () => {
  it("finds the changes git found in a real commit", () => {
    const fromGit = parsePatch(commitPatch);
    expect(fromGit).toHaveLength(17);

    for (const git of fromGit) {
      const file = diffFiles(
        { name: git.name, contents: commitFile("before", git.name) },
        { name: git.name, contents: commitFile("after", git.name) },
      );

      expect(file.type).toBe(git.type);
      expect(file.hunks.map((hunk) => hunkPlace(hunk))).toEqual(
        git.hunks.map((hunk) => hunkPlace(hunk)),
      );
    }
  });

  it("indexes hunks into both files in full", () => {
    const before = numbered(30);
    const after = [...before.slice(0, 9), "new a\n", "new b\n", ...before.slice(10)];
    const file = diffFiles(
      { name: "a.txt", contents: before.join("") },
      { name: "a.txt", contents: after.join("") },
    );

    expect(file).toMatchObject({
      isPartial: false,
      deletionLines: before,
      additionLines: after,
      splitLineCount: 31,
      unifiedLineCount: 32,
    });
    expect(file.hunks).toMatchObject([
      {
        collapsedBefore: 6,
        deletionLineIndex: 6,
        additionLineIndex: 6,
        hunkSpecs: "@@ -7,7 +7,8 @@\n",
        hunkContent: [
          { type: "context", lines: 3, deletionLineIndex: 6, additionLineIndex: 6 },
          {
            type: "change",
            deletions: 1,
            deletionLineIndex: 9,
            additions: 2,
            additionLineIndex: 9,
          },
          { type: "context", lines: 3, deletionLineIndex: 10, additionLineIndex: 11 },
        ],
      },
    ]);
  });

  it("reads an empty side as a new or deleted file", () => {
    const empty = { name: "a.txt", contents: "" };
    const full = { name: "a.txt", contents: "one\ntwo\n" };

    expect(diffFiles(empty, full)).toMatchObject({
      type: "new",
      deletionLines: [],
      hunks: [{ hunkSpecs: "@@ -0,0 +1,2 @@\n", deletionStart: 0, deletionLineIndex: -1 }],
    });
    expect(diffFiles(full, empty)).toMatchObject({
      type: "deleted",
      additionLines: [],
      hunks: [{ hunkSpecs: "@@ -1,2 +0,0 @@\n", additionStart: 0, additionLineIndex: -1 }],
    });
  });

  it("tells a rename from a rename with changes", () => {
    const old = { name: "old.ts", contents: "a\n" };

    expect(diffFiles(old, { name: "new.ts", contents: "a\n" })).toMatchObject({
      name: "new.ts",
      prevName: "old.ts",
      type: "rename-pure",
      hunks: [],
    });
    expect(diffFiles(old, { name: "new.ts", contents: "b\n" })).toMatchObject({
      prevName: "old.ts",
      type: "rename-changed",
    });
  });

  it("has no hunks for equal files", () => {
    const file = { name: "a.txt", contents: "same\n" };

    expect(diffFiles(file, file)).toMatchObject({ type: "change", hunks: [], unifiedLineCount: 0 });
  });

  it("sees a final newline and a line ending change", () => {
    expect(diffFiles(text("a\nb"), text("a\nb\n"))).toMatchObject({
      deletionLines: ["a\n", "b"],
      additionLines: ["a\n", "b\n"],
      hunks: [{ noEOFCRDeletions: true, noEOFCRAdditions: false, deletionLines: 1 }],
    });
    expect(diffFiles(text("a\r\nb\r\n"), text("a\r\nb\n")).hunks).toMatchObject([
      { deletionLines: 1, additionLines: 1 },
    ]);
  });

  it("carries a language override", () => {
    const old = { name: "a", contents: "1\n" };

    expect(diffFiles(old, { name: "a", contents: "2\n", lang: "json" }).lang).toBe("json");
    expect(diffFiles(old, { name: "a", contents: "2\n" })).not.toHaveProperty("lang");
  });
});
