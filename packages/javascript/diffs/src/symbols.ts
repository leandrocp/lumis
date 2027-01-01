import { outline, OutlineError } from "@lumis-sh/lumis";
import type { Definition, DefinitionKind, OutlineErrorCode } from "@lumis-sh/lumis";
import type { AnnotationSide } from "./annotations.js";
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

/** The definitions of one version of a file, by line. */
export class Outline {
  readonly #definitions: readonly Definition[];
  /** For each line, the index of the innermost definition around all of it, or -1. */
  readonly #owners: Int32Array;

  constructor(definitions: readonly Definition[], lineCount: number) {
    this.#definitions = definitions;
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
    return new Outline(definitions, splitLines(file.contents).length);
  } catch (error) {
    const reason = error instanceof OutlineError ? error.code : "parse-failed";
    return reason === "no-query" ? "old-queries" : reason;
  }
}

/** The definitions in the versions of a file that were asked for. */
export interface FileOutlines {
  outlines: ReadonlyMap<AnnotationSide, Outline>;
  /** Why one of them has no symbols, or null when all have. */
  reason: NoSymbolsReason | null;
}

export async function outlineVersions(
  file: FileDiffMetadata,
  sides: Iterable<AnnotationSide>,
): Promise<FileOutlines> {
  const outlines = new Map<AnnotationSide, Outline>();
  let reason: NoSymbolsReason | null = null;
  for (const side of sides) {
    const found = lacksLines(file) ? "patch" : await outlineFile(versionOf(file, side));
    if (typeof found === "string") reason = found;
    else outlines.set(side, found);
  }
  return { outlines, reason };
}

/** The definition that each hunk of a file is in. */
export interface HunkSymbols {
  /** The names around the first change of each hunk in a definition, from the outside in, or null. */
  paths: (readonly string[] | null)[];
  reason: NoSymbolsReason | null;
}

/**
 * Names what each hunk changes: the definition around its first added line that
 * is in one, or else around its first removed line that is in one. The old
 * version is parsed only when a hunk needs it.
 */
export async function hunkSymbols(file: FileDiffMetadata): Promise<HunkSymbols> {
  const added = await firstDefinitions(file, file.hunks, "additions");
  // Without the definitions of the new version, a hunk that adds lines stays unknown.
  const unnamed = file.hunks.filter(
    (hunk, index) =>
      added.found[index] == null && (added.reason == null || hunk.additionLines === 0),
  );
  const removed = await firstDefinitions(file, unnamed, "deletions");
  const fromOld = new Map(unnamed.map((hunk, index) => [hunk, removed.found[index]]));
  return {
    paths: file.hunks.map((hunk, index) => {
      const first = added.found[index] ?? fromOld.get(hunk);
      return first?.outline.definitionAt(first.line)?.path ?? null;
    }),
    reason: added.reason ?? removed.reason,
  };
}

/** A line in a definition. */
interface LineInside {
  outline: Outline;
  line: number;
}

/** The first changed line of each hunk that is in a definition of one version. */
async function firstDefinitions(
  file: FileDiffMetadata,
  hunks: readonly Hunk[],
  side: AnnotationSide,
): Promise<{ found: (LineInside | null)[]; reason: NoSymbolsReason | null }> {
  const lines = hunks.map((hunk) => changedLines(hunk, side));
  const isNeeded = lines.some((some) => some.length > 0);
  const { outlines, reason } = await outlineVersions(file, isNeeded ? [side] : []);
  const version = outlines.get(side);
  const found = lines.map((some) => {
    const line = some.find((number) => version?.isInside(number) === true);
    return version == null || line == null ? null : { outline: version, line };
  });
  return { found, reason };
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
