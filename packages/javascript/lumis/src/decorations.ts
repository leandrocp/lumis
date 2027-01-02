import { composeAnnotationsInnermost } from "./annotations.js";
import type { DiffWordRange } from "./diff-words.js";
import type { SourceIndex } from "./events.js";
import type {
  Annotation,
  Decoration,
  HighlightEvent,
  LineSpec,
  LumisHighlightEvent,
} from "./types.js";

/** Scope names through which built-in formatters cycle rainbow-bracket depths. */
export const RAINBOW_BRACKET_SCOPES = [
  "punctuation.bracket.rainbow.1",
  "punctuation.bracket.rainbow.2",
  "punctuation.bracket.rainbow.3",
  "punctuation.bracket.rainbow.4",
  "punctuation.bracket.rainbow.5",
  "punctuation.bracket.rainbow.6",
] as const;

/** The theme-compatible scope name for a zero-based rainbow-bracket depth. */
export function rainbowBracketScope(depth: number): string {
  const normalized = Number.isSafeInteger(depth) && depth >= 0 ? depth : 0;
  return RAINBOW_BRACKET_SCOPES[normalized % RAINBOW_BRACKET_SCOPES.length]!;
}

/** The side of a diff a changed word is on. */
export type DiffWordKind = Extract<Decoration, { type: "diffWord" }>["kind"];

/** The theme scope built-in formatters style a changed word with. */
export function diffWordScope(kind: DiffWordKind): string {
  return kind === "removed" ? "diff.minus.word" : "diff.plus.word";
}

/** The theme scope built-in formatters style a non-line decoration with. */
export function decorationScope(decoration: Exclude<Decoration, { type: "line" }>): string {
  return decoration.type === "diffWord"
    ? diffWordScope(decoration.kind)
    : rainbowBracketScope(decoration.depth);
}

/** One parsed bracket byte range before it is composed into the event stream. */
export interface RainbowRange {
  startByte: number;
  endByte: number;
  depth: number;
}

/** Compose real bracket depths into the stream as Lumis-owned decorations. */
export function composeRainbowDecorations(
  events: readonly LumisHighlightEvent[],
  ranges: readonly RainbowRange[],
  sourceIndex: SourceIndex,
): LumisHighlightEvent[] {
  return composeInnermostDecorations(
    events,
    ranges.map((range) => ({
      range: { type: "offset", start: range.startByte, end: range.endByte },
      data: { type: "rainbowBracket", depth: range.depth },
    })),
    sourceIndex,
  );
}

/** Compose a diff's changed words into the stream as Lumis-owned decorations. */
export function composeDiffWordDecorations(
  events: readonly LumisHighlightEvent[],
  ranges: readonly DiffWordRange[],
  sourceIndex: SourceIndex,
): LumisHighlightEvent[] {
  return composeInnermostDecorations(
    events,
    ranges.map((range) => ({
      range: { type: "offset", start: range.startByte, end: range.endByte },
      data: { type: "diffWord", kind: range.kind },
    })),
    sourceIndex,
  );
}

function composeInnermostDecorations(
  events: readonly LumisHighlightEvent[],
  annotations: readonly Annotation<Decoration>[],
  sourceIndex: SourceIndex,
): LumisHighlightEvent[] {
  if (annotations.length === 0) return [...events];

  const composed = composeAnnotationsInnermost(events, annotations, sourceIndex);
  const output: LumisHighlightEvent[] = [];

  for (const event of composed) {
    if (event.type === "annotationStart") {
      output.push({ type: "decorationStart", decoration: event.data });
    } else if (event.type === "annotationEnd") {
      output.push({ type: "decorationEnd" });
    } else {
      output.push(event);
    }
  }

  return output;
}

/**
 * The number of the last line of a composed stream.
 *
 * A gutter is padded to the widest number it will show, and a formatter only
 * knows that number once the lines are known. Composition numbered them
 * already, so this reads the answer off the stream rather than counting the
 * source a second time.
 *
 * The port of `last_line_number` in `crates/lumis-core/src/decorations.rs`.
 */
export function lastLineNumber<T>(events: readonly HighlightEvent<T>[]): number {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.type === "decorationStart" && event.decoration.type === "line") {
      return event.decoration.number;
    }
  }

  return 1;
}

/** Digits in the widest number a gutter showing up to `last` has to fit. */
export function gutterWidth(last: number): number {
  return String(Math.max(1, Math.trunc(last))).length;
}

/**
 * The lines a formatter was asked to highlight, resolved once.
 *
 * Ranges are clamped, sorted and merged, so testing lines in ascending order
 * walks them with a cursor rather than rescanning. Nothing here depends on how
 * many lines the document has, so a selection covering a billion lines costs
 * what one covering ten costs.
 *
 * The port of `LineSelection` in `crates/lumis-core/src/decorations.rs`.
 */
export class LineSelection {
  /** Merged, disjoint, ascending, 1-based and inclusive at both ends. */
  private readonly spans: Array<[number, number]>;
  private index = 0;

  constructor(lines: readonly LineSpec[] | undefined) {
    this.spans = lineSpans(lines ?? []);
  }

  get isEmpty(): boolean {
    return this.spans.length === 0;
  }

  /**
   * Whether `line` is selected.
   *
   * `line` must not go backwards between calls, which is how the composer
   * visits lines.
   */
  contains(line: number): boolean {
    while (this.index < this.spans.length && this.spans[this.index]![1] < line) {
      this.index += 1;
    }

    const span = this.spans[this.index];
    return span !== undefined && span[0] <= line && line <= span[1];
  }
}

/** The lines as merged, disjoint, ascending spans, 1-based and inclusive at both ends. */
export function lineSpans(lines: readonly LineSpec[]): Array<[number, number]> {
  const intervals = lines
    .map((line) => lineInterval(line))
    .filter((interval): interval is [number, number] => interval !== undefined)
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);

  const spans: Array<[number, number]> = [];
  for (const [start, end] of intervals) {
    const last = spans.at(-1);
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      spans.push([start, end]);
    }
  }
  return spans;
}

function lineInterval(line: LineSpec): [number, number] | undefined {
  if (typeof line === "number") {
    return Number.isInteger(line) && line >= 1 ? [line, line] : undefined;
  }

  // Line 0 does not exist, and a reversed range covers nothing.
  const start = Math.max(1, Math.ceil(line[0]));
  const end = Math.floor(line[1]);
  return start <= end ? [start, end] : undefined;
}

/** One layer held open across a line boundary. */
type OpenLayer<T> =
  | { type: "syntax"; event: Extract<HighlightEvent<T>, { type: "start" }> }
  | { type: "annotation"; event: Extract<HighlightEvent<T>, { type: "annotationStart" }> }
  | { type: "decoration"; event: Extract<HighlightEvent<T>, { type: "decorationStart" }> };

interface LineState {
  number: number;
  pending: boolean;
}

/**
 * Compose one line decoration per rendered line into `events`.
 *
 * Lines are the outermost layer, so every syntax scope and caller annotation
 * still open at a newline is closed before the line ends and reopened on the
 * next one only when another source or opening event needs them. Layers that
 * end immediately after the newline stay closed. That is why a formatter can
 * write the stream straight out instead of assembling lines and wrapping them
 * afterwards.
 *
 * The returned stream always holds at least one line: an empty document is one
 * empty line, the same line a caller sees numbered `1`.
 *
 * The port of `compose_line_decorations` in
 * `crates/lumis-core/src/decorations.rs`; `test/decoration-composition.test.ts`
 * holds the two to the same answers.
 */
export function composeLineDecorations<T>(
  sourceBytes: Uint8Array,
  events: readonly HighlightEvent<T>[],
  selection: LineSelection,
): HighlightEvent<T>[] {
  const output: HighlightEvent<T>[] = [];
  const layers: OpenLayer<T>[] = [];
  const line: LineState = { number: 1, pending: false };

  output.push(lineStart(line.number, selection));

  for (const event of events) {
    applyEvent(output, sourceBytes, event, layers, line, selection);
  }

  // An unbalanced input stream would otherwise leave a scope open past the last
  // line, which no formatter can close.
  if (!line.pending) closeLayers(output, layers);
  output.push({ type: "decorationEnd" });

  return output;
}

/** Copy one event through, updating the current line. */
function applyEvent<T>(
  output: HighlightEvent<T>[],
  sourceBytes: Uint8Array,
  event: HighlightEvent<T>,
  layers: OpenLayer<T>[],
  line: LineState,
  selection: LineSelection,
): void {
  switch (event.type) {
    case "start":
      reopenPendingLayers(output, layers, line);
      output.push(event);
      layers.push({ type: "syntax", event });
      return;
    case "end":
      closeLayer(output, layers, "syntax", event, line.pending);
      return;
    case "annotationStart":
      reopenPendingLayers(output, layers, line);
      output.push(event);
      layers.push({ type: "annotation", event });
      return;
    case "annotationEnd":
      closeLayer(output, layers, "annotation", event, line.pending);
      return;
    case "source":
      reopenPendingLayers(output, layers, line);
      splitSource(output, sourceBytes, event, layers, line, selection);
      return;
    case "decorationStart":
      // A stream that already carries lines is re-composed, not nested.
      if (event.decoration.type === "line") return;
      reopenPendingLayers(output, layers, line);
      output.push(event);
      layers.push({ type: "decoration", event });
      return;
    case "decorationEnd":
      closeLayer(output, layers, "decoration", event, line.pending);
  }
}

/** Close the innermost layer, when it is the kind `event` closes. */
function closeLayer<T>(
  output: HighlightEvent<T>[],
  layers: OpenLayer<T>[],
  kind: OpenLayer<T>["type"],
  event: HighlightEvent<T>,
  pending: boolean,
): void {
  if (layers.at(-1)?.type === kind) {
    layers.pop();
    if (!pending) output.push(event);
  }
}

function lineStart<T>(line: number, selection: LineSelection): HighlightEvent<T> {
  const decoration: Decoration = {
    type: "line",
    number: line,
    highlighted: selection.contains(line),
  };
  return { type: "decorationStart", decoration };
}

function closeLayers<T>(output: HighlightEvent<T>[], layers: readonly OpenLayer<T>[]): void {
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]!;
    output.push(
      layer.type === "syntax"
        ? { type: "end" }
        : layer.type === "decoration"
          ? { type: "decorationEnd" }
          : { type: "annotationEnd" },
    );
  }
}

function reopenLayers<T>(output: HighlightEvent<T>[], layers: readonly OpenLayer<T>[]): void {
  for (const layer of layers) {
    output.push(layer.event);
  }
}

function reopenPendingLayers<T>(
  output: HighlightEvent<T>[],
  layers: readonly OpenLayer<T>[],
  line: LineState,
): void {
  if (line.pending) {
    reopenLayers(output, layers);
    line.pending = false;
  }
}

const NEWLINE = 0x0a;

/**
 * Emit a source event, ending a line at every newline it contains.
 *
 * The newline stays inside the line it ends, so concatenating the source events
 * of the composed stream still reproduces the source exactly.
 */
function splitSource<T>(
  output: HighlightEvent<T>[],
  sourceBytes: Uint8Array,
  event: { start: number; end: number },
  layers: readonly OpenLayer<T>[],
  line: LineState,
  selection: LineSelection,
): void {
  let cursor = Math.min(event.start, sourceBytes.length);
  const end = Math.max(Math.min(event.end, sourceBytes.length), cursor);

  while (cursor < end) {
    const newline = sourceBytes.indexOf(NEWLINE, cursor);
    if (newline === -1 || newline >= end) break;

    output.push({ type: "source", start: cursor, end: newline + 1 });
    closeLayers(output, layers);
    output.push({ type: "decorationEnd" });

    line.number += 1;
    output.push(lineStart(line.number, selection));

    cursor = newline + 1;
    if (cursor === end) {
      line.pending = true;
      return;
    }
    reopenLayers(output, layers);
  }

  if (cursor < end) {
    output.push({ type: "source", start: cursor, end });
  }
}
