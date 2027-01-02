import { highlight } from "@lumis-sh/lumis";
import type { Annotation, Budget, HighlightEvent, Position } from "@lumis-sh/lumis";
import type { Formatter } from "@lumis-sh/lumis/formatters";
import { renderLinesFromEvents } from "@lumis-sh/lumis/formatters/html";
import { get, guess, guessFile, load, loaded } from "@lumis-sh/lumis/languages";
import type { WordKind } from "./changed-words.js";
import { findControls } from "./controls.js";
import type { Control } from "./controls.js";
import type { LineSpan } from "./definition-lines.js";
import { splitLines } from "./hunks.js";
import { tokenClass } from "./token-class.js";
import { findTokenOrder, hasRightToLeft } from "./token-order.js";
import type { FileContents } from "./types.js";

/** Id of the language of a file. `lang` can be an id, an alias or an extension, and a file name is none of them. */
export function languageOf({ name, contents, lang }: FileContents): string {
  return lang == null ? guessFile(name, contents) : guess(lang, contents);
}

/**
 * Loads the parsers `files` need, so one error names every package that is
 * missing. A file in no language Lumis knows needs none.
 */
export async function loadParsers(files: readonly FileContents[]): Promise<void> {
  const firstFiles = new Map<string, string>();
  for (const file of files) {
    const id = languageOf(file);
    if (!firstFiles.has(id)) firstFiles.set(id, file.name);
  }
  const wanted = [...firstFiles].flatMap(([id, name]) => {
    const packageName = get(id)?.packageName;
    return packageName == null ? [] : [{ id, name, packageName }];
  });

  try {
    await load(wanted.map(({ id }) => id));
  } catch (cause) {
    const ready = new Set(loaded());
    const missing = wanted
      .filter(({ id }) => !ready.has(id))
      .map(({ name, packageName }) => `\n  ${packageName} for ${name}`);
    throw new Error(`No parser for some files. Install or update:${missing.join("")}`, { cause });
  }
}

/** What to draw around some characters: a changed word, or a span with the caller's attributes. */
export type Mark = { type: "word"; kind: WordKind } | { type: "range"; attributes: string };

/** Starts the scope that stands for a range. No scope of a grammar has this character. */
const RANGE_SCOPE = "\0";

/** Lines of HTML, and whether the time limit left them without colors. */
export interface HighlightedLines {
  lines: string[];
  isTimedOut: boolean;
}

/**
 * Highlights a whole file and returns the HTML of each line, without its line
 * ending. A token that spans lines is closed at the end of each one and opened
 * again on the next, so every line stands alone. Each of `marks` gets a span,
 * which is split and nested like a token when it crosses tokens or lines. A character
 * that changes the order of the text around it gets one of its own.
 *
 * `shown` holds the lines that need their colors, counted from 1. The others can come
 * out without, which takes less time.
 */
export async function highlightLines(
  file: FileContents,
  budget: Budget = {},
  marks: readonly Annotation<Mark>[] = [],
  shown: readonly LineSpan[] | null = null,
): Promise<HighlightedLines> {
  await loadParsers([file]);

  const controls = findControls(file.contents);
  let lines: string[] = [];
  let isTimedOut = false;
  const formatter: Formatter<Mark> = {
    language: languageOf(file),
    render(source, events, exhausted) {
      isTimedOut = exhausted === "time";
      lines = renderLinesFromEvents(
        source,
        markControls(markEvents(source, events), controls),
        (scope) =>
          scope.startsWith(RANGE_SCOPE)
            ? scope.slice(RANGE_SCOPE.length)
            : `class="${tokenClass(scope)}"`,
      );
      return "";
    },
  };
  // The place of a word from right to left depends on the tokens of other lines too.
  const colored = shown == null || hasRightToLeft(file.contents) ? null : shown;
  await highlight(file.contents, formatter, {
    annotations: marks,
    budget,
    ...(colored == null ? {} : { lines: colored.map(([first, last]) => [first, last]) }),
  });
  return { lines, isTimedOut };
}

/**
 * Highlights each hunk of a patch on its own, for a file whose other lines are
 * unknown. `counts` holds the lines of `file` that each hunk shows, in order.
 */
export async function highlightHunks(
  file: FileContents,
  counts: readonly number[],
  budget: Budget,
  marks: readonly Annotation<Mark>[],
): Promise<HighlightedLines> {
  const lang = languageOf(file);
  const lines = splitLines(file.contents);
  const html: HighlightedLines = { lines: [], isTimedOut: false };
  let end = 0;
  for (const count of counts) {
    const start = end;
    end += count;
    const contents = lines.slice(start, end).join("");
    const hunkMarks = marks.flatMap((mark) => moveMark(mark, start, count));
    if (count === 0) continue;
    const hunk = await highlightLines({ ...file, contents, lang }, budget, hunkMarks);
    html.lines.push(...hunk.lines);
    html.isTimedOut ||= hunk.isTimedOut;
  }
  return html;
}

/** A mark counted from the first line of its hunk, or nothing when it is in another hunk. */
function moveMark(
  { range, data }: Annotation<Mark>,
  start: number,
  count: number,
): Annotation<Mark>[] {
  if (range.type !== "position") return [];
  if (range.start.line < start || range.start.line >= start + count) return [];
  const move = ({ line, column }: Position): Position => ({ line: line - start, column });
  return [{ range: { ...range, start: move(range.start), end: move(range.end) }, data }];
}

/**
 * Lumis renders its own word marks and scopes and skips annotations, so each
 * annotation becomes one of them. A token that a browser would draw in the wrong
 * place gets an attribute for the CSS.
 */
function markEvents(source: string, events: readonly HighlightEvent<Mark>[]): HighlightEvent[] {
  const order = findTokenOrder(source, events);
  const ends: HighlightEvent[] = [];
  return events.map((event, index): HighlightEvent => {
    const words = order.get(index);
    if (words != null && event.type === "start") {
      return rangeStart(`class="${tokenClass(event.scope)}" data-lumis-diffs-ltr="${words}"`);
    }
    if (event.type === "annotationEnd") return ends.pop() ?? { type: "end" };
    if (event.type !== "annotationStart") return event;
    const { data } = event;
    if (data.type === "word") {
      ends.push({ type: "decorationEnd" });
      return { type: "decorationStart", decoration: { type: "diffWord", kind: data.kind } };
    }
    ends.push({ type: "end" });
    return rangeStart(data.attributes);
  });
}

function rangeStart(attributes: string): HighlightEvent {
  return { type: "start", scope: `${RANGE_SCOPE}${attributes}`, language: "plaintext" };
}

/** Puts a span around each control character. It is inside of the token, which stays whole. */
function markControls(
  events: readonly HighlightEvent[],
  controls: readonly Control[],
): readonly HighlightEvent[] {
  if (controls.length === 0) return events;
  let index = 0;
  return events.flatMap((event) => {
    if (event.type !== "source") return [event];
    const parts: HighlightEvent[] = [];
    let { start } = event;
    for (
      let control = controls[index];
      control != null && control.start < event.end;
      control = controls[index]
    ) {
      index += 1;
      parts.push(
        { ...event, start, end: control.start },
        rangeStart(control.attributes),
        { ...event, start: control.start, end: control.end },
        { type: "end" },
      );
      start = control.end;
    }
    return [...parts, { ...event, start }];
  });
}
