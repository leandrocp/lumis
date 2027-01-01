import { highlight } from "@lumis-sh/lumis";
import type { Annotation, Budget, HighlightEvent, Position } from "@lumis-sh/lumis";
import type { Formatter } from "@lumis-sh/lumis/formatters";
import { renderLinesFromEvents } from "@lumis-sh/lumis/formatters/html";
import { get, guess, load, loaded } from "@lumis-sh/lumis/languages";
import type { WordKind } from "./changed-words.js";
import { splitLines } from "./hunks.js";
import type { FileContents } from "./types.js";

/** Starts the class of every token. The rest is the scope, as in Lumis's `l-` classes. */
const TOKEN_CLASS = "lumis-diffs-t-";

export function tokenClass(scope: string): string {
  return `${TOKEN_CLASS}${scope.replaceAll(".", "-")}`;
}

function languageOf(file: FileContents): string {
  return guess(file.lang ?? file.name, file.contents);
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

/** Lines of HTML, and whether the time limit left them without colors. */
export interface HighlightedLines {
  lines: string[];
  isTimedOut: boolean;
}

/**
 * Highlights a whole file and returns the HTML of each line, without its line
 * ending. A token that spans lines is closed at the end of each one and opened
 * again on the next, so every line stands alone. Each range in `words` gets a
 * span with the class of Lumis's changed words.
 */
export async function highlightLines(
  file: FileContents,
  budget: Budget = {},
  words: readonly Annotation<WordKind>[] = [],
): Promise<HighlightedLines> {
  await loadParsers([file]);

  let lines: string[] = [];
  let isTimedOut = false;
  const formatter: Formatter<WordKind> = {
    language: languageOf(file),
    render(source, events, exhausted) {
      isTimedOut = exhausted === "time";
      lines = renderLinesFromEvents(
        source,
        events.map((event) => wordEvent(event)),
        (scope) => `class="${tokenClass(scope)}"`,
      );
      return "";
    },
  };
  await highlight(file.contents, formatter, { annotations: words, budget });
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
  words: readonly Annotation<WordKind>[],
): Promise<HighlightedLines> {
  const lang = languageOf(file);
  const lines = splitLines(file.contents);
  const html: HighlightedLines = { lines: [], isTimedOut: false };
  let end = 0;
  for (const count of counts) {
    const start = end;
    end += count;
    const contents = lines.slice(start, end).join("");
    const hunkWords = words.flatMap((word) => moveWord(word, start, count));
    if (count === 0) continue;
    const hunk = await highlightLines({ ...file, contents, lang }, budget, hunkWords);
    html.lines.push(...hunk.lines);
    html.isTimedOut ||= hunk.isTimedOut;
  }
  return html;
}

/** A word counted from the first line of its hunk, or nothing when it is in another hunk. */
function moveWord(
  { range, data }: Annotation<WordKind>,
  start: number,
  count: number,
): Annotation<WordKind>[] {
  if (range.type !== "position") return [];
  if (range.start.line < start || range.start.line >= start + count) return [];
  const move = ({ line, column }: Position): Position => ({ line: line - start, column });
  return [{ range: { ...range, start: move(range.start), end: move(range.end) }, data }];
}

/** Lumis renders its own word marks and skips annotations, so each one becomes a word mark. */
function wordEvent(event: HighlightEvent<WordKind>): HighlightEvent {
  if (event.type === "annotationStart") {
    return { type: "decorationStart", decoration: { type: "diffWord", kind: event.data } };
  }
  return event.type === "annotationEnd" ? { type: "decorationEnd" } : event;
}
