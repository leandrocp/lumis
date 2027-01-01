import { highlightLines } from "./highlight.js";
import { renderFrame, renderHeader, renderRoot, renderRow, scrollable } from "./html.js";
import type { RenderOptions, Row } from "./html.js";
import type { FileContents } from "./types.js";

/** Options for {@link renderFile}. */
export type RenderFileOptions = RenderOptions;

/**
 * Renders one file as HTML with line numbers, in the look of `renderDiff` and
 * with the same CSS from `buildDiffCss`.
 *
 * Throws for a language whose parser package is not installed.
 *
 * ```ts
 * const html = await renderFile({ name: "math.ts", contents: "const a = 1\n" })
 * ```
 */
export async function renderFile(
  file: FileContents,
  options: RenderFileOptions = {},
): Promise<string> {
  const lines = file.contents === "" ? [] : await highlightLines(file);
  const rows = lines.map((html, index): Row => ({ kind: "line", additionNumber: index + 1, html }));
  const columns = options.disableLineNumbers === true ? [] : (["additionNumber"] as const);
  const header = options.disableFileHeader === true ? "" : renderHeader(file.name);
  const body = rows.length === 0 ? "" : scrollable(rows.map((row) => renderRow(row, columns)));
  const frame = { header, rowCount: rows.length, lastNumber: rows.length, body };
  return renderRoot(renderFrame(frame), options);
}
