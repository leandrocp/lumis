import type { Node, Point, QueryCapture, QueryMatch, Range } from "web-tree-sitter";
import {
  composeDiffWordDecorations,
  composeRainbowDecorations,
  lineSpans,
  type RainbowRange,
} from "./decorations.js";
import { diffWordRanges, type DiffLine } from "./diff-words.js";
import { LANGUAGES } from "./generated/languages-meta.js";
import { languageIdForFilename } from "./guess-language.js";
import { DEFAULT_MATCH_LIMIT, DEFAULT_TIME_LIMIT, MAX_MATCH_LIMIT } from "./types.js";
import type {
  Budget,
  BudgetExhausted,
  HighlightOptions,
  LineSpec,
  LoadedLanguage,
  WasmLoadedLanguage,
  LumisHighlightEvent,
  QueryCaptureOffset,
} from "./types.js";

// As often as the Rust highlighter checks while it merges layers.
const DEADLINE_CHECK_INTERVAL = 100;

interface RuntimeLookup {
  getLoadedLanguage(nameOrAlias: string): LoadedLanguage | undefined;
  /**
   * A language an injection names, made ready without leaving the walk when
   * the runtime can do that synchronously. Absent means only what is already
   * loaded counts.
   */
  loadInjectedLanguage?(nameOrAlias: string): LoadedLanguage | undefined;
}

interface HighlightCapture {
  startByte: number;
  endByte: number;
  scope: string;
  language: string;
}

interface HighlightLayer {
  depth: number;
  language: WasmLoadedLanguage;
  captures: LayerQueryCapture[];
  localDefinitionValueEnds: Uint32Array;
}

interface LayerQueryCapture {
  matchIndex: number;
  patternIndex: number;
  name: string;
  nodeId: number;
  startByte: number;
  endByte: number;
  isMissing: boolean;
  setProperties?: Record<string, string | null>;
}

interface CaptureSnapshot {
  captures: LayerQueryCapture[];
  matchCount: number;
}

/** @internal */
export interface SourceIndex {
  sourceBytes: Uint8Array;
  utf8Offsets: number[];
  lineStarts: number[];
}

export interface SourceMaps extends SourceIndex {
  utf16Indices: Array<number | undefined>;
  byteLineStarts: number[];
  sourceLength: number;
  sourceUtf8ByteLength: number;
}

interface LocalDef {
  name: string;
  valueEndByte: number;
  highlight?: string;
}

interface LocalScope {
  inherits: boolean;
  endByte: number;
  localDefs: LocalDef[];
}

export interface HighlightStartEvent {
  type: "start";
  scope: string;
  language: string;
}

export interface HighlightSourceEvent {
  type: "source";
  start: number;
  end: number;
}

export interface HighlightEndEvent {
  type: "end";
}

export type HighlightEvent = HighlightStartEvent | HighlightSourceEvent | HighlightEndEvent;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function utf8ByteLength(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/** @internal */
export function buildUtf8OffsetMap(source: string): number[] {
  const offsets = Array.from<number>({ length: source.length + 1 });
  offsets[0] = 0;
  let codeUnitOffset = 0;
  let byteOffset = 0;

  for (const char of source) {
    offsets[codeUnitOffset] = byteOffset;

    const codePoint = char.codePointAt(0)!;
    const charCodeUnits = char.length;
    const charBytes = utf8ByteLength(codePoint);

    for (let i = 1; i < charCodeUnits; i += 1) {
      offsets[codeUnitOffset + i] = byteOffset;
    }

    codeUnitOffset += charCodeUnits;
    byteOffset += charBytes;
    offsets[codeUnitOffset] = byteOffset;
  }

  return offsets;
}

/** One warning per language per process, not one per document. */
const warnedUnresolved = new Set<string>();

/**
 * Mirrors `catalog::find` in `lumis-wasm-runtime`, which gates the same warning
 * on the Rust side.
 */
const catalogNames = new Set(
  LANGUAGES.flatMap(({ id, aliases }) => aliases.concat(id)).map((name) => name.toLowerCase()),
);

/**
 * Say so when a document named a language that is not loaded.
 *
 * An injection query can name something that is not a language at all: html
 * captures the raw `<script type=...>` value, so `type="module"` asks for
 * "module" and `type="importmap"` for "importmap", each just before a more
 * specific pattern injects javascript or json into the same block. Those blocks
 * do highlight, so naming the discarded value would warn about correct output.
 */
export function warnUnresolvedInjection(id: string, advice = "Load it up front."): void {
  if (!catalogNames.has(id.toLowerCase())) return;
  if (warnedUnresolved.has(id)) return;
  warnedUnresolved.add(id);
  console.warn(
    `Lumis could not load "${id}", injected inside the document being highlighted. ` +
      `${advice} ` +
      "See https://docs.lumis.sh/languages",
  );
}

export function buildLineStartMap(source: string): number[] {
  const starts = [0];

  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === "\n") {
      starts.push(i + 1);
    }
  }

  return starts;
}

export function buildSourceMaps(source: string): SourceMaps {
  const utf8Offsets = buildUtf8OffsetMap(source);
  const lineStarts = buildLineStartMap(source);
  const sourceUtf8ByteLength = utf8Offsets[source.length] ?? 0;
  const utf16Indices = Array.from<number | undefined>({ length: sourceUtf8ByteLength + 1 });
  for (const [index, byte] of utf8Offsets.entries()) {
    utf16Indices[byte] ??= index;
  }
  return {
    utf8Offsets,
    utf16Indices,
    lineStarts,
    byteLineStarts: lineStarts.map((index) => utf8Offsets[index] ?? 0),
    sourceBytes: encoder.encode(source),
    sourceLength: source.length,
    sourceUtf8ByteLength,
  };
}

/** @internal */
export function buildSourceIndex(source: string): SourceIndex {
  return buildSourceMaps(source);
}

function nodeStartByte(node: Node, maps: SourceMaps): number {
  return maps.utf8Offsets[node.startIndex] ?? 0;
}

function nodeEndByte(node: Node, maps: SourceMaps): number {
  return maps.utf8Offsets[node.endIndex] ?? 0;
}

interface ByteRange {
  startByte: number;
  endByte: number;
}

// The bytes of `lines`, sorted and disjoint. Each line holds its own newline.
// The port of `line_byte_ranges` in `crates/lumis-core/src/decorations.rs`.
function lineByteRanges(lines: readonly LineSpec[], maps: SourceMaps): ByteRange[] {
  return lineSpans(lines)
    .map(([start, end]) => ({
      startByte: maps.byteLineStarts[start - 1] ?? maps.sourceUtf8ByteLength,
      endByte: maps.byteLineStarts[end] ?? maps.sourceUtf8ByteLength,
    }))
    .filter(({ startByte, endByte }) => startByte < endByte);
}

// The first of `ranges` that ends after `byte`.
function rangeAfter(ranges: readonly ByteRange[], byte: number): ByteRange | undefined {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ranges[middle]!.endByte <= byte) low = middle + 1;
    else high = middle;
  }
  return ranges[low];
}

// Whether the bytes share one with `ranges`, or are empty and inside one.
function covers(
  ranges: readonly ByteRange[] | undefined,
  startByte: number,
  endByte: number,
): boolean {
  if (!ranges) return true;
  const range = rangeAfter(ranges, startByte);
  return range !== undefined && (range.startByte <= startByte || range.startByte < endByte);
}

// Whether the injected layer can highlight a covered byte. Its nodes may run on
// between two contents, so what lies between them counts.
function coversInjection(
  byteRanges: readonly ByteRange[] | undefined,
  contents: readonly Range[],
  maps: SourceMaps,
): boolean {
  if (!byteRanges) return true;
  let startIndex = Number.POSITIVE_INFINITY;
  let endIndex = 0;
  for (const content of contents) {
    startIndex = Math.min(startIndex, content.startIndex);
    endIndex = Math.max(endIndex, content.endIndex);
  }
  return covers(byteRanges, maps.utf8Offsets[startIndex] ?? 0, maps.utf8Offsets[endIndex] ?? 0);
}

function startingInside<T extends ByteRange>(
  byteRanges: readonly ByteRange[] | undefined,
  ranges: T[],
): T[] {
  return ranges.filter(({ startByte }) => covers(byteRanges, startByte, startByte));
}

type CaptureMatchQueues = Map<number, Map<number, Map<string, number[]>>>;

// Query.captures() preserves Tree-sitter's stream order but omits match identity.
// Query.matches() preserves match identity but not that order. Join both views so
// whole matches can be discarded exactly when the native highlighter discards them.
//
// While a quantified capture such as `(comment)+` is still matching, captures()
// repeats its first node once per node added, and only the last of those belongs
// to the match that matches() returns. So the two are paired from the end.
function snapshotCapturesWithMatches(
  captures: QueryCapture[],
  matches: QueryMatch[],
  maps: SourceMaps,
  firstHighlightPattern: number,
  captureOffsets: Array<Record<string, QueryCaptureOffset> | undefined>,
): CaptureSnapshot {
  const queues = buildCaptureMatchQueues(matches, firstHighlightPattern);

  const highlights = captures.filter((capture) => capture.patternIndex >= firstHighlightPattern);
  const matchIndexes = new Uint32Array(highlights.length);
  let nextMatchIndex = matches.length;

  for (let index = highlights.length - 1; index >= 0; index -= 1) {
    const capture = highlights[index]!;
    const queue = queues.get(capture.patternIndex)?.get(capture.node.id)?.get(capture.name);
    let matchIndex = queue?.pop();
    if (matchIndex == null) {
      // web-tree-sitter can omit valid captures from matches(). Give each
      // unmatched capture its own identity while preserving captures() order.
      matchIndex = nextMatchIndex;
      nextMatchIndex += 1;
    }

    matchIndexes[index] = matchIndex;
  }

  return {
    captures: highlights.map((capture, index) =>
      snapshotCapture(capture, matchIndexes[index]!, maps, captureOffsets),
    ),
    matchCount: nextMatchIndex,
  };
}

// The match indexes each (pattern, node, capture name) was seen at, in order,
// so a capture from `captures()` can be paired with its match from `matches()`.
function buildCaptureMatchQueues(
  matches: QueryMatch[],
  firstHighlightPattern: number,
): CaptureMatchQueues {
  const queues: CaptureMatchQueues = new Map();

  for (const [matchIndex, match] of matches.entries()) {
    if (match.patternIndex < firstHighlightPattern) continue;

    for (const capture of match.captures) {
      let nodes = queues.get(capture.patternIndex);
      if (!nodes) {
        nodes = new Map();
        queues.set(capture.patternIndex, nodes);
      }

      let names = nodes.get(capture.node.id);
      if (!names) {
        names = new Map();
        nodes.set(capture.node.id, names);
      }

      const queue = names.get(capture.name);
      if (queue) {
        queue.push(matchIndex);
      } else {
        names.set(capture.name, [matchIndex]);
      }
    }
  }

  return queues;
}

// Query.captures() has to return captures in document order, so tree-sitter keeps
// every finished match buffered behind any earlier match that is still in progress,
// and an element whose `(element … (text))` pattern stays open across a large
// subtree makes a capture pass quadratic in that subtree. Query.matches() releases
// each match the moment it finishes. The html_tags query family uses this bounded
// replay; other queries keep captures() because this sort is not generally equivalent
// to Tree-sitter's online capture order.
function snapshotCapturesFromMatches(
  matches: QueryMatch[],
  maps: SourceMaps,
  firstHighlightPattern: number,
  captureOffsets: Array<Record<string, QueryCaptureOffset> | undefined>,
): CaptureSnapshot {
  const entries: Array<{
    capture: QueryCapture;
    match: QueryMatch;
    matchIndex: number;
    position: number;
    startByte: number;
  }> = [];

  for (const [matchIndex, match] of matches.entries()) {
    if (match.patternIndex < firstHighlightPattern) continue;

    for (const [position, capture] of match.captures.entries()) {
      entries.push({
        capture,
        match,
        matchIndex,
        position,
        startByte: nodeStartByte(capture.node, maps),
      });
    }
  }

  // Tree-sitter's `next_capture` order: earliest start byte, then lowest pattern
  // index, then the order the matches finished, then a match's own capture order.
  entries.sort(
    (a, b) =>
      a.startByte - b.startByte ||
      a.capture.patternIndex - b.capture.patternIndex ||
      a.matchIndex - b.matchIndex ||
      a.position - b.position,
  );

  return {
    captures: entries.map((entry) =>
      snapshotCapture(
        entry.capture,
        entry.matchIndex,
        maps,
        captureOffsets,
        entry.match.setProperties,
      ),
    ),
    matchCount: matches.length,
  };
}

function snapshotCapture(
  capture: QueryCapture,
  matchIndex: number,
  maps: SourceMaps,
  captureOffsets: Array<Record<string, QueryCaptureOffset> | undefined>,
  setProperties: QueryMatch["setProperties"] = capture.setProperties,
): LayerQueryCapture {
  // Neovim resolves a highlight capture's range through `get_range`, so `#offset!`
  // narrows the highlighted span as well as injection ranges.
  const offset = captureOffsets[capture.patternIndex]?.[capture.name];
  const adjusted = offset ? applyCaptureOffset(nodeToRange(capture.node), offset, maps) : undefined;

  return {
    matchIndex,
    patternIndex: capture.patternIndex,
    name: capture.name,
    nodeId: capture.node.id,
    startByte: adjusted
      ? (maps.utf8Offsets[adjusted.startIndex] ?? nodeStartByte(capture.node, maps))
      : nodeStartByte(capture.node, maps),
    endByte: adjusted
      ? (maps.utf8Offsets[adjusted.endIndex] ?? nodeEndByte(capture.node, maps))
      : nodeEndByte(capture.node, maps),
    isMissing: capture.node.isMissing,
    setProperties,
  };
}

function resolveInjection(
  source: string,
  match: QueryMatch,
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  parentLanguageName?: string,
): { languageName?: string; ranges: Range[]; combined: boolean } {
  const offsets = language.config.captureOffsets[match.patternIndex];
  const captured = readInjectionCaptures(source, match, language, maps, offsets);
  const setProperties = match.setProperties ?? {};

  const includeChildren = "injection.include-children" in setProperties;
  const ranges = captured.contentCaptures.flatMap((capture) =>
    getCaptureRanges(capture, maps, includeChildren, offsets?.[capture.name]),
  );

  return {
    languageName: injectionLanguageName(captured, setProperties, language, parentLanguageName),
    ranges,
    combined: "injection.combined" in setProperties,
  };
}

function readInjectionCaptures(
  source: string,
  match: QueryMatch,
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  offsets: Record<string, QueryCaptureOffset> | undefined,
): { languageName?: string; filenameLanguage?: string; contentCaptures: QueryCapture[] } {
  let languageName: string | undefined;
  let filenameLanguage: string | undefined;
  const contentCaptures: QueryCapture[] = [];

  for (const capture of match.captures) {
    const metadata = language.config.captureMetadata[capture.name];
    if (!metadata) continue;

    if (metadata.isInjectionContent) {
      contentCaptures.push(capture);
    } else if (metadata.isInjectionLanguage) {
      languageName ??= capture.node.text;
    } else if (metadata.isInjectionFilename) {
      filenameLanguage ??= filenameCaptureLanguage(source, capture, maps, offsets);
    }
  }

  return { languageName, filenameLanguage, contentCaptures };
}

// Neovim resolves this capture through `vim.filetype.match`, so the text is a
// path rather than a language name. A diff names `b/lib/varsel.ex`. The whole
// capture is one path, so masking named children out of it, as injection content
// wants, would resolve a fragment of the filename. `injection_for_match` reads
// the same undivided range.
function filenameCaptureLanguage(
  source: string,
  capture: QueryCapture,
  maps: SourceMaps,
  offsets: Record<string, QueryCaptureOffset> | undefined,
): string | undefined {
  const range = applyCaptureOffset(nodeToRange(capture.node), offsets?.[capture.name], maps);
  // `diff -u` writes a tab and a timestamp after the path.
  const [path = ""] = source.slice(range.startIndex, range.endIndex).split("\t", 1);
  return languageIdForFilename(path);
}

// In precedence order: an explicit `@injection.language` capture, a filename the
// capture resolved to, `injection.language`, `injection.self`, then
// `injection.parent`.
function injectionLanguageName(
  captured: { languageName?: string; filenameLanguage?: string },
  setProperties: NonNullable<QueryMatch["setProperties"]>,
  language: WasmLoadedLanguage,
  parentLanguageName?: string,
): string | undefined {
  let languageName = captured.languageName ?? captured.filenameLanguage;
  if (!languageName) {
    languageName = setProperties["injection.language"] ?? undefined;
  }
  if (!languageName && "injection.self" in setProperties) {
    languageName = language.definition.id;
  }
  if (!languageName && "injection.parent" in setProperties) {
    languageName = parentLanguageName;
  }

  return languageName;
}

/// Parse, stopping if the render is already out of time. A tree parsed past
/// the deadline is discarded rather than walked: the walk is the expensive half
/// and the document is going back plain either way.
///
/// A parse the progress callback stopped leaves the parser holding that
/// document, and tree-sitter resumes it on the next call unless it is reset.
/// Parsers live as long as the highlighter here, so without the reset the
/// render after a stopped one continues the stopped document instead of
/// parsing its own — under a fresh clock, so it is not bounded either.
export function parseWithin(
  language: WasmLoadedLanguage,
  source: string,
  budget: BudgetState,
  includedRanges: Range[] | undefined,
  progressCallback: (() => boolean) | undefined,
) {
  let tree;
  try {
    tree = language.parser.parse(source, null, {
      includedRanges,
      progressCallback,
    });
  } catch (cause) {
    if (!(cause instanceof WebAssembly.RuntimeError)) throw cause;
    throw new Error(`parser returned no tree for language '${language.definition.id}'`, { cause });
  }
  if (!tree) {
    language.parser.reset();
    if (!budget.deadline?.passed()) {
      throw new Error(`parser returned no tree for language '${language.definition.id}'`);
    }
    return null;
  }
  if (budget.deadline?.passed()) {
    tree.delete();
    language.parser.reset();
    return null;
  }
  return tree;
}

// The capture snapshot a layer reads, taken the way this language's queries
// need it.
//
// `captures()` runs the cursor a second time, so it can reach the match limit
// even when `matches()` did not. Reading the flag only after `matches()` would
// report a complete highlight for a document that lost scopes here.
function snapshotCaptures(
  language: WasmLoadedLanguage,
  rootNode: Node,
  queryOptions: { matchLimit: number; progressCallback?: () => boolean },
  queryMatches: QueryMatch[],
  maps: SourceMaps,
  budget: BudgetState,
) {
  if (language.config.replayCapturesFromMatches) {
    return snapshotCapturesFromMatches(
      queryMatches,
      maps,
      language.config.injectionPatternEnd,
      language.config.captureOffsets,
    );
  }

  const captures = language.config.query.captures(rootNode, queryOptions);
  if (language.config.query.didExceedMatchLimit?.()) {
    budget.exceededMatchLimit = true;
  }
  return snapshotCapturesWithMatches(
    captures,
    queryMatches,
    maps,
    language.config.injectionPatternEnd,
    language.config.captureOffsets,
  );
}

// Run a layer's query passes, or return null if the render runs out of time
// during them.
//
// Each pass stops at the first progress callback past the deadline, but one
// whose last callback came just before it still finishes late. Like the Rust
// highlighter, the deadline is checked after the passes, and a layer that ran
// out is discarded.
function queryWithin(
  language: WasmLoadedLanguage,
  rootNode: Node,
  queryOptions: { matchLimit: number; progressCallback?: () => boolean },
  maps: SourceMaps,
  budget: BudgetState,
): { queryMatches: QueryMatch[]; snapshot: CaptureSnapshot } | null {
  const queryMatches = language.config.query.matches(rootNode, queryOptions);
  if (language.config.query.didExceedMatchLimit?.()) {
    budget.exceededMatchLimit = true;
  }

  const snapshot = snapshotCaptures(language, rootNode, queryOptions, queryMatches, maps, budget);
  if (budget.deadline?.passed()) return null;

  return { queryMatches, snapshot };
}

function collectHighlightLayers(
  source: string,
  maps: SourceMaps,
  runtime: RuntimeLookup,
  language: WasmLoadedLanguage,
  depth: number,
  matchLimit: number,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
  includedRanges?: Range[],
  parentLanguageName?: string,
): HighlightLayer[] {
  const progressCallback = budget.deadline ? () => budget.deadline?.passed() ?? false : undefined;
  const tree = parseWithin(language, source, budget, includedRanges, progressCallback);
  if (!tree) return [];

  try {
    const queryOptions = { matchLimit, ...(progressCallback ? { progressCallback } : {}) };
    const queried = queryWithin(language, tree.rootNode, queryOptions, maps, budget);
    if (!queried) return [];
    const { queryMatches, snapshot } = queried;
    const localDefinitionValueEnds = collectLocalDefinitionValueEnds(
      queryMatches,
      language,
      maps,
      snapshot.matchCount,
    );

    const layers: HighlightLayer[] = [
      {
        depth,
        language,
        captures: snapshot.captures,
        localDefinitionValueEnds,
      },
    ];

    if (language.config.injectionPatternEnd === 0) {
      return layers;
    }

    layers.push(
      ...collectInjectedLayers(
        queryMatches,
        source,
        maps,
        runtime,
        language,
        depth,
        matchLimit,
        budget,
        byteRanges,
        parentLanguageName,
      ),
    );

    return layers;
  } finally {
    tree.delete();
  }
}

// Every layer the injection patterns of this language contribute.
//
// `injection.combined` means every match of the pattern that names the same
// language feeds one layer, not one layer each. Markdown injects each html tag
// separately, so without this `</h1>` is parsed on its own and never becomes a
// closing tag.
function collectInjectedLayers(
  queryMatches: QueryMatch[],
  source: string,
  maps: SourceMaps,
  runtime: RuntimeLookup,
  language: WasmLoadedLanguage,
  depth: number,
  matchLimit: number,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
  parentLanguageName?: string,
): HighlightLayer[] {
  const layers: HighlightLayer[] = [];
  const combined = new Map<string, { languageName: string; ranges: Range[] }>();

  const inject = (languageName: string, ranges: Range[]) => {
    if (budget.deadline?.expired) return;
    if (!coversInjection(byteRanges, ranges, maps)) return;
    layers.push(
      ...injectedLayers(
        languageName,
        ranges,
        source,
        maps,
        runtime,
        language,
        depth,
        matchLimit,
        budget,
        byteRanges,
      ),
    );
  };

  for (const match of queryMatches) {
    if (match.patternIndex >= language.config.injectionPatternEnd) continue;

    const resolved = resolveInjection(source, match, language, maps, parentLanguageName);
    if (!resolved.languageName || resolved.ranges.length === 0) continue;

    if (resolved.combined) {
      addCombinedInjection(combined, match.patternIndex, resolved.languageName, resolved.ranges);
    } else {
      inject(resolved.languageName, resolved.ranges);
    }
  }

  for (const { languageName, ranges } of combined.values()) {
    // Tree-sitter requires included ranges in ascending order.
    ranges.sort((a, b) => a.startIndex - b.startIndex);
    inject(languageName, ranges);
  }

  return layers;
}

// The layers an injected language contributes, or none when the runtime has not
// loaded it.
function injectedLayers(
  languageName: string,
  ranges: Range[],
  source: string,
  maps: SourceMaps,
  runtime: RuntimeLookup,
  language: WasmLoadedLanguage,
  depth: number,
  matchLimit: number,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
): HighlightLayer[] {
  const injectedLanguage = resolveInjectedLanguage(runtime, languageName, budget);
  if (!injectedLanguage) {
    warnUnresolvedInjection(languageName);
    return [];
  }
  if (injectedLanguage.kind !== "wasm") return [];

  return collectHighlightLayers(
    source,
    maps,
    runtime,
    injectedLanguage,
    depth + 1,
    matchLimit,
    budget,
    byteRanges,
    ranges,
    language.definition.id,
  );
}

// Loading is not charged to the document: whatever a mid-walk load costs is
// given back to the deadline, as the Rust walk does.
function resolveInjectedLanguage(
  runtime: RuntimeLookup,
  languageName: string,
  budget: BudgetState,
): LoadedLanguage | undefined {
  const loaded = runtime.getLoadedLanguage(languageName);
  if (loaded || !runtime.loadInjectedLanguage) return loaded;

  const started = Date.now();
  try {
    return runtime.loadInjectedLanguage(languageName);
  } finally {
    budget.deadline?.extend(Date.now() - started);
  }
}

// The end byte of each match's `@local.definition.value` capture, indexed by
// match, or 0 where the match has none.
function collectLocalDefinitionValueEnds(
  queryMatches: QueryMatch[],
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  matchCount: number,
): Uint32Array {
  const ends = new Uint32Array(matchCount);

  for (const [matchIndex, match] of queryMatches.entries()) {
    const value = match.captures.find(
      (capture) => language.config.captureMetadata[capture.name]?.isLocalDefinitionValue,
    );
    if (value) {
      ends[matchIndex] = nodeEndByte(value.node, maps);
    }
  }

  return ends;
}

function addCombinedInjection(
  combined: Map<string, { languageName: string; ranges: Range[] }>,
  patternIndex: number,
  languageName: string,
  ranges: Range[],
): void {
  const key = `${patternIndex}:${languageName}`;
  const group = combined.get(key);
  if (group) {
    group.ranges.push(...ranges);
  } else {
    combined.set(key, { languageName, ranges: [...ranges] });
  }
}

function getCaptureRanges(
  capture: QueryCapture,
  maps: SourceMaps,
  includeChildren: boolean,
  offset?: QueryCaptureOffset,
): Range[] {
  // The outer bounds come from the `#offset!`-adjusted range; children are still masked
  // out from the node itself, matching Neovim's `get_node_ranges`.
  const range = applyCaptureOffset(nodeToRange(capture.node), offset, maps);

  if (includeChildren || capture.node.childCount === 0) {
    return [range];
  }

  return maskNamedChildren(capture, range, maps);
}

// Masking has to happen inside the adjusted bounds, not inside the node's own.
// `(#offset! @c 0 1 0 1)` on a diff hunk line pushes the end past the node onto
// the newline, and intersecting with the unadjusted node would drop it again,
// joining every hunk line into one. Mirrors `intersect_ranges` in
// lumis-wasm-runtime, which builds the same spans from `content.range`.
function maskNamedChildren(capture: QueryCapture, range: Range, maps: SourceMaps): Range[] {
  const ranges: Range[] = [];
  let startIndex = range.startIndex;

  for (const child of capture.node.children) {
    if (!child?.isNamed) continue;

    const maskStart = Math.max(child.startIndex, range.startIndex);
    const maskEnd = Math.min(child.endIndex, range.endIndex);
    // A child wholly outside the adjusted range clips to nothing. Masking it
    // anyway would push a range out to its unclipped start, past the end the
    // offset asked for.
    if (maskStart >= maskEnd || maskEnd <= startIndex) continue;

    if (maskStart > startIndex) {
      ranges.push(makeRangeAt(startIndex, maskStart, maps));
    }
    startIndex = maskEnd;
  }

  if (startIndex < range.endIndex) {
    ranges.push(makeRangeAt(startIndex, range.endIndex, maps));
  }

  return ranges;
}

/**
 * Applies `#offset!` to a range.
 *
 * Neovim applies the deltas to UTF-8 byte columns. Lumis also requires both
 * adjusted endpoints to remain valid UTF-8 boundaries and inside the document;
 * otherwise it keeps the capture's original range.
 */
export function applyCaptureOffset(
  range: Range,
  offset: QueryCaptureOffset | undefined,
  maps: SourceMaps,
): Range {
  if (!offset) return range;

  const start = shiftEndpoint(
    range.startIndex,
    range.startPosition.row,
    offset.startRow,
    offset.startColumn,
    maps,
  );
  const end = shiftEndpoint(
    range.endIndex,
    range.endPosition.row,
    offset.endRow,
    offset.endColumn,
    maps,
  );
  if (!start || !end || start.byte > end.byte) {
    return range;
  }

  return makeRange(start.index, end.index, start.position, end.position);
}

function shiftEndpoint(
  index: number,
  row: number,
  rowDelta: number,
  columnDelta: number,
  maps: SourceMaps,
): { byte: number; index: number; position: Point } | undefined {
  const byte = maps.utf8Offsets[index];
  const originalLineStart = maps.byteLineStarts[row];
  const targetRow = row + rowDelta;
  const targetLineStart = maps.byteLineStarts[targetRow];
  if (byte == null || originalLineStart == null || targetLineStart == null) return undefined;

  const byteColumn = byte - originalLineStart + columnDelta;
  if (!isSafeColumn(targetRow, byteColumn)) return undefined;

  const targetByte = targetLineStart + byteColumn;
  if (!Number.isSafeInteger(targetByte) || targetByte > endpointLimit(targetRow, rowDelta, maps)) {
    return undefined;
  }

  const targetIndex = maps.utf16Indices[targetByte];
  const targetUtf16LineStart = maps.lineStarts[targetRow];
  if (targetIndex == null || targetUtf16LineStart == null) return undefined;

  return {
    byte: targetByte,
    index: targetIndex,
    position: { row: targetRow, column: targetIndex - targetUtf16LineStart },
  };
}

function isSafeColumn(targetRow: number, byteColumn: number): boolean {
  return Number.isSafeInteger(targetRow) && Number.isSafeInteger(byteColumn) && byteColumn >= 0;
}

// The furthest byte a shifted endpoint may land on. A same-row column one past
// the end addresses that line's newline, which the diff injection queries rely
// on to keep joined hunk lines apart. Stopping there rather than at the document
// end keeps the returned byte and point describing one place; Neovim clamps
// neither, and returns a point whose row no longer holds its byte.
function endpointLimit(targetRow: number, rowDelta: number, maps: SourceMaps): number {
  const nextLineStart = maps.byteLineStarts[targetRow + 1];

  if (rowDelta === 0) {
    return nextLineStart ?? maps.sourceUtf8ByteLength;
  }

  return nextLineStart == null ? maps.sourceUtf8ByteLength : nextLineStart - 1;
}

function indexToPoint(index: number, lineStarts: number[]): Point {
  let low = 0;
  let high = lineStarts.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const lineStart = lineStarts[mid] ?? 0;
    const nextLineStart = lineStarts[mid + 1] ?? Number.POSITIVE_INFINITY;

    if (index < lineStart) {
      high = mid - 1;
    } else if (index >= nextLineStart) {
      low = mid + 1;
    } else {
      return { row: mid, column: index - lineStart };
    }
  }

  throw new Error(`Invalid source index ${index}`);
}

export function getInjectionRanges(node: Node, includeChildren: boolean): Range[] {
  if (includeChildren || node.childCount === 0) {
    return [nodeToRange(node)];
  }

  const ranges: Range[] = [];
  let startIndex = node.startIndex;
  let startPosition = node.startPosition;

  for (const child of node.children) {
    if (!child) continue;

    if (!child.isNamed) {
      continue;
    }

    if (startIndex < child.startIndex) {
      ranges.push(makeRange(startIndex, child.startIndex, startPosition, child.startPosition));
    }

    startIndex = child.endIndex;
    startPosition = child.endPosition;
  }

  if (startIndex < node.endIndex) {
    ranges.push(makeRange(startIndex, node.endIndex, startPosition, node.endPosition));
  }

  return ranges;
}

function makeRangeAt(startIndex: number, endIndex: number, maps: SourceMaps): Range {
  return makeRange(
    startIndex,
    endIndex,
    indexToPoint(startIndex, maps.lineStarts),
    indexToPoint(endIndex, maps.lineStarts),
  );
}

function nodeToRange(node: Node): Range {
  return makeRange(node.startIndex, node.endIndex, node.startPosition, node.endPosition);
}

function makeRange(
  startIndex: number,
  endIndex: number,
  startPosition: Point,
  endPosition: Point,
): Range {
  return { startIndex, endIndex, startPosition, endPosition };
}

/** Reject a `matchLimit` tree-sitter would not accept, before any query runs. */
function assertMatchLimit(matchLimit: number | undefined): void {
  if (matchLimit === undefined) return;
  if (!Number.isInteger(matchLimit) || matchLimit < 1 || matchLimit > MAX_MATCH_LIMIT) {
    throw new Error(
      `budget.matchLimit must be an integer from 1 to ${MAX_MATCH_LIMIT}, got ${matchLimit}`,
    );
  }
}

/**
 * A render's deadline, and the fact that it passed.
 *
 * Tree-sitter calls back periodically while it parses and while it walks a
 * query, which is the only place a synchronous highlight can be stopped part
 * way. `expired` latches, because by the time the caller sees it the clock may
 * have moved on and the question is whether this render ran out, not whether
 * it is out of time now.
 */
interface Deadline {
  /** Whether the render is out of time, for tree-sitter's progress callbacks. */
  passed: () => boolean;
  /** Whether it ever ran out, which is what the caller is asking. */
  expired: boolean;
  /** Push the deadline back by time spent on something not charged to the render. */
  extend: (ms: number) => void;
}

/** @internal */
export function deadlineIn(timeLimitMs: number): Deadline {
  let at = Date.now() + timeLimitMs;
  const deadline: Deadline = {
    expired: false,
    extend: (ms) => {
      at += ms;
    },
    passed: () => {
      if (!deadline.expired && Date.now() >= at) deadline.expired = true;
      return deadline.expired;
    },
  };
  return deadline;
}

/**
 * What the walk has to report back about the limits it ran under.
 * @internal
 */
export interface BudgetState {
  deadline?: Deadline;
  exceededMatchLimit: boolean;
}

function assertTimeLimit(timeLimit: number | undefined): void {
  if (timeLimit === undefined) return;
  if (!Number.isInteger(timeLimit) || timeLimit < 0) {
    throw new Error(`budget.timeLimit must be a whole number of milliseconds, got ${timeLimit}`);
  }
}

/**
 * Reject limits no runtime would accept, before any query runs.
 * @internal
 */
export function assertBudget(budget: Budget | undefined): void {
  assertMatchLimit(budget?.matchLimit);
  assertTimeLimit(budget?.timeLimit);
}

/** @internal */
export function buildHighlightEventsWithSourceIndex(
  source: string,
  language: WasmLoadedLanguage,
  runtime: RuntimeLookup,
  options: Omit<HighlightOptions, "annotations"> = {},
): {
  events: LumisHighlightEvent[];
  sourceIndex: SourceIndex;
  budget?: BudgetExhausted;
} {
  assertBudget(options.budget);
  const limits = options.budget ?? {};
  const matchLimit = limits.matchLimit ?? DEFAULT_MATCH_LIMIT;
  const timeLimit = limits.timeLimit ?? DEFAULT_TIME_LIMIT;
  const maps = buildSourceMaps(source);
  // The clock starts here, after the caller's languages are loaded, so a
  // language the caller has not warmed up is not charged to the document.
  const budget: BudgetState = {
    deadline: timeLimit > 0 ? deadlineIn(timeLimit) : undefined,
    exceededMatchLimit: false,
  };
  const byteRanges = options.lines && lineByteRanges(options.lines, maps);
  const layers = collectHighlightLayers(
    source,
    maps,
    runtime,
    language,
    0,
    matchLimit,
    budget,
    byteRanges,
  );

  return finishHighlight(source, language, maps, matchLimit, budget, layers, options, byteRanges);
}

// The events a finished walk produces, or the plain document when it ran out of
// time. A render that ran out stopped part way through parsing or querying, so
// there is no tree left to highlight from; the text is still the caller's
// document, so it goes back whole and unhighlighted.
//
// The deadline is read again after each decoration pass, because word diff and
// rainbow brackets parse the document a second time, and that pass can be the
// one that runs out.
function finishHighlight(
  source: string,
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  matchLimit: number,
  budget: BudgetState,
  layers: HighlightLayer[],
  options: Omit<HighlightOptions, "annotations" | "budget">,
  byteRanges: ByteRange[] | undefined,
): { events: LumisHighlightEvent[]; sourceIndex: SourceIndex; budget?: BudgetExhausted } {
  const plain = (): {
    events: LumisHighlightEvent[];
    sourceIndex: SourceIndex;
    budget: BudgetExhausted;
  } => ({
    events: [{ type: "source", start: 0, end: maps.sourceUtf8ByteLength }],
    sourceIndex: maps,
    budget: "time",
  });

  if (budget.deadline?.expired) return plain();

  const nested = buildNestedEvents(layers, maps, budget, byteRanges);
  if (!nested) return plain();

  const events = decorate(source, nested, language, maps, {
    ...options,
    matchLimit,
    budget,
    byteRanges,
  });
  if (!events) return plain();

  return {
    events,
    sourceIndex: maps,
    budget: budget.exceededMatchLimit ? "matches" : undefined,
  };
}

export function buildHighlightEvents(
  source: string,
  language: WasmLoadedLanguage,
  runtime: RuntimeLookup,
  options: Omit<HighlightOptions, "annotations"> = {},
): LumisHighlightEvent[] {
  return buildHighlightEventsWithSourceIndex(source, language, runtime, options).events;
}

interface BracketPair {
  open: { startByte: number; endByte: number };
  close: { startByte: number; endByte: number };
}

// Rainbow brackets parse and query the document a second time, so this is
// inside the budget too — a render that bounded its highlight and then ran an
// unbounded second pass is not bounded at all.
function queryRainbowBracketRanges(
  source: string,
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  matchLimit: number,
  budget: BudgetState,
): RainbowRange[] {
  if (!language.brackets) return [];

  const progressCallback = budget.deadline ? () => budget.deadline?.passed() ?? false : undefined;
  const tree = parseWithin(language, source, budget, undefined, progressCallback);
  if (!tree) return [];

  try {
    const queryOptions = { matchLimit, ...(progressCallback ? { progressCallback } : {}) };
    const pairs: BracketPair[] = [];
    for (const match of language.brackets.query.matches(tree.rootNode, queryOptions)) {
      if (language.brackets.rainbowExcludePatterns[match.patternIndex]) continue;
      pairs.push(...matchBracketPairs(match, language.brackets.captureMetadata, maps));
    }
    if (language.brackets.query.didExceedMatchLimit?.()) {
      budget.exceededMatchLimit = true;
    }

    return colorizeBracketPairs(pairs);
  } finally {
    tree.delete();
  }
}

// The open/close captures of one match, paired positionally. A pair counts only
// when the open precedes the close and one side is a single byte, which is what
// keeps a multi-byte token from pairing with another multi-byte one.
function matchBracketPairs(
  match: QueryMatch,
  captureMetadata: Record<string, { isOpen?: boolean; isClose?: boolean } | undefined>,
  maps: SourceMaps,
): BracketPair[] {
  const opens: Array<{ startByte: number; endByte: number }> = [];
  const closes: Array<{ startByte: number; endByte: number }> = [];

  for (const capture of match.captures) {
    const metadata = captureMetadata[capture.name];
    const range = {
      startByte: nodeStartByte(capture.node, maps),
      endByte: nodeEndByte(capture.node, maps),
    };
    if (metadata?.isOpen) {
      opens.push(range);
    } else if (metadata?.isClose) {
      closes.push(range);
    }
  }

  const pairs: BracketPair[] = [];
  for (let index = 0; index < Math.min(opens.length, closes.length); index += 1) {
    const open = opens[index]!;
    const close = closes[index]!;
    if (isBracketPair(open, close)) {
      pairs.push({ open, close });
    }
  }

  return pairs;
}

function isBracketPair(
  open: { startByte: number; endByte: number },
  close: { startByte: number; endByte: number },
): boolean {
  return (
    open.startByte < close.endByte &&
    (open.endByte - open.startByte === 1 || close.endByte - close.startByte === 1)
  );
}

function colorizeBracketPairs(pairs: BracketPair[]): RainbowRange[] {
  const opens = pairs
    .map((pair) => pair.open)
    .sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte)
    .filter((range, index, all) => {
      const previous = all[index - 1];
      return (
        !previous || previous.startByte !== range.startByte || previous.endByte !== range.endByte
      );
    });

  const colorPairs = pairs.slice().sort((a, b) => a.close.endByte - b.close.endByte);
  const openStack: Array<{ startByte: number; endByte: number }> = [];
  const ranges: RainbowRange[] = [];
  let openIndex = 0;

  for (const pair of colorPairs) {
    while (openIndex < opens.length && opens[openIndex]!.startByte < pair.close.startByte) {
      openStack.push(opens[openIndex]!);
      openIndex += 1;
    }

    const lastOpen = openStack.at(-1);
    if (
      lastOpen &&
      lastOpen.startByte === pair.open.startByte &&
      lastOpen.endByte === pair.open.endByte
    ) {
      const depth = openStack.length - 1;
      ranges.push(
        { startByte: pair.open.startByte, endByte: pair.open.endByte, depth },
        { startByte: pair.close.startByte, endByte: pair.close.endByte, depth },
      );
      openStack.pop();
    }
  }

  return ranges.sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte);
}

function applyRainbowBrackets(
  source: string,
  events: readonly LumisHighlightEvent[],
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  matchLimit: number,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
): LumisHighlightEvent[] {
  const ranges = queryRainbowBracketRanges(source, language, maps, matchLimit, budget);
  return composeRainbowDecorations(events, startingInside(byteRanges, ranges), maps);
}

const DIFF_LANGUAGE = "diff";

// The decoration passes `options` asks for, or `undefined` when one ran out of
// time. The port of `decorate` in `crates/lumis-wasm-runtime/src/runtime.rs`.
function decorate(
  source: string,
  events: LumisHighlightEvent[],
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  options: {
    rainbowBrackets?: boolean;
    wordDiff?: boolean;
    matchLimit: number;
    budget: BudgetState;
    byteRanges: ByteRange[] | undefined;
  },
): LumisHighlightEvent[] | undefined {
  const { budget, byteRanges } = options;
  let decorated = events;
  if (options.wordDiff && language.definition.id === DIFF_LANGUAGE) {
    decorated = applyDiffWords(source, decorated, language, maps, budget, byteRanges);
    if (budget.deadline?.passed()) return undefined;
  }
  if (options.rainbowBrackets) {
    decorated = applyRainbowBrackets(
      source,
      decorated,
      language,
      maps,
      options.matchLimit,
      budget,
      byteRanges,
    );
    if (budget.deadline?.expired) return undefined;
  }
  return decorated;
}

// Changed words parse the diff a second time, inside the budget like rainbow
// brackets. Lines are taken wherever the grammar put them: only a whole
// `diff --git` block nests them in `changes`, and a `diff -u` hunk or a quoted
// snippet leaves them at the top level.
function applyDiffWords(
  source: string,
  events: LumisHighlightEvent[],
  language: WasmLoadedLanguage,
  maps: SourceMaps,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
): LumisHighlightEvent[] {
  const progressCallback = budget.deadline ? () => budget.deadline?.passed() ?? false : undefined;
  const tree = parseWithin(language, source, budget, undefined, progressCallback);
  if (!tree) return events;

  try {
    const lines: DiffLine[] = [];
    // A `\ No newline at end of file` marker is a `special` line between the
    // lines it annotates, so rows skip it, as `changed_lines` does in Rust.
    let markers = 0;
    for (const node of tree.rootNode.descendantsOfType(["deletion", "addition", "special"])) {
      if (node.type === "special") {
        markers += 1;
        continue;
      }
      // The marker is one ASCII byte: `-`, `+`, `<` or `>`.
      lines.push({
        kind: node.type === "deletion" ? "removed" : "added",
        row: node.startPosition.row - markers,
        startByte: nodeStartByte(node, maps) + 1,
        endByte: nodeEndByte(node, maps),
      });
    }
    const stop = (): boolean => budget.deadline?.passed() ?? false;
    const ranges = diffWordRanges(maps.sourceBytes, lines, stop);
    return ranges
      ? composeDiffWordDecorations(events, startingInside(byteRanges, ranges), maps)
      : events;
  } finally {
    tree.delete();
  }
}

interface LayerState extends HighlightLayer {
  captureIndex: number;
  removedMatches: Uint8Array;
  scopeStack: LocalScope[];
  highlightEndStack: number[];
}

interface Boundary {
  offset: number;
  isStart: boolean;
}

interface QueuedLayer {
  layer: LayerState;
  boundary: Boundary;
  order: number;
}

function takeCapture(layer: LayerState): LayerQueryCapture | undefined {
  const capture = peekCapture(layer);
  if (capture) layer.captureIndex += 1;
  return capture;
}

// Walks the locals captures on one node, recording scopes and definitions, and
// returns the capture the highlight patterns should see. Returns undefined when
// the node's captures run out before leaving the locals patterns.
function consumeLocalCaptures(
  layer: LayerState,
  initialCapture: LayerQueryCapture,
  maps: SourceMaps,
):
  | { capture: LayerQueryCapture; definitionTarget?: LocalDef; referenceHighlight?: string }
  | undefined {
  let capture = initialCapture;
  let definitionTarget: LocalDef | undefined;
  let referenceHighlight: string | undefined;

  while (capture.patternIndex < layer.language.config.localsPatternEnd) {
    const applied = applyLocalCapture(layer, capture, maps, definitionTarget != null);
    definitionTarget = applied.definitionTarget ?? definitionTarget;
    referenceHighlight = applied.referenceHighlight ?? referenceHighlight;

    const next = peekCapture(layer);
    if (!next || next.nodeId !== capture.nodeId) return undefined;
    capture = takeCapture(layer)!;
  }

  return { capture, definitionTarget, referenceHighlight };
}

// A scope opens, a definition is recorded, or a reference resolves against the
// definitions already in scope. A reference is only resolved before this node
// has produced a definition of its own.
function applyLocalCapture(
  layer: LayerState,
  capture: LayerQueryCapture,
  maps: SourceMaps,
  hasDefinition: boolean,
): { definitionTarget?: LocalDef; referenceHighlight?: string } {
  const metadata = layer.language.config.captureMetadata[capture.name];

  if (metadata?.isLocalScope) {
    pushLocalScope(layer, capture);
  } else if (metadata?.isLocalDefinition) {
    return { definitionTarget: pushLocalDefinition(layer, capture, maps) };
  } else if (metadata?.isLocalReference && !hasDefinition) {
    return { referenceHighlight: findReferenceHighlight(layer, capture, maps) };
  }

  return {};
}

// The last capture on the node that resolves to a highlight wins it.
function chooseHighlightCapture(
  layer: LayerState,
  initialCapture: LayerQueryCapture,
  isLocal: boolean,
): LayerQueryCapture {
  let capture = initialCapture;

  while (true) {
    const next = peekCapture(layer);
    if (!next || next.nodeId !== capture.nodeId) break;

    const following = takeCapture(layer)!;
    if (isLocal && layer.language.config.nonLocalVariablePatterns[following.patternIndex]) {
      continue;
    }

    // A capture with no recognized highlight does not win the node.
    // nvim-treesitter marks helper captures `@_name`, and Neovim skips them
    // because they resolve to no highlight group. Letting one win here would
    // blank the node and discard its match's other captures with it.
    if (!layer.language.config.captureMetadata[following.name]?.highlightScope) continue;

    layer.removedMatches[capture.matchIndex] = 1;
    capture = following;
  }

  return capture;
}

function consumeNextHighlight(
  layer: LayerState,
  lastRange: { startByte: number; endByte: number; depth: number } | undefined,
  maps: SourceMaps,
): HighlightCapture | undefined {
  let capture = takeCapture(layer);
  if (!capture) return undefined;

  while (layer.scopeStack.length > 1 && capture.startByte > layer.scopeStack.at(-1)!.endByte) {
    layer.scopeStack.pop();
  }

  const localCaptures = consumeLocalCaptures(layer, capture, maps);
  if (!localCaptures) return undefined;
  ({ capture } = localCaptures);
  const { definitionTarget, referenceHighlight } = localCaptures;

  if (shadowedByShallowerLayer(capture, layer, lastRange)) return undefined;

  capture = chooseHighlightCapture(layer, capture, Boolean(definitionTarget ?? referenceHighlight));

  // A MISSING node is synthesised by error recovery, spans no bytes, and so can
  // only ever produce an empty span. Skip it: this runtime and the Rust one do
  // not recover identically — given `write!(x, "y")`, the injected macro body
  // parses to a `MISSING ";"` here and to an `ERROR` there — and highlighting
  // the artefact would leak that disagreement into output the two are required
  // to render identically.
  if (capture.isMissing) return undefined;

  return highlightCapture(layer, capture, definitionTarget, referenceHighlight);
}

// A reference takes the highlight of the definition it resolved to; anything
// else takes its capture's own. A definition also records its highlight, so the
// references that follow it can find one.
function highlightCapture(
  layer: LayerState,
  capture: LayerQueryCapture,
  definitionTarget: LocalDef | undefined,
  referenceHighlight: string | undefined,
): HighlightCapture | undefined {
  const scope = layer.language.config.captureMetadata[capture.name]?.highlightScope;
  if (definitionTarget) {
    definitionTarget.highlight = scope;
  }

  const effectiveScope = referenceHighlight ?? scope;
  if (!effectiveScope) return undefined;

  return {
    startByte: capture.startByte,
    endByte: capture.endByte,
    scope: effectiveScope,
    language: layer.language.definition.id,
  };
}

// The same span already highlighted by a layer closer to the surface.
function shadowedByShallowerLayer(
  capture: LayerQueryCapture,
  layer: LayerState,
  lastRange: { startByte: number; endByte: number; depth: number } | undefined,
): boolean {
  return (
    lastRange != null &&
    capture.startByte === lastRange.startByte &&
    capture.endByte === lastRange.endByte &&
    layer.depth < lastRange.depth
  );
}

// `local.scope-inherits` defaults to true when the property is absent.
function pushLocalScope(layer: LayerState, capture: LayerQueryCapture): void {
  const inheritsValue = capture.setProperties?.["local.scope-inherits"];
  layer.scopeStack.push({
    inherits: inheritsValue == null || inheritsValue === "true",
    endByte: capture.endByte,
    localDefs: [],
  });
}

function pushLocalDefinition(
  layer: LayerState,
  capture: LayerQueryCapture,
  maps: SourceMaps,
): LocalDef {
  const definition: LocalDef = {
    name: decoder.decode(maps.sourceBytes.subarray(capture.startByte, capture.endByte)),
    valueEndByte: layer.localDefinitionValueEnds[capture.matchIndex]!,
  };
  layer.scopeStack.at(-1)!.localDefs.push(definition);
  return definition;
}

// Whichever comes first: the next capture that opens, or the innermost
// highlight that closes.
function nextBoundary(layer: LayerState): Boundary | undefined {
  const nextStart = peekCapture(layer)?.startByte;
  const nextEnd = layer.highlightEndStack.at(-1);

  if (nextStart != null && nextEnd != null) {
    return nextStart < nextEnd
      ? { offset: nextStart, isStart: true }
      : { offset: nextEnd, isStart: false };
  }
  if (nextStart != null) return { offset: nextStart, isStart: true };
  if (nextEnd != null) return { offset: nextEnd, isStart: false };
  return undefined;
}

// The highlight of the nearest enclosing definition of the same name, searching
// outward until a scope that does not inherit.
function findReferenceHighlight(
  layer: LayerState,
  capture: LayerQueryCapture,
  maps: SourceMaps,
): string | undefined {
  const name = decoder.decode(maps.sourceBytes.subarray(capture.startByte, capture.endByte));

  for (let scopeIndex = layer.scopeStack.length - 1; scopeIndex >= 0; scopeIndex -= 1) {
    const scope = layer.scopeStack[scopeIndex]!;
    for (let defIndex = scope.localDefs.length - 1; defIndex >= 0; defIndex -= 1) {
      const definition = scope.localDefs[defIndex]!;
      if (definition.name === name && capture.startByte >= definition.valueEndByte) {
        return definition.highlight;
      }
    }
    if (!scope.inherits) break;
  }
  return undefined;
}

function peekCapture(layer: LayerState): LayerQueryCapture | undefined {
  while (layer.captureIndex < layer.captures.length) {
    const capture = layer.captures[layer.captureIndex]!;
    if (layer.removedMatches[capture.matchIndex] !== 0) {
      layer.captureIndex += 1;
      continue;
    }
    return capture;
  }
  return undefined;
}

// At one offset, ends come before starts, then deeper layers before shallower
// ones, then the layer collected first.
function precedes(candidate: QueuedLayer, current: QueuedLayer): boolean {
  if (candidate.boundary.offset !== current.boundary.offset) {
    return candidate.boundary.offset < current.boundary.offset;
  }
  if (candidate.boundary.isStart !== current.boundary.isStart) {
    return !candidate.boundary.isStart;
  }
  if (candidate.layer.depth !== current.layer.depth) {
    return candidate.layer.depth > current.layer.depth;
  }
  return candidate.order < current.order;
}

/**
 * The layers that have a boundary left, sorted so the next one is in front.
 *
 * The port of `sort_layers` in
 * `crates/lumis-wasm-runtime/src/tree_sitter_highlight.rs`. Only the front layer
 * moves between two calls of `next`, so only its place has to be found again. A
 * document can hold thousands of injected layers, and looking at each of them at
 * every boundary makes the time grow with the square of their number.
 */
class LayerQueue {
  private readonly queue: QueuedLayer[] = [];
  private front = 0;

  constructor(layers: LayerState[]) {
    for (const [order, layer] of layers.entries()) {
      const boundary = nextBoundary(layer);
      if (boundary) this.queue.push({ layer, boundary, order });
    }
    this.queue.sort((a, b) => (precedes(a, b) ? -1 : 1));
  }

  next(): QueuedLayer | undefined {
    const moved = this.queue[this.front];
    if (!moved) return undefined;

    const boundary = nextBoundary(moved.layer);
    if (!boundary) {
      this.front += 1;
      return this.queue[this.front];
    }
    moved.boundary = boundary;

    let index = this.front;
    for (;;) {
      const following = this.queue[index + 1];
      if (!following || !precedes(following, moved)) break;
      this.queue[index] = following;
      index += 1;
    }
    this.queue[index] = moved;
    return this.queue[this.front];
  }
}

/**
 * Collects a highlight event stream that carries no scope it is about to
 * reopen and no source range it is about to continue.
 *
 * The port of `Coalescing` in `crates/lumis-core/src/events.rs`, which is the
 * reference implementation. Tree-sitter emits one start/source/end triple per
 * capture, so a run of neighbouring tokens sharing a scope arrives as that
 * triple repeated and every formatter writes one element per token. Closing a
 * scope only to reopen the identical one renders the same way as leaving it
 * open, so the pair is dropped and the token text merges into the run already
 * inside it.
 */
class Coalescing {
  private readonly events: HighlightEvent[] = [];
  private readonly open: number[] = [];
  private reopenable: number | undefined;

  start(scope: string, language: string): void {
    const index = this.reopenable;
    this.reopenable = undefined;
    if (index !== undefined) {
      const event = this.events[index];
      if (event?.type === "start" && event.scope === scope && event.language === language) {
        this.events.pop();
        this.open.push(index);
        return;
      }
    }

    this.open.push(this.events.length);
    this.events.push({ type: "start", scope, language });
  }

  end(): void {
    this.reopenable = this.open.pop();
    this.events.push({ type: "end" });
  }

  source(start: number, end: number): void {
    this.reopenable = undefined;
    const previous = this.events.at(-1);
    if (previous?.type === "source" && previous.end === start) {
      previous.end = end;
      return;
    }

    this.events.push({ type: "source", start, end });
  }

  finish(): HighlightEvent[] {
    return this.events;
  }
}

interface OpenHighlight {
  capture: HighlightCapture;
  layer: LayerState;
  written: boolean;
}

/**
 * Closes the innermost open span of the layer that ended one, and the spans
 * other layers opened inside it, which stay open for `reopen` to write again.
 *
 * The port of `NestedHighlights` in
 * `crates/lumis-wasm-runtime/src/tree_sitter_highlight.rs`. A span from another
 * layer can open inside a layer's span and still be open when it ends, as an
 * injected node does when it covers the `+`/`-` markers of a diff hunk. Closing
 * the span opened last would then close the wrong one.
 */
function closeLayerSpan(open: OpenHighlight[], layer: LayerState, events: Coalescing): void {
  let index = open.length - 1;
  for (let candidate = index; candidate >= 0; candidate -= 1) {
    if (open[candidate]!.layer === layer) {
      index = candidate;
      break;
    }
  }
  suspend(open, index, events);
  open.splice(index, 1);
}

// Closes the open spans from `index` on, for `reopen` to write again.
function suspend(open: OpenHighlight[], index: number, events: Coalescing): void {
  for (const highlight of open.slice(index)) {
    if (highlight.written) {
      highlight.written = false;
      events.end();
    }
  }
}

// Writes the spans `closeLayerSpan` closed and left open, before the next text
// or start. One that ended before then is never written again.
function reopen(open: OpenHighlight[], events: Coalescing): void {
  for (const highlight of open) {
    if (!highlight.written) {
      highlight.written = true;
      events.start(highlight.capture.scope, highlight.capture.language);
    }
  }
}

function buildNestedEvents(
  inputLayers: HighlightLayer[],
  maps: SourceMaps,
  budget: BudgetState,
  byteRanges: ByteRange[] | undefined,
): HighlightEvent[] | undefined {
  const events = new Coalescing();

  const layers: LayerState[] = inputLayers.map((layer) => ({
    ...layer,
    captureIndex: 0,
    removedMatches: new Uint8Array(layer.localDefinitionValueEnds.length),
    scopeStack: [
      {
        inherits: false,
        endByte: Number.POSITIVE_INFINITY,
        localDefs: [],
      },
    ],
    highlightEndStack: [],
  }));
  const open: OpenHighlight[] = [];
  let cursor = 0;
  let lastHighlightRange: { startByte: number; endByte: number; depth: number } | undefined;

  // Splits the source where the byte ranges start and end, with the open spans
  // around the parts inside them only.
  function emitSource(endByte: number): void {
    while (cursor < endByte) {
      const range = byteRanges && rangeAfter(byteRanges, cursor);
      const inside = covers(byteRanges, cursor, cursor);
      const until = Math.min((inside ? range?.endByte : range?.startByte) ?? endByte, endByte);
      if (inside) reopen(open, events);
      else suspend(open, 0, events);
      events.source(cursor, until);
      cursor = until;
    }
  }

  const queue = new LayerQueue(layers);
  for (let step = 1; ; step += 1) {
    if (step % DEADLINE_CHECK_INTERVAL === 0 && budget.deadline?.passed()) return undefined;

    const next = queue.next();
    if (!next) break;
    const { layer, boundary } = next;

    if (!boundary.isStart) {
      layer.highlightEndStack.pop();
      emitSource(boundary.offset);
      closeLayerSpan(open, layer, events);
      continue;
    }

    const capture = consumeNextHighlight(layer, lastHighlightRange, maps);
    if (!capture) continue;

    emitSource(capture.startByte);
    const written = covers(byteRanges, cursor, cursor);
    if (written) {
      reopen(open, events);
      events.start(capture.scope, capture.language);
    }
    open.push({ capture, layer, written });
    layer.highlightEndStack.push(capture.endByte);
    lastHighlightRange = {
      startByte: capture.startByte,
      endByte: capture.endByte,
      depth: layer.depth,
    };
  }

  emitSource(maps.sourceUtf8ByteLength);

  return events.finish();
}
