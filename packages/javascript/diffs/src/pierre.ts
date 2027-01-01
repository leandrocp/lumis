import type { AnnotationSide } from "./annotations.js";
import type { CodeSymbol } from "./definition-lines.js";
import { loadParsers } from "./highlight.js";
import { loadFiles } from "./load-files.js";
import type { RenderDiffOptions } from "./render-diff.js";
import { changedSides, hunkSymbols, outlinesOf, versionsToOutline } from "./symbols.js";
import type { FileDiffMetadata } from "./types.js";

/** Something to show under a line, in the shape of `DiffLineAnnotation` in `@pierre/diffs` 1.7.3. */
export interface PierreLineAnnotation<T> {
  side: AnnotationSide;
  /** Counted from 1. */
  lineNumber: number;
  metadata: T;
}

/** Options for {@link toPierreAnnotations}, as `renderDiff` has them. */
export type ToPierreAnnotationsOptions = Pick<
  RenderDiffOptions,
  "loadDiffFiles" | "disableSymbols"
>;

/**
 * The definition that each hunk of a file is in, as `lineAnnotations` for the
 * `FileDiff` component of `@pierre/diffs`. Each one is on the first changed line
 * of its hunk that is in a definition, which is the line that names the hunk in
 * `renderDiff`. A hunk without one has no annotation.
 *
 * The list is empty for a file without symbols, and `summarize` says why there
 * are none. Throws for a language that has symbols and whose parser package is
 * not installed.
 *
 * ```ts
 * const lineAnnotations = await toPierreAnnotations(file, { loadDiffFiles })
 * ```
 */
export async function toPierreAnnotations(
  file: FileDiffMetadata,
  { loadDiffFiles, disableSymbols = false }: ToPierreAnnotationsOptions = {},
): Promise<PierreLineAnnotation<CodeSymbol>[]> {
  if (disableSymbols) return [];
  const [loaded = file] = await loadFiles([file], loadDiffFiles ?? null);
  await loadParsers(versionsToOutline(loaded, changedSides(loaded)));
  const { hunks } = await hunkSymbols(loaded, outlinesOf(loaded));
  return hunks.flatMap((found) =>
    found == null ? [] : [{ side: found.side, lineNumber: found.line, metadata: found.symbol }],
  );
}
