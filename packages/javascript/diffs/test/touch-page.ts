/** A page for the touch tests that writes down every call of `attach`. */
import { attach } from "../src/attach.js";
import type { DiffLineAnnotation } from "../src/attach.js";
import { diffFiles, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";

export const VIEWS = [
  ["unified", {}],
  ["split", { diffStyle: "split" }],
] as const satisfies readonly (readonly [string, RenderDiffOptions])[];

/** Wider than a phone. */
const LONG = `const message = describe(firstArgument, secondArgument, thirdArgument, "${"-".repeat(60)}");`;

/**
 * Shows a diff with a message on `describe` in its added line, and returns the calls. A click on a
 * line opens a comment field, and with `hasOneField` it takes the last one away.
 */
export async function showDiff(options: RenderDiffOptions, hasOneField = false): Promise<string[]> {
  const file = diffFiles(
    { name: "a.ts", contents: "first;\nsecond;\nthird;\n" },
    { name: "a.ts", contents: `first;\n${LONG}\nthird;\n` },
  );
  const message = "Not defined";
  const start = { line: 2, column: 16 };
  const range = { side: "additions", start, end: { line: 2, column: 24 }, message } as const;
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(file, { ...options, annotations: [range] });
  document.body.replaceChildren(page);
  const calls: string[] = [];
  const comments: DiffLineAnnotation<null>[] = [];
  const diff = attach<null>(page, {
    enableLineSelection: true,
    renderAnnotation: () => document.createElement("textarea"),
    onLineClick: ({ annotationSide: side, lineNumber, numberColumn }) => {
      calls.push(`line ${lineNumber}${numberColumn ? ", number" : ""}`);
      if (numberColumn) return;
      if (hasOneField) comments.length = 0;
      comments.push({ side, lineNumber, metadata: null });
      diff.setLineAnnotations(comments);
    },
    onTokenClick: ({ tokenText }) => void calls.push(`token ${tokenText}`),
    onTokenEnter: ({ tokenText }) => void calls.push(`enter ${tokenText}`),
    onLineSelected: (selected) => void calls.push(`selected ${selected?.start ?? "nothing"}`),
  });
  return calls;
}

export function shownMessage(): string | null {
  return document.querySelector(".ldf-message:popover-open")?.textContent ?? null;
}
