import type { AnnotationSide } from "./annotations.js";
import { DEFINITION_ATTRIBUTES, readDefinitions } from "./definition-lines.js";
import type { CodeSymbol, DefinitionIndex, LineSpan } from "./definition-lines.js";
import { fileOf } from "./rendered-rows.js";
import type { RenderedLine } from "./rendered-rows.js";

type FileDefinitions = Readonly<Record<AnnotationSide, DefinitionIndex>>;

/** Each file is read once, when a reader first uses a line of it. */
const files = new WeakMap<Element, FileDefinitions>();

/** The definition around a line on a page, which the server wrote into the HTML. */
export function definitionOf({
  side,
  number,
  row,
}: RenderedLine): { symbol: CodeSymbol; lines: LineSpan } | null {
  const file = fileOf(row);
  if (file == null) return null;
  const read = (version: AnnotationSide): DefinitionIndex =>
    readDefinitions(file.getAttribute(DEFINITION_ATTRIBUTES[version]) ?? "[]");
  const definitions = files.get(file) ?? {
    deletions: read("deletions"),
    additions: read("additions"),
  };
  files.set(file, definitions);
  return definitions[side].at(number);
}
