import type { Definition } from "../src/types.js";

interface OutlineCase {
  name: string;
  language: string;
  source: string;
  definitions: {
    name: string;
    kind: string;
    range: [number, number];
    lines: [number, number];
    parent: number | null;
    has_error: boolean;
  }[];
  /** For each line, the names of the definitions around it, outermost first. */
  paths: string[][];
}

/** `fixtures/outline.json`, which every runtime that offers `outline` reads. */
export interface OutlineFixture {
  no_query: string[];
  cases: OutlineCase[];
}

/** Every language the fixture names that has a parser. */
export function parsersFor({ cases, no_query }: OutlineFixture): string[] {
  const named = new Set([...cases.map(({ language }) => language), ...no_query]);
  named.delete("plaintext");
  return [...named];
}

/** `definitions` as the fixture spells them. */
export function asFixture(definitions: Definition[]): OutlineCase["definitions"] {
  return definitions.map(({ name, kind, range, lines, parent, hasError }) => ({
    name,
    kind,
    range: [range.start, range.end],
    lines,
    parent: parent ?? null,
    has_error: hasError,
  }));
}

/** The path around each line of `source`, built the way the docs tell a caller to. */
export function pathsOf(definitions: Definition[], source: string): string[][] {
  const lines = source.match(/[^\n]*\n|[^\n]+$/gu)?.length ?? 0;
  return Array.from({ length: lines }, (_, index) => {
    const line = index + 1;
    const path: string[] = [];
    let found = definitions.findLast(({ lines: [first, last] }) => first <= line && line <= last);
    while (found) {
      path.unshift(found.name);
      found = found.parent === undefined ? undefined : definitions[found.parent];
    }
    return path;
  });
}
