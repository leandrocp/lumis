"use client";

/** The React component for the HTML of `renderDiff` and `renderFile`. */

import {
  isValidElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { attach } from "./attach.js";
import type {
  AttachedDiff,
  CopyOptions,
  DiffEventOptions,
  DiffLineAnnotation,
  SelectedLineRange,
  SelectionOptions,
} from "./attach.js";

export type {
  AnnotationSide,
  DiffLineAnnotation,
  DiffLineEventProps,
  DiffLineType,
  DiffTokenEventProps,
  SelectedLineRange,
} from "./attach.js";

/** What a reader can do with the diff. Each render can pass new functions. */
export interface FileDiffOptions
  extends DiffEventOptions, CopyOptions, Omit<SelectionOptions, "selectedLines"> {}

/** `T` is what you keep with each annotation. */
export interface FileDiffProps<T> {
  /** HTML of `renderDiff` or `renderFile`, for one file or for more. It is trusted. */
  prerenderedHTML: string;
  options?: FileDiffOptions;
  /** What to show under lines. One on a line that the diff does not show is left out. */
  lineAnnotations?: readonly DiffLineAnnotation<T>[];
  /**
   * Draws an annotation. Give the element a `key`, and it keeps its state
   * wherever it is in the next list. Without one, its line decides.
   */
  renderAnnotation?: (annotation: DiffLineAnnotation<T>) => ReactNode;
  /**
   * The selection. With this prop, a reader changes it only through your
   * `onLineSelected`. Without it, the component keeps the selection itself.
   */
  selectedLines?: SelectionOptions["selectedLines"];
  /** Class of the element around the diff. */
  className?: string;
}

/** An annotation on the page, with the element that React draws into. */
type Place = DiffLineAnnotation<HTMLElement>;

/** Stands for a `selectedLines` that the parent did not give. */
const OWN_SELECTION: readonly SelectedLineRange[] = [];

// React draws less when a prop without a value is the same object each time.
const NO_OPTIONS: FileDiffOptions = {};
const NO_ANNOTATIONS: readonly never[] = [];
const drawNothing = (): null => null;

// React 18 warns about a layout effect on a server, where it does nothing.
const useBrowserEffect = "document" in globalThis ? useLayoutEffect : useEffect;

/**
 * Shows a diff that a server rendered, and adds the interaction of `attach`. It
 * loads no highlighter.
 *
 * ```tsx
 * import { FileDiff } from "@lumis-sh/diffs/react"
 *
 * <FileDiff
 *   prerenderedHTML={html}
 *   lineAnnotations={[{ side: "additions", lineNumber: 12, metadata: thread }]}
 *   renderAnnotation={({ metadata }) => <Thread key={metadata.id} thread={metadata} />}
 * />
 * ```
 */
export function FileDiff<T>({
  prerenderedHTML,
  options = NO_OPTIONS,
  lineAnnotations = NO_ANNOTATIONS,
  renderAnnotation = drawNothing,
  selectedLines = OWN_SELECTION,
  className,
}: FileDiffProps<T>): ReactNode {
  const { enableLineSelection = false, disablePlainTextCopy = false } = options;
  const element = useRef<HTMLDivElement>(null);
  const diff = useRef<AttachedDiff<HTMLElement>>(null);
  const places = useRef(new Map<string, Place>());
  const latest = useRef(options);
  const [selections, setSelections] = useState(0);
  const isInBrowser = useSyncExternalStore(subscribe, inBrowser, onServer);
  // React writes the HTML again for each new object, which would take the comments away.
  const html = useMemo(() => ({ __html: prerenderedHTML }), [prerenderedHTML]);

  const comments = isInBrowser ? keyed(lineAnnotations, renderAnnotation) : [];

  useBrowserEffect(() => {
    latest.current = options;
  });
  useBrowserEffect(() => {
    const root = element.current;
    const attached =
      root == null
        ? null
        : attach<HTMLElement>(root, {
            enableLineSelection,
            disablePlainTextCopy,
            renderAnnotation: ({ metadata }) => metadata,
            onLineClick: (props) => latest.current.onLineClick?.(props),
            onTokenClick: (props, event) => latest.current.onTokenClick?.(props, event),
            onTokenEnter: (props, event) => latest.current.onTokenEnter?.(props, event),
            onLineSelected: (range, ranges) => {
              latest.current.onLineSelected?.(range, ranges);
              // Shows the parent's selection again when the parent did not take the new one.
              setSelections((count) => count + 1);
            },
          });
    diff.current = attached;
    return () => attached?.cleanUp();
  }, [prerenderedHTML, enableLineSelection, disablePlainTextCopy]);
  useBrowserEffect(() => {
    diff.current?.setLineAnnotations(comments.flatMap(({ id }) => places.current.get(id) ?? []));
  });
  useBrowserEffect(() => {
    if (selectedLines !== OWN_SELECTION) diff.current?.setSelectedLines(selectedLines);
  }, [selectedLines, selections, prerenderedHTML, enableLineSelection, disablePlainTextCopy]);

  return (
    <div className={className}>
      <div ref={element} dangerouslySetInnerHTML={html} />
      {comments.map(({ id, annotation, node }) => (
        <Comment key={id} id={id} annotation={annotation} places={places}>
          {node}
        </Comment>
      ))}
    </div>
  );
}

function subscribe(): () => void {
  return () => {};
}

function inBrowser(): boolean {
  return true;
}

function onServer(): boolean {
  return false;
}

/** An annotation with what it draws. */
interface Drawn<T> {
  /** Says which comment of the last render this one is. */
  id: string;
  annotation: DiffLineAnnotation<T>;
  node: ReactNode;
}

function keyed<T>(
  annotations: readonly DiffLineAnnotation<T>[],
  render: (annotation: DiffLineAnnotation<T>) => ReactNode,
): Drawn<T>[] {
  const counts = new Map<string, number>();
  return annotations.flatMap((annotation) => {
    const node = render(annotation);
    if (node == null || typeof node === "boolean") return [];
    if (isValidElement(node) && node.key != null) {
      return [{ id: `key ${node.key}`, annotation, node }];
    }
    const { name = "", side, lineNumber } = annotation;
    const line = `line ${side} ${lineNumber} ${name}`;
    const count = counts.get(line) ?? 0;
    counts.set(line, count + 1);
    return [{ id: `${line} ${count}`, annotation, node }];
  });
}

interface CommentProps {
  id: string;
  annotation: DiffLineAnnotation<unknown>;
  places: RefObject<Map<string, Place>>;
  children: ReactNode;
}

/** Draws into an element of its own, which `attach` puts under the line and can move. */
function Comment({ id, annotation, places, children }: CommentProps): ReactNode {
  const { side, lineNumber, name = null } = annotation;
  const [element] = useState(() => document.createElement("div"));
  // Runs before the effects of the parent, which shows all places.
  useBrowserEffect(() => {
    const all = places.current;
    all.set(id, { side, lineNumber, metadata: element, ...(name == null ? {} : { name }) });
    return () => {
      all.delete(id);
    };
  }, [id, side, lineNumber, name, element, places]);
  return createPortal(children, element);
}
