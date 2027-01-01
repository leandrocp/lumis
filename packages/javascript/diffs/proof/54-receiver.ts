import { diffFiles, renderDiff, summarize, summaryToMarkdown } from "../src/index.js";
import type { DiffPathAnnotation, UnresolvedPath } from "../src/index.js";
import { pathText } from "../src/symbols.js";
import { DIFF_CSS, pre, proofPage, table } from "./page.js";

const BEFORE = `package people

type ByAge []Person

func (a ByAge) Len() int {
	return len(a)
}

func (a ByAge) Less(i, j int) bool {
	return a[i].Age < a[j].Age
}

type ByName []Person

func (a *ByName) Len() int {
	return len(*a)
}

func (a *ByName) Reset() {
	*a = nil
}
`;
const AFTER = BEFORE.replace("return len(a)", "return cap(a)")
  .replace("return len(*a)", "return cap(*a)")
  .replace("*a = nil", "*a = (*a)[:0]");

const NOTES: readonly DiffPathAnnotation[] = [
  { path: ["ByAge", "Len"] },
  { path: ["Len"] },
  { path: ["Reset"] },
];

const STYLE = ".lumis-diffs { font-size: 11px; } table { margin: 16px 0; }";

export async function receivers(): Promise<string> {
  const name = "people/sort.go";
  const file = diffFiles({ name, contents: BEFORE }, { name, contents: AFTER });
  const unresolved: UnresolvedPath[] = [];
  const html = await renderDiff(file, {
    annotations: NOTES,
    onUnresolvedPaths: (found) => {
      unresolved.push(...found);
    },
  });
  const rows = NOTES.map((note) => {
    const problem = unresolved.find(({ item }) => item === note);
    return [pathText(note.path), problem?.reason ?? "drawn"];
  });
  return proofPage(
    "A Go method has its type in its path",
    "Two types have a method Len. A note can leave the type out when that means one definition, as for Reset.",
    `<style>${DIFF_CSS}${STYLE}</style>${html}${table(["path of a note", "outcome"], rows)}${pre(summaryToMarkdown(await summarize(file)))}`,
  );
}
