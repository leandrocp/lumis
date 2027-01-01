"use client";

/** A client component. A click on a line opens a comment under it. */
import { useState } from "react";
import type { ReactNode } from "react";
import { FileDiff } from "@lumis-sh/diffs/react";
import type { DiffLineAnnotation, DiffLineEventProps } from "@lumis-sh/diffs/react";

interface Comment {
  id: number;
}

export function Review({ html }: { html: string }): ReactNode {
  const [comments, setComments] = useState<readonly DiffLineAnnotation<Comment>[]>([]);

  const addComment = ({ annotationSide: side, lineNumber }: DiffLineEventProps): void => {
    setComments((list) => [...list, { side, lineNumber, metadata: { id: list.length } }]);
  };

  return (
    <FileDiff
      prerenderedHTML={html}
      lineAnnotations={comments}
      renderAnnotation={({ lineNumber, metadata }) => (
        <textarea key={metadata.id} aria-label={`Comment on line ${lineNumber}`} />
      )}
      options={{ onLineClick: addComment }}
    />
  );
}
