import { FileDiff } from "@pierre/diffs";
import type { DiffLineAnnotation, FileDiffMetadata } from "@pierre/diffs";

interface Input {
  fileDiff: FileDiffMetadata;
  lineAnnotations: DiffLineAnnotation<{ path: string[]; kind: string }>[];
}

/** What the page of step 51 gives to the component. */
declare global {
  var pierreInput: Input;
}

for (const diffStyle of ["unified", "split"] as const) {
  const diff = new FileDiff<Input["lineAnnotations"][number]["metadata"]>({
    diffStyle,
    theme: "github-light",
    disableErrorHandling: true,
    renderAnnotation: ({ metadata: { kind, path } }) => {
      const element = document.createElement("div");
      element.className = "symbol";
      element.textContent = `${kind} ${path.join(" › ")}`;
      return element;
    },
  });
  const containerWrapper = document.querySelector<HTMLElement>(`#${diffStyle}`);
  if (containerWrapper != null) diff.render({ ...globalThis.pierreInput, containerWrapper });
}
