/** Diff and code rendering on top of Lumis. */

export type {
  AnnotationSide,
  CodeAnnotation,
  CodePosition,
  DiffCodeAnnotation,
} from "./annotations.js";
export { diffFiles } from "./diff-files.js";
export { buildDiffCss } from "./css.js";
export type { DiffThemes } from "./css.js";
export type { FileDiffContentsLoader, FileDiffLoadedFiles } from "./load-files.js";
export { parsePatch } from "./parse-patch.js";
export { UnresolvedPathError } from "./paths.js";
export type {
  DefinitionReference,
  DiffPathAnnotation,
  DiffPathFold,
  UnresolvedPath,
  UnresolvedPathReason,
} from "./paths.js";
export { toPierreAnnotations } from "./pierre.js";
export type { PierreLineAnnotation, ToPierreAnnotationsOptions } from "./pierre.js";
export { renderDiff } from "./render-diff.js";
export type { RenderDiffOptions } from "./render-diff.js";
export { renderFile } from "./render-file.js";
export type { RenderFileOptions } from "./render-file.js";
export { summarize, summaryToMarkdown } from "./summarize.js";
export type {
  DefinitionSummary,
  DiffSummary,
  FileSummary,
  LineCounts,
  SummarizeOptions,
} from "./summarize.js";
export type { CodeSymbol } from "./definition-lines.js";
export type { NoSymbolsReason } from "./symbols.js";
export type {
  ChangeContent,
  ChangeTypes,
  ContextContent,
  FileContents,
  FileDiffMetadata,
  Hunk,
} from "./types.js";
export type { DiffFold } from "./view.js";
