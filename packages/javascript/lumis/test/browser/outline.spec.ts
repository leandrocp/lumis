import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { asFixture, parsersFor, pathsOf, type OutlineFixture } from "../outline-fixture.js";
import type { OutlineOutcome } from "./outline.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../../../../fixtures/outline.json", import.meta.url), "utf8"),
) as OutlineFixture;

test("outline matches the fixture every runtime reads", async ({ page }) => {
  await page.goto("/outline.html");
  await page.waitForFunction(() => window.lumisOutline !== undefined);
  const outcome: OutlineOutcome | undefined = await page.evaluate(() => window.lumisOutline);

  expect(outcome?.error).toBeUndefined();
  const cases = [...fixture.cases, fixture.unknown_kind];
  expect(outcome?.cases).toHaveLength(cases.length);
  for (const [index, expected] of cases.entries()) {
    const definitions = outcome?.cases?.[index] ?? [];
    expect(asFixture(definitions), expected.name).toEqual(expected.definitions);
    expect(pathsOf(definitions, expected.source), expected.name).toEqual(expected.paths);
  }
  expect(outcome?.noQuery).toEqual(fixture.no_query.map(() => "no-query"));
  expect(outcome?.outlined).toEqual(
    parsersFor(fixture).filter((id) => !fixture.no_query.includes(id)),
  );
});
