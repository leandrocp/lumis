import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import { commitPatch, gitCases } from "./fixture.js";
import { addDifferences, pierre } from "./pierre-data.js";

/**
 * Every field whose value differs from the one `@pierre/diffs` 1.7.3 gives, such
 * as `hunks.hunkSpecs`. A field leaves this list when it no longer differs.
 */
const DIFFERENT_FIELDS: readonly string[] = [];

describe("data from @pierre/diffs", () => {
  it("has the same value in every field that is not listed", () => {
    expect(pierre.files.length).toBeGreaterThan(5);
    expect(pierre.patches.gitCases.length).toBeGreaterThan(10);
    expect(pierre.patches.commit).toHaveLength(17);

    const found = new Set<string>();
    const ours = pierre.files.map(({ oldFile, newFile }) => diffFiles(oldFile, newFile));
    addDifferences(
      ours,
      pierre.files.map(({ result }) => result),
      "",
      found,
    );
    addDifferences(parsePatch(gitCases), pierre.patches.gitCases, "", found);
    addDifferences(parsePatch(commitPatch), pierre.patches.commit, "", found);

    expect([...found].toSorted()).toEqual(DIFFERENT_FIELDS);
  });

  it("renders to the same HTML", async () => {
    for (const { oldFile, newFile, result } of pierre.files) {
      expect(await renderDiff(result), newFile.name).toBe(
        await renderDiff(diffFiles(oldFile, newFile)),
      );
    }
  });
});
