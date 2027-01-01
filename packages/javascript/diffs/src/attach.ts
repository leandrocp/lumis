/** The client script for the HTML of `renderDiff`. */

import { commentRows } from "./comments.js";
import type { DiffLineAnnotation } from "./comments.js";
import { copyAsText } from "./copy.js";
import type { CopyOptions } from "./copy.js";
import { listen } from "./events.js";
import type { DiffEventOptions } from "./events.js";
import { rangeMessages } from "./messages.js";
import { lineSelection } from "./selection.js";
import type { SelectionOptions } from "./selection.js";

export type { DiffLineAnnotation } from "./comments.js";
export type { CopyOptions } from "./copy.js";
export type {
  DiffEventOptions,
  DiffLineEventProps,
  DiffLineType,
  DiffTokenEventProps,
} from "./events.js";
export type { AnnotationSide } from "./annotations.js";
export type { CodeSymbol } from "./definition-lines.js";

export type { SelectedLineRange, SelectionOptions } from "./selection.js";

/** Options for {@link attach}. `T` is what you keep with each annotation. */
export interface AttachOptions<T> extends DiffEventOptions, SelectionOptions, CopyOptions {
  /** What to show under lines. One on a line that the diff does not show is left out. */
  lineAnnotations?: readonly DiffLineAnnotation<T>[];
  /** Draws an annotation. Its element goes into a row as wide as the diff. */
  renderAnnotation?: (annotation: DiffLineAnnotation<T>) => HTMLElement | null;
}

/** Changes what {@link attach} added. */
export interface AttachedDiff<T> {
  /**
   * Replaces the annotations. Those of one line keep the order of the list. An object that was in the list before keeps its
   * element, with any text a reader typed into it.
   */
  setLineAnnotations: (annotations: readonly DiffLineAnnotation<T>[]) => void;
  /** Selects these lines instead, without a call to `onLineSelected`. */
  setSelectedLines: (lines: SelectionOptions["selectedLines"]) => void;
  /** Takes away everything that `attach` added. */
  cleanUp: () => void;
}

/**
 * Adds interaction to the HTML of `renderDiff`, which is complete without it.
 * `element` holds that HTML, for one file or for more. A range of `annotations`
 * that has a `message` shows it without an option here, and code is copied as
 * plain text unless `disablePlainTextCopy` is set.
 *
 * ```ts
 * import { attach } from "@lumis-sh/diffs/attach"
 *
 * const diff = attach(element, {
 *   lineAnnotations: [{ side: "additions", lineNumber: 12, metadata: "Why 3?" }],
 *   renderAnnotation: ({ metadata }) => {
 *     const comment = document.createElement("p")
 *     comment.textContent = metadata
 *     return comment
 *   },
 * })
 * ```
 */
export function attach<T>(element: HTMLElement, options: AttachOptions<T>): AttachedDiff<T> {
  const { lineAnnotations = [], renderAnnotation = () => null } = options;
  const comments = commentRows(element, renderAnnotation);
  comments.set(lineAnnotations);
  const listeners = new AbortController();
  const selection = lineSelection(element, options, listeners.signal);
  listen(element, options, listeners.signal);
  const placeMessage = rangeMessages(element, listeners.signal);
  copyAsText(element, options, listeners.signal);
  return {
    setLineAnnotations: (annotations) => {
      comments.set(annotations);
      placeMessage();
    },
    setSelectedLines: selection.set,
    cleanUp: () => {
      listeners.abort();
      comments.set([]);
    },
  };
}
