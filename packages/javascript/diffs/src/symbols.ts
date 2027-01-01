import { outline, OutlineError } from "@lumis-sh/lumis";
import type { Definition, DefinitionKind, OutlineErrorCode } from "@lumis-sh/lumis";
import type { AnnotationSide, CodePosition } from "./annotations.js";
import { languageOf } from "./highlight.js";
import { splitLines } from "./hunks.js";
import { lacksLines, versionOf } from "./load-files.js";
import type { FileContents, FileDiffMetadata, Hunk } from "./types.js";

/**
 * Why a file has no symbols:
 *
 * - `"patch"`: only its patch is known. Pass `loadDiffFiles`.
 * - `"no-query"`: Lumis has no outline query for its language.
 * - `"old-queries"`: Lumis has one, and the installed packages do not. Update
 *   `@lumis-sh/queries` and the parser package of the language.
 * - `"parse-failed"`, `"time-limit"` and `"match-limit"`: `outline()` of Lumis
 *   failed.
 */
export type NoSymbolsReason = OutlineErrorCode | "old-queries" | "patch";

/** Between the names of a path. */
export const INSIDE = " › ";

/** The languages that `@lumis-sh/queries` 0.26.7 and later have an outline query for. */
export const OUTLINED_LANGUAGES: ReadonlySet<string> = new Set([
  "elixir",
  "go",
  "java",
  "javascript",
  "python",
  "rust",
  "tsx",
  "typescript",
]);

/** A definition by the names around it. */
export interface CodeSymbol {
  /** Its name and the names around it, from the outside in. */
  path: string[];
  kind: DefinitionKind;
}

/** The names of a path as one text, such as `Store › load`. */
export function pathText(path: readonly string[]): string {
  return path.join(INSIDE);
}

/** Characters of a file. `end` is behind the last one. */
export interface CodeRange {
  start: CodePosition;
  end: CodePosition;
}

/** A definition that has the path someone looks for. */
export interface FoundDefinition {
  /** Its first and its last line, counted from 1. */
  lines: readonly [first: number, last: number];
  whole: CodeRange;
  name: CodeRange;
  /** Whether it or one around it has a syntax error, which makes each of their names a guess. */
  hasError: boolean;
}

function startsOf(lines: readonly string[]): number[] {
  const encoder = new TextEncoder();
  let start = 0;
  return lines.map((line) => {
    const current = start;
    start += encoder.encode(line).length;
    return current;
  });
}

/** The definitions of one version of a file, by line and by path. */
export class Outline {
  readonly #definitions: readonly Definition[];
  /** For each line, the index of the innermost definition around all of it, or -1. */
  readonly #owners: Int32Array;
  readonly #lines: readonly string[];
  /** The UTF-8 bytes in front of each line. */
  #lineStarts: readonly number[] | null = null;
  /** The definitions of each path, by its JSON. */
  #byPath: ReadonlyMap<string | null, readonly Definition[]> | null = null;

  constructor(definitions: readonly Definition[], source: readonly string[]) {
    this.#definitions = definitions;
    this.#lines = source;
    const lineCount = source.length;
    this.#owners = new Int32Array(lineCount + 1).fill(-1);
    // `const a = 1, b = 2` is a line of neither, so it belongs to what is around both.
    const isShared = new Uint8Array(lineCount + 1);
    for (const [index, { lines, parent = -1 }] of definitions.entries()) {
      for (let line = lines[0]; line <= Math.min(lines[1], lineCount); line++) {
        const owner = this.#owners[line] ?? -1;
        if (owner !== parent) isShared[line] = 1;
        this.#owners[line] = isShared[line] === 1 ? Math.min(owner, parent) : index;
      }
    }
  }

  /**
   * The innermost definition around a line, which is counted from 1. Null when
   * there is none, and when it or one around it has a syntax error, which makes
   * each of their names a guess.
   */
  definitionAt(line: number): CodeSymbol | null {
    const index = this.#owners[line] ?? -1;
    if (index === -1) return null;
    const chain = this.#chain(index);
    if (chain.some(({ hasError }) => hasError)) return null;
    return { path: chain.map(({ name }) => name), kind: chain.at(-1)?.kind ?? "unknown" };
  }

  /** Whether a definition is around a line, also one with a syntax error. */
  isInside(line: number): boolean {
    return (this.#owners[line] ?? -1) !== -1;
  }

  /** The definitions with a path, and with a kind when there is one. */
  withPath(path: readonly string[], kind: DefinitionKind | null): FoundDefinition[] {
    this.#byPath ??= Map.groupBy(this.#definitions, (_, index) =>
      JSON.stringify(this.#chain(index).map(({ name }) => name)),
    );
    const found = this.#byPath.get(JSON.stringify(path)) ?? [];
    return found
      .filter((definition) => kind == null || definition.kind === kind)
      .map((definition) => ({
        lines: definition.lines,
        whole: this.#codeRange(definition.range),
        name: this.#codeRange(definition.nameRange),
        hasError: this.#chain(this.#definitions.indexOf(definition)).some(
          ({ hasError }) => hasError,
        ),
      }));
  }

  /** UTF-8 offsets as lines and UTF-16 columns. */
  #codeRange({ start, end }: Definition["range"]): CodeRange {
    return { start: this.#position(start), end: this.#position(end) };
  }

  #position(byte: number): CodePosition {
    this.#lineStarts ??= startsOf(this.#lines);
    const next = this.#lineStarts.findIndex((start) => start > byte);
    const line = next === -1 ? this.#lines.length : next;
    const text = new TextEncoder().encode(this.#lines[line - 1] ?? "");
    const front = text.subarray(0, byte - (this.#lineStarts[line - 1] ?? 0));
    return { line, column: new TextDecoder("utf-8", { ignoreBOM: true }).decode(front).length };
  }

  /** A definition and the ones around it, from the outside in. */
  #chain(index: number): Definition[] {
    const definition = this.#definitions[index];
    if (definition == null) return [];
    const { parent } = definition;
    return [...(parent == null ? [] : this.#chain(parent)), definition];
  }
}

/**
 * Finds the definitions in a file, or says why there are none to find. Never
 * throws. The time limit is the one of `outline()`, 5 seconds.
 */
async function outlineFile(file: FileContents): Promise<Outline | NoSymbolsReason> {
  const language = languageOf(file);
  if (!OUTLINED_LANGUAGES.has(language)) return "no-query";
  try {
    const definitions = await outline(file.contents, language);
    return new Outline(definitions, splitLines(file.contents));
  } catch (error) {
    const reason = error instanceof OutlineError ? error.code : "parse-failed";
    return reason === "no-query" ? "old-queries" : reason;
  }
}

/** Gives the definitions in a version of a file, or why there are none. Parses each one once. */
export type Outlines = (side: AnnotationSide) => Promise<Outline | NoSymbolsReason>;

export function outlinesOf(file: FileDiffMetadata): Outlines {
  const found = new Map<AnnotationSide, Promise<Outline | NoSymbolsReason>>();
  return async (side) => {
    if (lacksLines(file)) return "patch";
    const version = found.get(side) ?? outlineFile(versionOf(file, side));
    found.set(side, version);
    return version;
  };
}

/** The versions of a file that have a changed line. */
export function changedSides({ hunks }: FileDiffMetadata): AnnotationSide[] {
  return [
    ...(hunks.some(({ deletionLines }) => deletionLines > 0) ? (["deletions"] as const) : []),
    ...(hunks.some(({ additionLines }) => additionLines > 0) ? (["additions"] as const) : []),
  ];
}

/** The versions of a file that `outlinesOf` parses, which need the parser of their language. */
export function versionsToOutline(
  file: FileDiffMetadata,
  sides: readonly AnnotationSide[],
): FileContents[] {
  if (lacksLines(file)) return [];
  return sides
    .map((side) => versionOf(file, side))
    .filter((version) => OUTLINED_LANGUAGES.has(languageOf(version)));
}

/** The definition that a hunk is in, with the changed line that says so. */
export interface HunkSymbol {
  symbol: CodeSymbol;
  side: AnnotationSide;
  /** Counted from 1. */
  line: number;
}

/** The definition that each hunk of a file is in, or null. */
export interface HunkSymbols {
  hunks: (HunkSymbol | null)[];
  reason: NoSymbolsReason | null;
}

/**
 * Names what each hunk changes: the definition around its first added line that
 * is in one, or else around its first removed line that is in one. The old
 * version is parsed only when a hunk needs it.
 */
export async function hunkSymbols(
  { hunks }: FileDiffMetadata,
  outlines: Outlines,
): Promise<HunkSymbols> {
  const added = await firstDefinitions(outlines, hunks, "additions");
  // Without the definitions of the new version, a hunk that adds lines stays unknown.
  const unnamed = hunks.filter(
    (hunk, index) =>
      added.found[index] == null && (added.reason == null || hunk.additionLines === 0),
  );
  const removed = await firstDefinitions(outlines, unnamed, "deletions");
  const fromOld = new Map(unnamed.map((hunk, index) => [hunk, removed.found[index]]));
  return {
    hunks: hunks.map((hunk, index) => {
      const first = added.found[index] ?? fromOld.get(hunk);
      const symbol = first?.outline.definitionAt(first.line);
      return first == null || symbol == null
        ? null
        : { symbol, side: first.side, line: first.line };
    }),
    reason: added.reason ?? removed.reason,
  };
}

/** A line in a definition. */
interface LineInside {
  outline: Outline;
  side: AnnotationSide;
  line: number;
}

/** The first changed line of each hunk that is in a definition of one version. */
async function firstDefinitions(
  outlines: Outlines,
  hunks: readonly Hunk[],
  side: AnnotationSide,
): Promise<{ found: (LineInside | null)[]; reason: NoSymbolsReason | null }> {
  const lines = hunks.map((hunk) => changedLines(hunk, side));
  if (lines.every((some) => some.length === 0)) return { found: [], reason: null };
  const version = await outlines(side);
  if (typeof version === "string") return { found: [], reason: version };
  const found = lines.map((some) => {
    const line = some.find((number) => version.isInside(number));
    return line == null ? null : { outline: version, side, line };
  });
  return { found, reason: null };
}

/** The lines that a hunk adds to the new version, or removes from the old one. */
function changedLines(hunk: Hunk, side: AnnotationSide): number[] {
  return hunk.hunkContent.flatMap((content) => {
    if (content.type === "context") return [];
    const [count, index] =
      side === "deletions"
        ? [content.deletions, content.deletionLineIndex]
        : [content.additions, content.additionLineIndex];
    return Array.from({ length: count }, (_, offset) => index + offset + 1);
  });
}
