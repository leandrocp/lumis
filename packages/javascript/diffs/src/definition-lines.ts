import type { DefinitionKind } from "@lumis-sh/lumis";
import type { AnnotationSide } from "./annotations.js";

/** A definition by the names around it. */
export interface CodeSymbol {
  /**
   * Its name and the names around it, from the outside in. A method that is declared
   * outside its type has the name of the type in front of its own.
   */
  path: string[];
  kind: DefinitionKind;
}

/** Lines from one to another, counted from 1. */
export type LineSpan = readonly [first: number, last: number];

/** What tells which definition a line is in. */
export interface DefinitionLines {
  name: string;
  kind: DefinitionKind;
  /** With the comment directly above it. */
  lines: LineSpan;
  /** Index of the definition around it. None, or -1, when there is none. */
  parent?: number;
  /** The type that it belongs to, when it is declared outside of it. */
  container?: string | null;
  /** Whether it has a syntax error, which makes its name a guess. */
  hasError: boolean;
}

/** The path of a definition, from it and the ones around it. */
export function pathOf(chain: readonly DefinitionLines[]): string[] {
  return chain.flatMap(({ container, name }) => (container == null ? [name] : [container, name]));
}

/**
 * Finds the definition of a line. The server and `attach` both use it, so an
 * event names what the header of a hunk names.
 */
export class DefinitionIndex {
  readonly #definitions: readonly DefinitionLines[];
  /** For each line, the index of the innermost definition around all of it, or -1. */
  readonly #owners: Int32Array;

  constructor(definitions: readonly DefinitionLines[]) {
    this.#definitions = definitions;
    const lineCount = definitions.reduce((last, { lines }) => Math.max(last, lines[1]), 0);
    this.#owners = new Int32Array(lineCount + 1).fill(-1);
    // `const a = 1, b = 2` is a line of neither, so it belongs to what is around both.
    const isShared = new Uint8Array(lineCount + 1);
    for (const [index, { lines, parent = -1 }] of definitions.entries()) {
      for (let line = lines[0]; line <= lines[1]; line++) {
        const owner = this.#owners[line] ?? -1;
        if (owner !== parent) isShared[line] = 1;
        this.#owners[line] = isShared[line] === 1 ? Math.min(owner, parent) : index;
      }
    }
  }

  /** Whether a definition is around a line, also one with a syntax error. */
  isInside(line: number): boolean {
    return (this.#owners[line] ?? -1) !== -1;
  }

  /**
   * The innermost definition around a line, with its lines. Null when there is
   * none, and when it or one around it has a syntax error, which makes each of
   * their names a guess.
   */
  at(line: number): { symbol: CodeSymbol; lines: LineSpan } | null {
    const chain = this.chain(this.#owners[line] ?? -1);
    const definition = chain.at(-1);
    if (definition == null || chain.some(({ hasError }) => hasError)) return null;
    const { kind, lines } = definition;
    return { symbol: { path: pathOf(chain), kind }, lines };
  }

  /** A definition and the ones around it, from the outside in. */
  chain(index: number): DefinitionLines[] {
    const definition = this.#definitions[index];
    if (definition == null) return [];
    const { parent } = definition;
    return [...(parent == null ? [] : this.chain(parent)), definition];
  }
}

/** The attributes of a file with the definitions of its lines in each version. */
export const DEFINITION_ATTRIBUTES: Readonly<Record<AnnotationSide, string>> = {
  deletions: "data-lumis-diffs-old-definitions",
  additions: "data-lumis-diffs-new-definitions",
};

/** A definition in such an attribute. One with a syntax error has no kind and no name. */
export type DefinitionEntry = readonly [
  first: number,
  last: number,
  parent: number,
  kind?: DefinitionKind,
  name?: string,
  container?: string,
];

export type DefinitionData = Partial<Record<AnnotationSide, DefinitionEntry[]>>;

/** The definitions that have one of some lines, for the attribute. */
export function definitionEntries(
  definitions: readonly DefinitionLines[],
  spans: readonly LineSpan[],
): DefinitionEntry[] {
  const indexes = new Map<number, number>();
  const entries: DefinitionEntry[] = [];
  for (const [index, { name, kind, lines, parent, container, hasError }] of definitions.entries()) {
    if (!spans.some(([first, last]) => first <= lines[1] && last >= lines[0])) continue;
    indexes.set(index, entries.length);
    // Each definition is behind the one around it, which has all of its lines.
    const around = parent == null ? -1 : (indexes.get(parent) ?? -1);
    const names = container == null ? ([name] as const) : ([name, container] as const);
    entries.push(hasError ? [...lines, around] : [...lines, around, kind, ...names]);
  }
  return entries;
}

/** Reads what {@link definitionEntries} wrote, as JSON. */
export function readDefinitions(json: string): DefinitionIndex {
  const entries: unknown = JSON.parse(json);
  if (!Array.isArray(entries) || !entries.every((entry) => isEntry(entry))) {
    throw new TypeError("The definitions of a file are not from renderDiff");
  }
  return new DefinitionIndex(
    entries.map(([first, last, parent, kind = "unknown", name = null, container = null]) => ({
      name: name ?? "",
      kind,
      lines: [first, last],
      parent,
      container,
      hasError: name == null,
    })),
  );
}

function isEntry(value: unknown): value is DefinitionEntry {
  if (!Array.isArray(value) || ![3, 5, 6].includes(value.length)) return false;
  return value.every((item, index) =>
    index < 3 ? Number.isInteger(item) : typeof item === "string",
  );
}
