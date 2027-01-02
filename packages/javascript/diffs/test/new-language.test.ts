// @vitest-environment jsdom
/** A language that gets an outline query later has symbols without a change here. */
import { hasOutline } from "@lumis-sh/lumis";
import { expect, it } from "vitest";
import { diffFiles, renderDiff, summarize, toPierreAnnotations } from "../src/index.js";
import { loadJsonOutline } from "./json-outline.js";

const BEFORE = `{
  "name": "store",
  "scripts": {
    "build": "tsc",
    "test": "vitest"
  }
}
`;

it("names the hunks of a language that gets an outline query", async () => {
  const name = "package.json";
  const file = diffFiles(
    { name, contents: BEFORE },
    { name, contents: BEFORE.replace("vitest", "vitest run") },
  );
  expect(await hasOutline("json")).toBe(false);
  expect((await summarize(file)).files).toMatchObject([{ definitions: [], noSymbols: "no-query" }]);

  await loadJsonOutline();

  const page = document.createElement("div");
  page.innerHTML = await renderDiff(file, {
    annotations: [{ path: ["scripts", "test"], class: "marked" }],
  });
  expect(page.querySelector(".ldf-hunk")?.getAttribute("data-lumis-diffs-symbol")).toBe(
    "scripts › test",
  );
  expect(page.querySelector("[data-lumis-diffs-no-symbols]")).toBeNull();
  expect(page.querySelectorAll(".marked").length).toBeGreaterThan(0);

  const symbol = { path: ["scripts", "test"], kind: "variable" };
  expect((await summarize(file)).files).toMatchObject([
    { definitions: [{ ...symbol, additions: 1, deletions: 1 }], noSymbols: null },
  ]);
  expect(await toPierreAnnotations(file)).toEqual([
    { side: "additions", lineNumber: 5, metadata: symbol },
  ]);
});
