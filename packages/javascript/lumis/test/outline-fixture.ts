import type { Definition } from "../src/types.js";

interface OutlineCase {
  name: string;
  language: string;
  source: string;
  definitions: {
    name: string;
    name_range: [number, number];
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
  /** Every kind a query can name. */
  kinds: string[];
  /** A query that names a kind no runtime knows. */
  unknown_kind: OutlineCase & { query: string };
  cases: OutlineCase[];
}

/** A json query and source that define one thing of each of `kinds`, named after its kind. */
export function oneOfEach(kinds: string[]): { query: string; source: string } {
  return {
    query: kinds
      .map(
        (kind) =>
          `((pair key: (string (string_content) @name)) @definition.${kind} (#eq? @name "${kind}"))`,
      )
      .join("\n"),
    source: JSON.stringify(Object.fromEntries(kinds.map((kind) => [kind, 1]))),
  };
}

/** Every language the fixture names that has a parser. */
export function parsersFor({ cases, no_query }: OutlineFixture): string[] {
  const named = new Set([...cases.map(({ language }) => language), ...no_query]);
  named.delete("plaintext");
  return [...named];
}

/** `definitions` as the fixture spells them. */
export function asFixture(definitions: Definition[]): OutlineCase["definitions"] {
  return definitions.map(({ name, nameRange, kind, range, lines, parent, hasError }) => ({
    name,
    name_range: [nameRange.start, nameRange.end],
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
