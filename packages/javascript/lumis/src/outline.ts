import type { Language, Query as TreeSitterQuery, QueryMatch } from "web-tree-sitter";
import { buildUtf8OffsetMap, deadlineIn, parseWithin, type BudgetState } from "./events.js";
import {
  DEFAULT_MATCH_LIMIT,
  DEFAULT_TIME_LIMIT,
  type CompiledOutlineConfig,
  type Definition,
  type DefinitionKind,
  type WasmLoadedLanguage,
} from "./types.js";

/** Why a source has no outline. */
export type OutlineErrorCode = "no-query" | "parse-failed" | "time-limit" | "match-limit";

const MESSAGES: Readonly<Record<OutlineErrorCode, (language: string) => string>> = {
  "no-query": (language) => `no outline query for language '${language}'`,
  "parse-failed": (language) => `parser returned no tree for language '${language}'`,
  "time-limit": () => "outline ran out of its time limit",
  "match-limit": () => "outline ran out of its match limit",
};

/**
 * Thrown by `outline` when it has no outline to return, rather than returning
 * one with definitions missing.
 */
export class OutlineError extends Error {
  override readonly name = "OutlineError";
  /**
   * - `"no-query"`: Lumis has no outline query for this language, or the
   *   installed `@lumis-sh/queries` predates it.
   * - `"parse-failed"`: the parser failed without running out of time.
   * - `"time-limit"`: the source took longer than 5 seconds.
   * - `"match-limit"`: the source kept too many query matches in progress.
   */
  readonly code: OutlineErrorCode;

  constructor(code: OutlineErrorCode, language: string, options?: ErrorOptions) {
    super(MESSAGES[code](language), options);
    this.code = code;
  }
}

const KINDS: ReadonlySet<string> = new Set<DefinitionKind>([
  "class",
  "constant",
  "enum",
  "function",
  "impl",
  "interface",
  "method",
  "module",
  "struct",
  "type",
  "variable",
]);

function isDefinitionKind(kind: string): kind is DefinitionKind {
  return KINDS.has(kind);
}

const DEFINITION_CAPTURE = "definition.";

/**
 * The compiled outline query, or nothing when the parser rejects it, which
 * counts as having no query. A kind this runtime does not know is `"unknown"`,
 * because the installed `@lumis-sh/queries` can be newer than this package.
 *
 * @internal
 */
export function compileOutlineConfig(
  language: Language,
  QueryCtor: typeof TreeSitterQuery,
  source: string,
): CompiledOutlineConfig | undefined {
  let query: TreeSitterQuery;
  try {
    query = new QueryCtor(language, source);
  } catch {
    return undefined;
  }

  const kinds = new Map<string, DefinitionKind>();
  for (const capture of query.captureNames) {
    if (!capture.startsWith(DEFINITION_CAPTURE)) continue;
    const kind = capture.slice(DEFINITION_CAPTURE.length);
    kinds.set(capture, isDefinitionKind(kind) ? kind : "unknown");
  }
  return { query, kinds };
}

interface FoundDefinition extends Definition {
  pattern: number;
}

/** The definition `match` found, when it captured a whole one and its name. */
function definitionOf(
  match: QueryMatch,
  kinds: ReadonlyMap<string, DefinitionKind>,
  source: string,
  utf8Offsets: readonly number[],
): FoundDefinition | undefined {
  const parts = match.captures.filter((capture) => kinds.has(capture.name));
  const first = parts[0]?.node;
  const last = parts.at(-1);
  const kind = last && kinds.get(last.name);
  const name = match.captures.findLast((capture) => capture.name === "name")?.node;
  if (!first || !last || !kind || !name) return undefined;

  return {
    name: source.slice(name.startIndex, name.endIndex),
    nameRange: { start: utf8Offsets[name.startIndex]!, end: utf8Offsets[name.endIndex]! },
    kind,
    range: { start: utf8Offsets[first.startIndex]!, end: utf8Offsets[last.node.endIndex]! },
    lines: [first.startPosition.row + 1, last.node.endPosition.row + 1],
    hasError: parts.some(({ node }) => node.hasError),
    pattern: match.patternIndex,
  };
}

const width = ({ range }: Definition): number => range.end - range.start;

/** Whether `next` replaces `kept`, the definition already found for the same name. */
function outranks(next: FoundDefinition, kept: FoundDefinition): boolean {
  const wider = width(next) - width(kept);
  return wider > 0 || (wider === 0 && next.pattern < kept.pattern);
}

/** Order `found` and point each definition at the innermost one around it. */
function nest(found: FoundDefinition[]): Definition[] {
  found.sort((a, b) => a.range.start - b.range.start || b.range.end - a.range.end);
  const open: number[] = [];
  return found.map(({ pattern: _pattern, ...definition }, index) => {
    while (open.length > 0 && found[open.at(-1)!]!.range.end < definition.range.end) open.pop();
    const parent = open.at(-1);
    open.push(index);
    return parent === undefined ? definition : { ...definition, parent };
  });
}

/** One definition for each name the matches captured, in no particular order. */
function collect(
  matches: readonly QueryMatch[],
  kinds: ReadonlyMap<string, DefinitionKind>,
  source: string,
): FoundDefinition[] {
  const utf8Offsets = buildUtf8OffsetMap(source);
  const byName = new Map<number, FoundDefinition>();
  const ignored = new Set<number>();
  for (const match of matches) {
    const ignore = match.captures.find(({ name }) => name === "ignore");
    if (ignore) ignored.add(utf8Offsets[ignore.node.startIndex]!);

    const found = definitionOf(match, kinds, source, utf8Offsets);
    if (!found) continue;
    const nameStart = found.nameRange.start;
    const kept = byName.get(nameStart);
    if (!kept || outranks(found, kept)) byName.set(nameStart, found);
  }
  for (const nameStart of ignored) byName.delete(nameStart);
  return [...byName.values()];
}

/**
 * The definitions in `source`, by the rules `lumis_wasm_runtime::outline`
 * documents. `fixtures/outline.json` pins the two to each other.
 *
 * @internal
 */
export function outlineWithin(
  source: string,
  language: WasmLoadedLanguage,
  { query, kinds }: CompiledOutlineConfig,
): Definition[] {
  const id = language.definition.id;
  const deadline = deadlineIn(DEFAULT_TIME_LIMIT);
  const budget: BudgetState = { deadline, exceededMatchLimit: false };
  const progressCallback = () => deadline.passed();

  let tree;
  try {
    tree = parseWithin(language, source, budget, undefined, progressCallback);
  } catch (cause) {
    throw new OutlineError("parse-failed", id, { cause });
  }
  if (!tree) throw new OutlineError("time-limit", id);

  try {
    const limits = { matchLimit: DEFAULT_MATCH_LIMIT, progressCallback };
    const definitions = nest(collect(query.matches(tree.rootNode, limits), kinds, source));
    if (deadline.passed()) throw new OutlineError("time-limit", id);
    if (query.didExceedMatchLimit()) throw new OutlineError("match-limit", id);
    return definitions;
  } finally {
    tree.delete();
  }
}
