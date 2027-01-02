import { hasOutline, outline, OutlineError } from "@lumis-sh/lumis";
import type { Definition, DefinitionKind, OutlineErrorCode } from "@lumis-sh/lumis";
import type { AnnotationSide, CodePosition } from "./annotations.js";
import { definitionEntries, DefinitionIndex, pathOf } from "./definition-lines.js";
import type {
  CodeSymbol,
  DefinitionData,
  DefinitionEntry,
  DefinitionLines,
  LineSpan,
} from "./definition-lines.js";
import { languageOf } from "./highlight.js";
import { splitLines } from "./hunks.js";
import { lacksLines, versionOf } from "./load-files.js";
import type { FileContents, FileDiffMetadata, Hunk } from "./types.js";

/**
 * Why a file has no symbols:
 *
 * - `"patch"`: only its patch is known. Pass `loadDiffFiles`.
 * - `"no-query"`: the installed `@lumis-sh/queries` has no outline query for its
 *   language.
 * - `"no-parser"`: the parser package of its language is not installed or has a
 *   version that Lumis does not take, so nothing says whether there is a query.
 * - `"parse-failed"`, `"time-limit"` and `"match-limit"`: `outline()` of Lumis
 *   failed.
 */
export type NoSymbolsReason = OutlineErrorCode | "no-parser" | "patch";

/** Between the names of a path. */
export const INSIDE = " › ";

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
  /** The path, with the types that the other one can leave out. */
  path: readonly string[];
  /** Its first and its last line, counted from 1, with the comment directly above it. */
  lines: readonly [first: number, last: number];
  /** Without the comment. */
  whole: CodeRange;
  name: CodeRange;
  /** The comment directly above it. */
  comment: CodeRange | null;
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

/** Counts the comment directly above a definition as lines of it. */
function withComment(definition: Definition): Definition {
  const { docLines, lines } = definition;
  return docLines == null ? definition : { ...definition, lines: [docLines[0], lines[1]] };
}

/** Indexes of definitions by the JSON of a path. */
type PathMap = ReadonlyMap<string, readonly number[]>;

/** The definitions of one version of a file, by line and by path. */
export class Outline extends DefinitionIndex {
  readonly #definitions: readonly Definition[];
  readonly #lines: readonly string[];
  /** The UTF-8 bytes in front of each line. */
  #lineStarts: readonly number[] | null = null;
  /** The definitions of each path, by its JSON. */
  #byPath: PathMap | null = null;
  /** The same by the paths without the types that definitions are outside of. */
  #byNames: PathMap | null = null;

  constructor(found: readonly Definition[], source: readonly string[]) {
    const definitions = found.map((definition) => withComment(definition));
    super(definitions);
    this.#definitions = definitions;
    this.#lines = source;
  }

  /** The definitions that have one of some lines, for the HTML. */
  entries(ranges: readonly LineSpan[]): DefinitionEntry[] {
    return definitionEntries(this.#definitions, ranges);
  }

  /** The definitions with a path, and with a kind when there is one. */
  withPath(path: readonly string[], kind: DefinitionKind | null): FoundDefinition[] {
    this.#byPath ??= this.#groupBy((chain) => pathOf(chain));
    return this.#found(this.#byPath, path, kind);
  }

  /** The same for a path that leaves out the types that definitions are outside of. */
  withNames(names: readonly string[], kind: DefinitionKind | null): FoundDefinition[] {
    this.#byNames ??= this.#groupBy((chain) => chain.map(({ name }) => name));
    return this.#found(this.#byNames, names, kind);
  }

  #groupBy(keyOf: (chain: readonly DefinitionLines[]) => string[]): PathMap {
    return Map.groupBy(this.#definitions.keys(), (index) =>
      JSON.stringify(keyOf(this.chain(index))),
    );
  }

  #found(map: PathMap, path: readonly string[], kind: DefinitionKind | null): FoundDefinition[] {
    return (map.get(JSON.stringify(path)) ?? []).flatMap((index) => {
      const definition = this.#definitions[index];
      if (definition == null || (kind != null && definition.kind !== kind)) return [];
      const chain = this.chain(index);
      return {
        path: pathOf(chain),
        lines: definition.lines,
        whole: this.#codeRange(definition.range),
        name: this.#codeRange(definition.nameRange),
        comment: definition.docLines == null ? null : this.#textOf(definition.docLines),
        hasError: chain.some(({ hasError }) => hasError),
      };
    });
  }

  /** Lines without the space in front of the first one. */
  #textOf([first, last]: LineSpan): CodeRange {
    const column = this.#lines[first - 1]?.search(/\S/u) ?? 0;
    return { start: { line: first, column }, end: { line: last + 1, column: 0 } };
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
}

/** Why the language of a file has no outline to ask for, or null when it has one. */
async function missingFor(language: string): Promise<"no-parser" | "no-query" | null> {
  try {
    return (await hasOutline(language)) ? null : "no-query";
  } catch {
    return "no-parser";
  }
}

/**
 * Finds the definitions in a file, or says why there are none to find. Never
 * throws. The time limit is the one of `outline()`, 5 seconds.
 */
async function outlineFile(file: FileContents): Promise<Outline | NoSymbolsReason> {
  const language = languageOf(file);
  const missing = await missingFor(language);
  if (missing != null) return missing;
  try {
    const definitions = await outline(file.contents, language);
    return new Outline(definitions, splitLines(file.contents));
  } catch (error) {
    return error instanceof OutlineError ? error.code : "parse-failed";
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

/**
 * The versions of a file whose definitions need a parser. One without its parser
 * package is among them, so `loadParsers` names the package.
 */
export async function versionsToOutline(
  file: FileDiffMetadata,
  sides: readonly AnnotationSide[],
): Promise<FileContents[]> {
  if (lacksLines(file)) return [];
  const versions: FileContents[] = [];
  for (const side of sides) {
    const version = versionOf(file, side);
    if ((await missingFor(languageOf(version))) !== "no-query") versions.push(version);
  }
  return versions;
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
      const symbol = first?.outline.at(first.line)?.symbol;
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

/** Which lines of a file have rows that say they are of one version. */
export interface ShownLines {
  /** Whether the old version has its own side. */
  isSplit: boolean;
  /** Whether the unchanged lines between hunks have rows. */
  expandUnchanged: boolean;
}

/** The definitions of the lines that a reader can point at. */
export async function shownDefinitions(
  file: FileDiffMetadata,
  outlines: Outlines,
  shown: ShownLines,
): Promise<{ data: DefinitionData; reason: NoSymbolsReason | null }> {
  const data: DefinitionData = {};
  let reason: NoSymbolsReason | null = null;
  for (const side of ["deletions", "additions"] as const) {
    const spans = shownSpans(file, side, shown);
    if (spans.length === 0) continue;
    const version = await outlines(side);
    if (typeof version === "string") reason = version;
    else data[side] = version.entries(spans);
  }
  return { data, reason };
}

/**
 * The lines of a version that have rows of their own. In the unified view, an unchanged
 * line is a line of the new version.
 */
export function shownSpans(
  { hunks, isPartial }: FileDiffMetadata,
  side: AnnotationSide,
  { isSplit, expandUnchanged }: ShownLines,
): LineSpan[] {
  if (side === "deletions" && !isSplit) {
    return hunks.flatMap(({ hunkContent }) =>
      hunkContent.flatMap((content): LineSpan[] =>
        content.type === "change" && content.deletions > 0
          ? [[content.deletionLineIndex + 1, content.deletionLineIndex + content.deletions]]
          : [],
      ),
    );
  }
  if (expandUnchanged && !isPartial && hunks.length > 0) return [[1, Number.POSITIVE_INFINITY]];
  return hunks.flatMap((hunk): LineSpan[] => {
    const [start, count] =
      side === "deletions"
        ? [hunk.deletionStart, hunk.deletionCount]
        : [hunk.additionStart, hunk.additionCount];
    return count === 0 ? [] : [[start, start + count - 1]];
  });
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
