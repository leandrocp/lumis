import type {
  Language,
  Node,
  Query as TreeSitterQuery,
  QueryMatch,
  Tree,
  TreeCursor,
} from "web-tree-sitter";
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

const captured = (match: QueryMatch, wanted: string): Node | undefined =>
  match.captures.find(({ name }) => name === wanted)?.node;

function containerOf(match: QueryMatch): Pick<Definition, "container"> {
  const container = captured(match, "container");
  return container ? { container: container.text } : {};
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
    ...containerOf(match),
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

/**
 * The row a node ends on. A Rust doc comment contains its line ending, which
 * does not put it on the next row.
 */
function lastRow({ startPosition, endPosition }: Node | TreeCursor): number {
  const endsARow = endPosition.column === 0 && endPosition.row > startPosition.row;
  return endsARow ? endPosition.row - 1 : endPosition.row;
}

/** A node with docs on the lines directly above it. Indexes are UTF-16, rows zero-based. */
interface DocumentedNode {
  startIndex: number;
  endIndex: number;
  row: number;
  firstDocRow: number;
}

interface DocRun {
  depth: number;
  firstRow: number;
  lastRow: number;
}

/** `run`, when `cursor` is at its next sibling with no line between the two. */
function directlyAbove(run: DocRun | undefined, cursor: TreeCursor): DocRun | undefined {
  if (!run || cursor.startPosition.row > run.lastRow + 1) return undefined;
  return run.depth === cursor.currentDepth ? run : undefined;
}

/** The run that ends with the doc at `cursor`: `above` continued, or a new one when the doc starts its line. */
function runTo(
  cursor: TreeCursor,
  above: DocRun | undefined,
  rowBefore: number,
): DocRun | undefined {
  const { row } = cursor.startPosition;
  if (!above && rowBefore >= row) return undefined;
  return {
    depth: cursor.currentDepth,
    firstRow: above?.firstRow ?? row,
    lastRow: lastRow(cursor),
  };
}

/**
 * Move to the next node, and into this one only when `doc` is in it. Returns
 * the row that the code before the next node ends on, or nothing at the end.
 */
function advance(cursor: TreeCursor, doc: Node | undefined, rowBefore: number): number | undefined {
  if (doc && doc.startIndex < cursor.endIndex && cursor.gotoFirstChild()) return rowBefore;
  const row = lastRow(cursor);
  while (!cursor.gotoNextSibling()) {
    if (!cursor.gotoParent()) return undefined;
  }
  return row;
}

/** The first of `docs`, at `next` or later, that is not before `index`. A doc can contain others. */
function firstFrom(docs: readonly Node[], next: number, index: number): number {
  let at = next;
  while ((docs[at]?.startIndex ?? index) < index) at += 1;
  return at;
}

/** The port of `documented_nodes` in `crates/lumis-wasm-runtime/src/outline.rs`. */
function documentedNodes(cursor: TreeCursor, docs: readonly Node[]): DocumentedNode[] {
  const documented: DocumentedNode[] = [];
  let next = 0;
  let run: DocRun | undefined;
  let rowBefore: number | undefined = -1;

  while (rowBefore !== undefined && (next < docs.length || run)) {
    const { row } = cursor.startPosition;
    const above = directlyAbove(run, cursor);
    run = undefined;
    if (cursor.nodeId === docs[next]?.id) {
      next = firstFrom(docs, next + 1, cursor.endIndex);
      run = runTo(cursor, above, rowBefore);
    } else if (above && above.firstRow < row) {
      const { startIndex, endIndex } = cursor;
      documented.push({ startIndex, endIndex, row, firstDocRow: above.firstRow });
    }
    rowBefore = advance(cursor, docs[next], rowBefore);
  }
  return documented;
}

/**
 * Give each definition the docs directly above it. Of several definitions that
 * start on one line, the first takes them.
 */
function document(
  definitions: readonly Definition[],
  documented: readonly DocumentedNode[],
  utf8Offsets: readonly number[],
): void {
  const byLine = new Map(documented.map((found) => [found.row + 1, found]));
  for (const definition of definitions) {
    const [line] = definition.lines;
    const { start } = definition.range;
    const found = byLine.get(line);
    if (!found) continue;
    if (utf8Offsets[found.startIndex]! <= start && start < utf8Offsets[found.endIndex]!) {
      definition.docLines = [found.firstDocRow + 1, line - 1];
      byLine.delete(line);
    }
  }
}

/** One definition for each name that `matches`, the query's over `tree`, captured, in source order. */
function collect(
  tree: Tree,
  matches: readonly QueryMatch[],
  kinds: ReadonlyMap<string, DefinitionKind>,
  source: string,
): Definition[] {
  const utf8Offsets = buildUtf8OffsetMap(source);
  const docs: Node[] = [];
  const byName = new Map<number, FoundDefinition>();
  const ignored = new Set<number>();
  for (const match of matches) {
    const ignore = captured(match, "ignore");
    if (ignore) ignored.add(utf8Offsets[ignore.startIndex]!);
    const doc = captured(match, "doc");
    if (doc) docs.push(doc);

    const found = definitionOf(match, kinds, source, utf8Offsets);
    if (!found) continue;
    const nameStart = found.nameRange.start;
    const kept = byName.get(nameStart);
    if (!kept || outranks(found, kept)) byName.set(nameStart, found);
  }
  for (const nameStart of ignored) byName.delete(nameStart);
  const definitions = nest([...byName.values()]);
  docs.sort((a, b) => a.startIndex - b.startIndex);
  const cursor = tree.walk();
  try {
    document(definitions, documentedNodes(cursor, docs), utf8Offsets);
  } finally {
    cursor.delete();
  }
  return definitions;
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
    const definitions = collect(tree, query.matches(tree.rootNode, limits), kinds, source);
    if (deadline.passed()) throw new OutlineError("time-limit", id);
    if (query.didExceedMatchLimit()) throw new OutlineError("match-limit", id);
    return definitions;
  } finally {
    tree.delete();
  }
}
