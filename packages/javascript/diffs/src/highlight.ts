import { highlight } from "@lumis-sh/lumis";
import type { Annotation, HighlightEvent } from "@lumis-sh/lumis";
import type { Formatter } from "@lumis-sh/lumis/formatters";
import { renderLinesFromEvents } from "@lumis-sh/lumis/formatters/html";
import { get, guess, load, loaded } from "@lumis-sh/lumis/languages";
import type { WordKind } from "./changed-words.js";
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

/**
 * Highlights a whole file and returns the HTML of each line, without its line
 * ending. A token that spans lines is closed at the end of each one and opened
 * again on the next, so every line stands alone. Each range in `words` gets a
 * span with the class of Lumis's changed words.
 */
export async function highlightLines(
  file: FileContents,
  words: readonly Annotation<WordKind>[] = [],
): Promise<string[]> {
  await loadParsers([file]);

  let lines: string[] = [];
  const formatter: Formatter<WordKind> = {
    language: languageOf(file),
    render(source, events) {
      lines = renderLinesFromEvents(
        source,
        events.map((event) => wordEvent(event)),
        (scope) => `class="${tokenClass(scope)}"`,
      );
      return "";
    },
  };
  await highlight(file.contents, formatter, { annotations: words });
  return lines;
}

/** Lumis renders its own word marks and skips annotations, so each one becomes a word mark. */
function wordEvent(event: HighlightEvent<WordKind>): HighlightEvent {
  if (event.type === "annotationStart") {
    return { type: "decorationStart", decoration: { type: "diffWord", kind: event.data } };
  }
  return event.type === "annotationEnd" ? { type: "decorationEnd" } : event;
}
