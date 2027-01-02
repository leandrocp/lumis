import type { DefinitionKind } from "@lumis-sh/lumis";
import type {
  AnnotationSide,
  CodeAnnotation,
  CodePosition,
  DiffCodeAnnotation,
  PlacedAnnotation,
} from "./annotations.js";
import type { DefinitionData } from "./definition-lines.js";
import {
  hunkSymbols,
  outlinesOf,
  pathText,
  shownDefinitions,
  versionsToOutline,
} from "./symbols.js";
import type {
  FoundDefinition,
  HunkSymbols,
  NoSymbolsReason,
  Outline,
  Outlines,
  ShownLines,
} from "./symbols.js";
import type { FileContents, FileDiffMetadata, Hunk } from "./types.js";
import type { DiffFold, PlacedFold } from "./view.js";

/** A definition in a diff. `path` and `kind` are what `summarize` returns for it. */
export interface DefinitionReference {
  /**
   * Its name and the names around it, from the outside in. A method that is declared
   * outside its type has the name of the type in front of its own: `["ByAge", "Len"]`.
   * `["Len"]` means it too, unless a definition has just that path or several types have
   * a `Len`.
   */
  path: readonly string[];
  /** Tells a `struct` from its `impl`, or an `interface` from a variable with its name. */
  kind?: DefinitionKind;
  /** The one version to look in. Without it, the definition is meant in each version that has it. */
  side?: AnnotationSide;
  /** Name of the file. A diff of one file does not need it. */
  name?: string;
}

/** A definition to put in `<span>` elements. */
export interface DiffPathAnnotation
  extends DefinitionReference, Omit<CodeAnnotation, "start" | "end"> {
  /**
   * What the mark covers. Defaults to `"definition"`, all of its lines, because a diff often
   * leaves out the line with the name. The comment above it has the mark only when the diff
   * shows nothing else of the definition.
   */
  part?: "definition" | "name";
}

/** A definition to show as one closed row, which the reader opens in place. */
export interface DiffPathFold extends DefinitionReference {
  /** What the closed row says in front of the number of lines. */
  label: string;
}

/**
 * Why an annotation or a fold with a path draws nothing:
 *
 * - `"no-file"`: the diff has no file with its `name`.
 * - `"no-definition"`: the file has no definition with its path, kind and side.
 * - `"ambiguous"`: one version has several, or a path without the type of a method
 *   means another type in each version.
 * - `"syntax-error"`: the definition or one around it has one, so the name is a guess.
 * - `"not-shown"`: the diff leaves out every line of it.
 * - `"disabled"`: `disableSymbols` is on.
 *
 * The others say why a version of the file has no symbols at all.
 */
export type UnresolvedPathReason =
  | NoSymbolsReason
  | "no-file"
  | "no-definition"
  | "ambiguous"
  | "syntax-error"
  | "not-shown"
  | "disabled";

/** An annotation or a fold whose path names nothing to draw. */
export interface UnresolvedPath {
  /** The object that you passed. */
  item: DiffPathAnnotation | DiffPathFold;
  reason: UnresolvedPathReason;
  /** The version that the reason is about, or null when it is about both. */
  side: AnnotationSide | null;
}

/** Thrown by `renderDiff` for paths that name nothing, when it has no `onUnresolvedPaths`. */
export class UnresolvedPathError extends Error {
  override readonly name = "UnresolvedPathError";
  readonly unresolved: readonly UnresolvedPath[];

  constructor(unresolved: readonly UnresolvedPath[]) {
    const lines = unresolved.map(({ item, reason, side }) => {
      const file = item.name == null ? "" : ` in ${item.name}`;
      return `\n  ${pathText(item.path)}${file}: ${reason}${side == null ? "" : ` (${side})`}`;
    });
    super(`Some annotations or folds name nothing that the diff shows:${lines.join("")}`);
    this.unresolved = unresolved;
  }
}

/** What one file has for a path. */
interface Search {
  places: readonly Place[];
  /** Why one of its versions cannot answer. */
  problem: Problem | null;
  /** Whether the diff has a row for what the item covers. */
  isShown: boolean;
  /** Whether the file has a hunk. One that only has a new name or mode is not read. */
  isRead: boolean;
}

/** The characters of a definition in one version of a file. */
interface Place {
  side: AnnotationSide;
  lines: FoundDefinition["lines"];
  start: CodePosition;
  end: CodePosition;
}

type PathItem = DiffPathAnnotation | DiffPathFold;
type Problem = Omit<UnresolvedPath, "item">;

const VERSIONS: readonly AnnotationSide[] = ["deletions", "additions"];

/** What to draw on one file. */
export interface FilePlaces {
  annotations: PlacedAnnotation[];
  folds: PlacedFold[];
  symbols: HunkSymbols;
  definitions: DefinitionData;
}

/** A diff with what its caller wants to see on it. */
export interface PlaceOptions extends ShownLines {
  annotations: readonly (DiffCodeAnnotation | DiffPathAnnotation)[];
  folds: readonly (DiffFold | DiffPathFold)[];
  disableSymbols: boolean;
}

function isPath(item: object): item is PathItem {
  return "path" in item;
}

/** The versions of files that have to be read for the paths. */
export async function versionsToRead(
  files: readonly FileDiffMetadata[],
  { annotations, folds, disableSymbols }: PlaceOptions,
): Promise<FileContents[]> {
  if (disableSymbols) return [];
  const items = [...annotations, ...folds].filter((item) => isPath(item));
  const named = files.filter((file) => items.some((item) => isIn(item, file)));
  const versions = await Promise.all(
    named.map(async (file) =>
      versionsToOutline(
        file,
        VERSIONS.filter((side) => hasVersion(file, side)),
      ),
    ),
  );
  return versions.flat();
}

/**
 * Finds the definitions that the hunks are in and those that annotations and folds
 * name. Reads one file at a time, so the definitions of a large diff are never all
 * in memory.
 */
export async function placeItems(
  files: readonly FileDiffMetadata[],
  options: PlaceOptions,
): Promise<{ places: (fileIndex: number) => FilePlaces; unresolved: UnresolvedPath[] }> {
  const { annotations, folds, disableSymbols } = options;
  checkNames([...annotations, ...folds], files);
  const items = [...annotations, ...folds].filter((item) => isPath(item));
  const searches: ReadonlyMap<PathItem, Search>[] = [];
  const symbols: Pick<FilePlaces, "symbols" | "definitions">[] = [];
  for (const file of files) {
    const outlines = disableSymbols ? null : outlinesOf(file);
    const found = new Map<PathItem, Search>();
    for (const item of items) {
      if (outlines != null && isIn(item, file)) {
        found.set(item, await search(item, file, outlines, options.expandUnchanged));
      }
    }
    searches.push(found);
    symbols.push(outlines == null ? NO_SYMBOLS : await symbolsOf(file, outlines, options));
  }

  const unresolved = items.flatMap((item): UnresolvedPath[] => {
    const problem = disableSymbols
      ? ({ reason: "disabled", side: null } as const)
      : problemOf(
          item,
          searches.flatMap((found) => found.get(item) ?? []),
        );
    return problem == null ? [] : [{ item, ...problem }];
  });
  const isResolved = new Set(items).difference(new Set(unresolved.map(({ item }) => item)));
  const places = (index: number): FilePlaces => {
    const file = files[index] ?? { name: "" };
    const placesOf = (item: PathItem): readonly Place[] =>
      isResolved.has(item) ? (searches[index]?.get(item)?.places ?? []) : [];
    return {
      ...(symbols[index] ?? NO_SYMBOLS),
      annotations: annotations
        .filter((item) => isIn(item, file))
        .map((item) => placedAnnotation(item, placesOf)),
      folds: folds.filter((item) => isIn(item, file)).map((item) => placedFold(item, placesOf)),
    };
  };
  return { places, unresolved };
}

const NO_SYMBOLS = { symbols: { hunks: [], reason: null }, definitions: {} };

async function symbolsOf(
  file: FileDiffMetadata,
  outlines: Outlines,
  shown: ShownLines,
): Promise<Pick<FilePlaces, "symbols" | "definitions">> {
  const { hunks, reason } = await hunkSymbols(file, outlines);
  const definitions = await shownDefinitions(file, outlines, shown);
  return {
    symbols: { hunks, reason: reason ?? definitions.reason },
    definitions: definitions.data,
  };
}

function placedAnnotation(
  item: DiffCodeAnnotation | DiffPathAnnotation,
  places: (item: PathItem) => readonly Place[],
): PlacedAnnotation {
  if (!isPath(item))
    return { ...item, ranges: [{ side: item.side, start: item.start, end: item.end }] };
  const isWhole = item.part !== "name";
  return {
    ...item,
    class: [isWhole ? "ldf-definition" : "", item.class ?? ""].join(" ").trim(),
    ranges: places(item),
  };
}

function placedFold(
  item: DiffFold | DiffPathFold,
  places: (item: PathItem) => readonly Place[],
): PlacedFold {
  return { label: item.label, ranges: isPath(item) ? places(item) : [item] };
}

function isIn({ name }: { name?: string }, file: { name: string }): boolean {
  return name == null || name === file.name;
}

/**
 * Throws for an item that does not say its file, and for lines of a file that is
 * not in the diff. A path to such a file is unresolved.
 */
function checkNames(
  items: readonly (DiffCodeAnnotation | DiffFold | PathItem)[],
  files: readonly FileDiffMetadata[],
): void {
  for (const item of items) {
    if (item.name == null && files.length !== 1) {
      throw new Error(
        "In a diff of several files, annotations and folds need the name of their file",
      );
    }
    if (!isPath(item) && !files.some((file) => isIn(item, file))) {
      throw new Error(`The diff has no file ${item.name}`);
    }
  }
}

/** Looks for a definition in the versions of a file. */
async function search(
  item: PathItem,
  file: FileDiffMetadata,
  outlines: Outlines,
  showsAll: boolean,
): Promise<Search> {
  const isRead = file.hunks.length > 0;
  const versions = await versionsFor(item, file, outlines);
  const found = "reason" in versions ? versions : definitionsOf(item, versions);
  if ("reason" in found) return { places: [], problem: found, isShown: false, isRead };
  const placesOf = (part: "name" | "whole" | "comment"): Place[] =>
    found.flatMap(({ side, definition }) => {
      const range = definition[part];
      const { lines } = definition;
      return range == null ? [] : { side, lines, start: range.start, end: range.end };
    });
  const isName = "part" in item && item.part === "name";
  // A change of its comment can be all that the diff shows of a definition.
  const covered = isName ? [placesOf("name")] : [placesOf("whole"), placesOf("comment")];
  const shown = covered.find((places) =>
    places.some(
      ({ side, start, end }) =>
        showsAll || file.hunks.some((hunk) => isInHunk(hunk, side, start.line, end.line)),
    ),
  );
  return { places: shown ?? covered[0] ?? [], problem: null, isShown: shown != null, isRead };
}

/** One version of a file, with something of it. */
type OfVersion<T> = T & { side: AnnotationSide };

/** The definitions of each version that an item is about, or why one has none. */
async function versionsFor(
  item: DefinitionReference,
  file: FileDiffMetadata,
  outlines: Outlines,
): Promise<OfVersion<{ outline: Outline }>[] | Problem> {
  const versions: OfVersion<{ outline: Outline }>[] = [];
  for (const side of item.side == null ? VERSIONS : [item.side]) {
    if (!hasVersion(file, side)) continue;
    const outline = await outlines(side);
    if (typeof outline === "string") return { reason: outline, side };
    versions.push({ side, outline });
  }
  return versions;
}

/**
 * The definition that a path means in each version that has it. Only when no version
 * has the path, it can leave out the types that definitions are outside of.
 */
function definitionsOf(
  { path, kind }: DefinitionReference,
  versions: readonly OfVersion<{ outline: Outline }>[],
): OfVersion<{ definition: FoundDefinition }>[] | Problem {
  const find = (by: "withPath" | "withNames"): OfVersion<{ definition: FoundDefinition }>[] =>
    versions.flatMap(({ side, outline }) =>
      outline[by](path, kind ?? null).map((definition) => ({ side, definition })),
    );
  const exact = find("withPath");
  const found = exact.length > 0 ? exact : find("withNames");

  const twice = found.find(({ side }, index) => found[index + 1]?.side === side);
  if (twice != null) return { reason: "ambiguous", side: twice.side };
  const paths = new Set(found.map(({ definition }) => JSON.stringify(definition.path)));
  if (paths.size > 1) return { reason: "ambiguous", side: null };
  const broken = found.find(({ definition }) => definition.hasError);
  return broken == null ? found : { reason: "syntax-error", side: broken.side };
}

/**
 * Why a path draws nothing, or null when it does. A diff can have two files with
 * one name, when a file became a link, and then each of them has one version.
 */
function problemOf(item: PathItem, searches: readonly Search[]): Problem | null {
  if (searches.length === 0) return { reason: "no-file", side: null };
  const failed = searches.find(({ problem }) => problem != null);
  if (failed?.problem != null) return failed.problem;
  if (searches.some(({ isShown }) => isShown)) return null;
  const isKnown =
    searches.some(({ places }) => places.length > 0) || searches.every(({ isRead }) => !isRead);
  return { reason: isKnown ? "not-shown" : "no-definition", side: item.side ?? null };
}

function hasVersion({ type, hunks }: FileDiffMetadata, side: AnnotationSide): boolean {
  return hunks.length > 0 && type !== (side === "deletions" ? "new" : "deleted");
}

/** Whether a hunk has one of the lines from `first` to `last`. */
function isInHunk(hunk: Hunk, side: AnnotationSide, first: number, last: number): boolean {
  const [start, count] =
    side === "deletions"
      ? [hunk.deletionStart, hunk.deletionCount]
      : [hunk.additionStart, hunk.additionCount];
  return count > 0 && first < start + count && last >= start;
}
