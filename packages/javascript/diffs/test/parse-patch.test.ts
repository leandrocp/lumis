import { describe, expect, it } from "vitest";
import { parsePatch } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { commitFile, commitPatch, gitCases } from "./fixture.js";

function caseFile(name: string): FileDiffMetadata {
  const file = parsePatch(gitCases).find((candidate) => candidate.name === name);
  if (file == null) throw new Error(`git-cases.diff has no ${name}`);
  return file;
}

function oneLinePatch(oldName: string, newName: string): string {
  return `--- ${oldName}\n+++ ${newName}\n@@ -1 +1 @@\n-a\n+b\n`;
}

/** The new file, built from the old one and the changes a patch lists. */
function applyHunks(file: FileDiffMetadata, before: string): string {
  const lines = before.split(/(?<=\n)/u);
  const output: string[] = [];
  let copied = 0;
  for (const hunk of file.hunks) {
    const start = hunk.deletionCount === 0 ? hunk.deletionStart : hunk.deletionStart - 1;
    output.push(
      ...lines.slice(copied, start),
      ...file.additionLines.slice(
        hunk.additionLineIndex,
        hunk.additionLineIndex + hunk.additionCount,
      ),
    );
    copied = start + hunk.deletionCount;
  }
  return [...output, ...lines.slice(copied)].join("");
}

describe("parsePatch on git diff", () => {
  it("reads the name, type and mode of each kind of change", () => {
    const files = parsePatch(gitCases).map(({ name, prevName, type, mode, prevMode }) =>
      [name, type, prevName ?? "-", prevMode ?? "-", mode ?? "-"].join(" | "),
    );

    expect(files).toEqual([
      "added.txt | new | - | - | 100644",
      "bin/run.sh | change | - | 100644 | 100755",
      "crlf.js | change | - | - | 100644",
      "deleted.sql | deleted | - | - | 100644",
      "docs/moved-here.txt | rename-pure | docs/moved.txt | - | -",
      "empty.txt | new | - | - | 100644",
      "logo.bin | change | - | - | 100644",
      "no-newline.txt | change | - | - | 100644",
      "src/has space.txt | change | - | - | 100644",
      "src/hunks.rs | change | - | - | 100644",
      "src/olá.txt | change | - | - | 100644",
      "src/renamed-new.txt | rename-changed | src/renamed-old.txt | - | 100644",
    ]);
  });

  it("places hunks and their lines", () => {
    const file = caseFile("src/hunks.rs");

    expect(file).toMatchObject({ prevObjectId: "569e371fd", newObjectId: "d3fb8ffbe" });
    expect(file.hunks).toEqual([
      {
        collapsedBefore: 6,
        deletionStart: 7,
        deletionCount: 7,
        deletionLines: 1,
        deletionLineIndex: 0,
        additionStart: 7,
        additionCount: 7,
        additionLines: 1,
        additionLineIndex: 0,
        hunkContent: [
          { type: "context", lines: 3, deletionLineIndex: 0, additionLineIndex: 0 },
          {
            type: "change",
            deletions: 1,
            deletionLineIndex: 3,
            additions: 1,
            additionLineIndex: 3,
          },
          { type: "context", lines: 3, deletionLineIndex: 4, additionLineIndex: 4 },
        ],
        hunkSpecs: "@@ -7,7 +7,7 @@ fn two() {\n",
        hunkContext: "fn two() {",
        splitLineStart: 6,
        splitLineCount: 7,
        unifiedLineStart: 6,
        unifiedLineCount: 8,
        noEOFCRDeletions: false,
        noEOFCRAdditions: false,
      },
      {
        collapsedBefore: 1,
        deletionStart: 15,
        deletionCount: 5,
        deletionLines: 1,
        deletionLineIndex: 7,
        additionStart: 15,
        additionCount: 6,
        additionLines: 2,
        additionLineIndex: 7,
        hunkContent: [
          { type: "context", lines: 3, deletionLineIndex: 7, additionLineIndex: 7 },
          {
            type: "change",
            deletions: 1,
            deletionLineIndex: 10,
            additions: 2,
            additionLineIndex: 10,
          },
          { type: "context", lines: 1, deletionLineIndex: 11, additionLineIndex: 12 },
        ],
        hunkSpecs: "@@ -15,5 +15,6 @@ fn three() {\n",
        hunkContext: "fn three() {",
        splitLineStart: 14,
        splitLineCount: 6,
        unifiedLineStart: 15,
        unifiedLineCount: 7,
        noEOFCRDeletions: false,
        noEOFCRAdditions: false,
      },
    ]);
    expect(file.deletionLines).toHaveLength(12);
    expect(file.additionLines.slice(10, 12)).toEqual(["    a - b\n", "        - c\n"]);
  });

  it("keeps lines that look like file headers", () => {
    expect(caseFile("added.txt").additionLines).toEqual(["first\n", "++ second\n"]);
    expect(caseFile("deleted.sql").deletionLines).toEqual(["gone 1\n", "-- gone 2\n"]);
  });

  it("keeps line endings, and drops the one the patch says is missing", () => {
    expect(caseFile("crlf.js").additionLines).toEqual(["const a = 1;\r\n", "const b = 3;\r\n"]);

    const file = caseFile("no-newline.txt");
    expect([file.deletionLines, file.additionLines]).toEqual([
      ["a\n", "b"],
      ["a\n", "b\n"],
    ]);
    expect(file.hunks[0]).toMatchObject({ noEOFCRDeletions: true, noEOFCRAdditions: false });
    expect([file.deletionCharacterCount, file.additionCharacterCount]).toEqual([3, 4]);
  });

  it("reads every file of a real commit", () => {
    const files = parsePatch(commitPatch);

    expect(files).toHaveLength(17);
    for (const file of files) {
      expect(applyHunks(file, commitFile("before", file.name)), file.name).toBe(
        commitFile("after", file.name),
      );
    }
  });

  it("skips the message and signature around a mailed patch", () => {
    const mail = `From 1234 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] index the docs\n\n---\n a | 2 +-\n\n${commitPatch}-- \n2.47.0\n\n`;

    expect(parsePatch(mail + mail)).toEqual([
      ...parsePatch(commitPatch),
      ...parsePatch(commitPatch),
    ]);
  });
});

describe("parsePatch on diff -u", () => {
  it("reads paths without their timestamps", () => {
    const patch = [
      "--- old/x.ts\t2027-01-01 01:14:36.129955162 +0000",
      "+++ new/x.ts\t2027-01-01 01:14:36.129955162 +0000",
      "@@ -1 +1 @@",
      "-a",
      "+b",
      "--- /dev/null\t2026-10-08 18:42:13.824390570 +0000",
      "+++ b/n.ts\t2027-01-01 01:14:36.129955162 +0000",
      "@@ -0,0 +1 @@",
      "+n",
      "",
    ].join("\n");

    expect(parsePatch(patch)).toMatchObject([
      { name: "new/x.ts", prevName: "old/x.ts", type: "rename-changed" },
      { name: "n.ts", type: "new" },
    ]);
  });

  it("treats a/ and b/ as prefixes only in a pair", () => {
    expect(parsePatch(oneLinePatch("a/x.ts", "b/x.ts"))).toMatchObject([
      { name: "x.ts", type: "change" },
    ]);
    expect(parsePatch(oneLinePatch("a/x.ts", "a/x.ts"))).toMatchObject([
      { name: "a/x.ts", type: "change" },
    ]);
  });
});

describe("parsePatch on invalid input", () => {
  it("returns no files for text without a diff", () => {
    expect(parsePatch("")).toEqual([]);
    expect(parsePatch("nothing to see\n")).toEqual([]);
  });

  it("rejects a hunk that does not match its header", () => {
    expect(() => parsePatch("--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-a\n+b\n")).toThrow(
      "line count did not match",
    );
  });

  it("rejects a file without hunks, as in a merge commit's combined diff", () => {
    const combined = "diff --cc x\n--- a/x\n+++ b/x\n@@@ -1,1 -1,1 +1,1 @@@\n- a\n -b\n++c\n";

    expect(() => parsePatch(combined)).toThrow("file header for x but no hunks");
  });

  it("rejects a hunk without a file header", () => {
    expect(() => parsePatch("@@ -1 +1 @@\n-a\n+b\n")).toThrow("does not name its files");
  });
});
