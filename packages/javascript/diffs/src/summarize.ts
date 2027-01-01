import type { AnnotationSide } from "./annotations.js";
import { languageOf, loadParsers } from "./highlight.js";
import { lacksLines, loadFiles, versionOf } from "./load-files.js";
import { visibleText } from "./controls.js";
import type { RenderDiffOptions } from "./render-diff.js";
import { OUTLINED_LANGUAGES, outlinesOf, pathText } from "./symbols.js";
import type { CodeSymbol, NoSymbolsReason, Outline } from "./symbols.js";
import type { ChangeTypes, FileDiffMetadata } from "./types.js";

/** Options for {@link summarize}, as `renderDiff` has them. */
export type SummarizeOptions = Pick<RenderDiffOptions, "loadDiffFiles" | "disableSymbols">;

/** Added and removed lines. */
export interface LineCounts {
  additions: number;
  deletions: number;
}

/** A definition with changed lines that are in no definition inside of it. */
export interface DefinitionSummary extends CodeSymbol, LineCounts {}

/** What a diff changes in one file. Every field is always there. */
export interface FileSummary extends LineCounts {
  name: string;
  /** Old path, or null when it is the same. */
  prevName: string | null;
  /** Id of the language. */
  language: string;
  status: ChangeTypes;
  /** In the order of the diff. */
  definitions: DefinitionSummary[];
  /**
   * The lines that `definitions` leaves out: those outside every definition, those in one with a
   * syntax error in or around it, and all lines of a version without symbols.
   */
  other: LineCounts;
  /** Why a version of the file has no symbols, or null. */
  noSymbols: NoSymbolsReason | null;
}

/** What a diff changes, as data that `JSON.stringify` keeps whole. */
export interface DiffSummary extends LineCounts {
  files: FileSummary[];
}

/**
 * Counts the changed lines of a diff by the definition that they are in.
 *
 * An added line counts for the innermost definition around it in the new file,
 * and a removed line for the one in the old file. A file from `parsePatch` needs
 * `loadDiffFiles` for that, as in `renderDiff`.
 *
 * Throws for a language that has symbols and whose parser package is not installed.
 *
 * ```ts
 * const summary = await summarize(parsePatch(patch), { loadDiffFiles })
 * const comment = summaryToMarkdown(summary)
 * ```
 */
export async function summarize(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  { loadDiffFiles, disableSymbols = false }: SummarizeOptions = {},
): Promise<DiffSummary> {
  const given = "hunks" in input ? [input] : input;
  const files = await loadFiles(given, loadDiffFiles ?? null);
  if (!disableSymbols) {
    await loadParsers(
      files
        .filter((file) => !lacksLines(file))
        .flatMap((file) => changedSides(file).map((side) => versionOf(file, side)))
        .filter((version) => OUTLINED_LANGUAGES.has(languageOf(version))),
    );
  }

  const summaries: FileSummary[] = [];
  for (const file of files) summaries.push(await summarizeFile(file, disableSymbols));
  return { ...total(summaries), files: summaries };
}

async function summarizeFile(
  file: FileDiffMetadata,
  disableSymbols: boolean,
): Promise<FileSummary> {
  const outlines = outlinesOf(file);
  const versions = new Map<AnnotationSide, Outline>();
  let noSymbols: NoSymbolsReason | null = null;
  for (const side of disableSymbols ? [] : changedSides(file)) {
    const version = await outlines(side);
    if (typeof version === "string") noSymbols = version;
    else versions.set(side, version);
  }
  const counts = countLines(file, versions);
  return {
    name: file.name,
    prevName: file.prevName ?? null,
    language: languageOf(
      versionOf(file, file.additionLines.length > 0 ? "additions" : "deletions"),
    ),
    status: file.type,
    ...total([...counts.definitions, counts.other]),
    ...counts,
    noSymbols,
  };
}

/** Counts each removed and added line for the definition that it is in. */
function countLines(
  { hunks }: FileDiffMetadata,
  outlines: ReadonlyMap<AnnotationSide, Outline>,
): Pick<FileSummary, "definitions" | "other"> {
  const definitions = new Map<string, DefinitionSummary>();
  const other: LineCounts = { additions: 0, deletions: 0 };
  const count = (side: AnnotationSide, line: number): void => {
    const definition = outlines.get(side)?.definitionAt(line);
    if (definition == null) {
      other[side] += 1;
      return;
    }
    // The old version and the new one each have their own list of definitions.
    const key = JSON.stringify(definition);
    const counts = definitions.get(key) ?? { ...definition, additions: 0, deletions: 0 };
    counts[side] += 1;
    definitions.set(key, counts);
  };

  for (const content of hunks.flatMap(({ hunkContent }) => hunkContent)) {
    if (content.type === "context") continue;
    const { deletions, deletionLineIndex, additions, additionLineIndex } = content;
    for (let line = 1; line <= deletions; line++) count("deletions", deletionLineIndex + line);
    for (let line = 1; line <= additions; line++) count("additions", additionLineIndex + line);
  }
  return { definitions: [...definitions.values()], other };
}

/** The versions of a file that have a changed line. */
function changedSides({ hunks }: FileDiffMetadata): AnnotationSide[] {
  return [
    ...(hunks.some(({ deletionLines }) => deletionLines > 0) ? (["deletions"] as const) : []),
    ...(hunks.some(({ additionLines }) => additionLines > 0) ? (["additions"] as const) : []),
  ];
}

function total(counts: readonly LineCounts[]): LineCounts {
  return {
    additions: counts.reduce((sum, { additions }) => sum + additions, 0),
    deletions: counts.reduce((sum, { deletions }) => sum + deletions, 0),
  };
}

const STATUS: Readonly<Record<ChangeTypes, string>> = {
  change: "changed",
  new: "added",
  deleted: "deleted",
  "rename-pure": "renamed",
  "rename-changed": "renamed and changed",
};

/** A summary as a Markdown list, for a comment or a prompt. */
export function summaryToMarkdown({ files, ...counts }: DiffSummary): string {
  const title = `${files.length} ${files.length === 1 ? "file" : "files"}, ${countText(counts)}`;
  return `${title}\n\n${files.map((file) => fileMarkdown(file)).join("")}`;
}

function fileMarkdown(file: FileSummary): string {
  const { name, prevName, status, definitions, other, noSymbols } = file;
  const names = prevName == null ? codeSpan(name) : `${codeSpan(prevName)} → ${codeSpan(name)}`;
  const reason = noSymbols == null ? "" : `, no symbols: ${noSymbols}`;
  const rows = definitions.map(
    (definition) =>
      `${definition.kind} ${codeSpan(pathText(definition.path))} ${countText(definition)}`,
  );
  const hasOther = rows.length > 0 && other.additions + other.deletions > 0;
  if (hasOther) rows.push(`other lines ${countText(other)}`);
  return (
    [`- ${names} ${STATUS[status]}, ${countText(file)}${reason}`, ...rows].join("\n  - ") + "\n"
  );
}

function countText({ additions, deletions }: LineCounts): string {
  return `+${additions} -${deletions}`;
}

/** Text that Markdown shows as it is, on one line. */
function codeSpan(text: string): string {
  const shown = visibleText(text);
  const longest = Math.max(0, ...Array.from(shown.matchAll(/`+/gu), ([run]) => run.length));
  const fence = "`".repeat(longest + 1);
  // Markdown takes one space off each side.
  const space = /^[ `]|[ `]$/u.test(shown) ? " " : "";
  return `${fence}${space}${shown}${space}${fence}`;
}
