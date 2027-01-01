/** Checks the types of `./react` in the project of proof 32. Nothing runs it. */
import type { ReactNode } from "react";
import { FileDiff } from "@lumis-sh/diffs/react";

export function Review({ html }: { html: string }): ReactNode {
  return <FileDiff prerenderedHTML={html} options={{ enableLineSelection: true }} />;
}

// @ts-expect-error -- HTML is a string
export const wrong = <FileDiff prerenderedHTML={1} />;
