import { parsePatch, renderDiff } from "../src/index.js";
import type { DiffPathAnnotation, FileDiffContentsLoader, UnresolvedPath } from "../src/index.js";
import { pathText } from "../src/symbols.js";
import { commitFile, patchOf } from "../test/fixture.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

const COMMIT = "testify-82767ae";

/** Two hunks of the file, so the pictures stay small. */
const FILES = parsePatch(patchOf(COMMIT))
  .filter(({ name }) => name === "suite/suite.go")
  .map((file) => Object.assign(file, { hunks: [1, 4].flatMap((at) => file.hunks[at] ?? []) }));

const loadDiffFiles: FileDiffContentsLoader = async ({ name }) => ({
  oldFile: { name, contents: commitFile("before", name, COMMIT) },
  newFile: { name, contents: commitFile("after", name, COMMIT) },
});

const NOTES: readonly DiffPathAnnotation[] = [
  { path: ["test"], message: "A new type." },
  { path: ["runTests"], message: "Takes a *testing.T now." },
  { path: ["runner"], part: "name", class: "gone", message: "No longer needed." },
  { path: ["Run"], message: "Uses the new type." },
  { path: ["Run"], kind: "function", part: "name", message: "Uses the new type." },
  { path: ["runBenchmarks"], message: "Look at this one." },
];

const STYLE = `
  .lumis-diffs { font-size: 11px; }
  .gone { background: #ffd8b5; text-decoration: none; outline: 1px solid #bc4c00; }
  table { margin-bottom: 20px; }
`;

function outcome(note: DiffPathAnnotation, unresolved: readonly UnresolvedPath[]): string {
  const problem = unresolved.find(({ item }) => item === note);
  if (problem == null) return "drawn";
  return `${problem.reason}${problem.side == null ? "" : `, side ${problem.side}`}`;
}

export async function pathAnnotations(): Promise<string> {
  const unresolved: UnresolvedPath[] = [];
  const html = await renderDiff(FILES, {
    loadDiffFiles,
    annotations: NOTES,
    onUnresolvedPaths: (found) => {
      unresolved.push(...found);
    },
  });
  const rows = NOTES.map((note) => [
    pathText(note.path),
    note.kind ?? "",
    note.part ?? "",
    note.message ?? "",
    outcome(note, unresolved),
  ]);
  return proofPage(
    "Annotations find definitions by path",
    "Six notes for two hunks of a Go file, and what onUnresolvedPaths says about two of them. Run is a function and a method. A note covers the whole definition, or only the name.",
    `<style>${DIFF_CSS}${STYLE}</style>${table(["path", "kind", "part", "message", "outcome"], rows)}${html}`,
  );
}

export async function pathFolds(): Promise<string> {
  const options = {
    loadDiffFiles,
    folds: [
      { path: ["test"], label: "type test" },
      { path: ["runTests"], label: "func runTests" },
      { path: ["runner"], label: "type runner" },
    ],
  };
  return proofPage(
    "Folds find definitions by path",
    "The same hunks with three folds. The one of runTests has the rows of both versions.",
    `<style>${DIFF_CSS}</style>${await renderDiff(FILES, options)}
     <h2>Split view</h2>${await renderDiff(FILES, { ...options, diffStyle: "split" })}`,
  );
}
