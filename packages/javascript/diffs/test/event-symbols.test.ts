// @vitest-environment jsdom
import { expect, it } from "vitest";
import { attach } from "../src/attach.js";
import { parsePatch, renderDiff, summarize } from "../src/index.js";
import type { FileDiffLoadedFiles, FileDiffMetadata } from "../src/index.js";
import { commitFile, patchOf } from "./fixture.js";

it("names what summarize counts for every changed line of a real commit", async () => {
  const commit = "testify-82767ae";
  const files = parsePatch(patchOf(commit));
  const loadDiffFiles = async ({ name }: FileDiffMetadata): Promise<FileDiffLoadedFiles> => ({
    oldFile: { name, contents: commitFile("before", name, commit) },
    newFile: { name, contents: commitFile("after", name, commit) },
  });
  const {
    files: [summary],
  } = await summarize(files, { loadDiffFiles });
  const counted = summary?.definitions.map(({ path, kind, additions, deletions }) => [
    `${kind} ${path.join(".")}`,
    additions + deletions,
  ]);
  expect(counted).toHaveLength(6);

  for (const diffStyle of ["unified", "split"] as const) {
    const page = document.createElement("div");
    page.innerHTML = await renderDiff(files, { diffStyle, loadDiffFiles });
    const clicked = new Map<string, number>();
    attach(page, {
      onLineClick: ({ symbol }) => {
        if (symbol == null) return;
        const name = `${symbol.kind} ${symbol.path.join(".")}`;
        clicked.set(name, (clicked.get(name) ?? 0) + 1);
      },
    });
    for (const row of page.querySelectorAll<HTMLElement>(".ldf-added, .ldf-removed")) row.click();
    expect(Object.fromEntries(clicked)).toEqual(Object.fromEntries(counted ?? []));
  }
});
