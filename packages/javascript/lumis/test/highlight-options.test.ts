/**
 * JavaScript's half of the cross-runtime highlight option check.
 *
 * `fixtures/highlight-options.json` lists the options every runtime must accept.
 * This compares them with the fields `HighlightOptions` declares.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
import manifest from "../../../../fixtures/highlight-options.json";

const toCamel = (name: string): string =>
  name.replaceAll(/_([a-z])/gu, (_, letter: string) => letter.toUpperCase());

it("accepts every highlight option in the manifest, and no other", () => {
  const source = ts.createSourceFile(
    "types.ts",
    readFileSync(new URL("../src/types.ts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = source.statements.find(
    (node): node is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(node) && node.name.text === "HighlightOptions",
  );
  const accepted = declaration?.members.map((member) => member.name?.getText(source) ?? "") ?? [];
  const waived = Object.keys(manifest.waived.javascript).map((name) => toCamel(name));
  const names = manifest.options.map((option) => toCamel(option.name));

  expect(names.length).toBeGreaterThan(4);
  expect([...accepted, ...waived].sort()).toEqual(names.sort());
});
