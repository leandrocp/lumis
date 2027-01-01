// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { expect, it } from "vitest";
import { scopeOf, tokenClass } from "../src/token-class.js";

it("reads every scope of Lumis back from its class", () => {
  const path = join(import.meta.dirname, "../../../../highlights.toml");
  const { scopes } = parse(readFileSync(path, "utf8"));
  if (!Array.isArray(scopes)) throw new TypeError(`${path} has no scopes`);
  const names = scopes.filter((scope) => typeof scope === "string");
  const element = document.createElement("span");

  expect(names.length).toBeGreaterThan(200);
  for (const scope of names) {
    element.className = tokenClass(scope);
    expect(scopeOf(element)).toBe(scope);
  }
});
