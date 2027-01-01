import { parsePatch, renderDiff } from "../src/index.js";
import type {
  DiffPathAnnotation,
  FileDiffContentsLoader,
  FileDiffMetadata,
  UnresolvedPath,
} from "../src/index.js";
import { pathText } from "../src/symbols.js";
import { commitFile, patchOf } from "../test/fixture.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

const COMMIT = "testify-82767ae";

/** A Go file with some hunks of its patch, so the pictures stay small. */
export function goFile(hunks: readonly number[]): FileDiffMetadata {
  const patch = patchOf(COMMIT);
  const [header = "", ...all] = patch
    .slice(patch.indexOf("diff --git a/suite/suite.go"))
    .split(/^(?=@@ )/mu);
  const [file] = parsePatch([header, ...hunks.map((index) => all[index] ?? "")].join(""));
  if (file == null) throw new Error(`${COMMIT} has no suite/suite.go`);
  return file;
}

const GO_FILE = goFile([1, 4]);

export const loadDiffFiles: FileDiffContentsLoader = async ({ name }) => ({
  oldFile: { name, contents: commitFile("before", name, COMMIT) },
  newFile: { name, contents: commitFile("after", name, COMMIT) },
});

const NOTES: readonly DiffPathAnnotation[] = [
  { path: ["test"], message: "A new type." },
  { path: ["runTests"], kind: "function", message: "Takes a *testing.T now." },
  { path: ["runner"], part: "name", class: "gone", message: "No longer needed." },
  { path: ["Run"], part: "name", message: "Uses the new type." },
  { path: ["Suite", "Run"], message: "Stays as it is." },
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
  const html = await renderDiff(GO_FILE, {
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
    "Six notes for two hunks of a Go file, and what onUnresolvedPaths says about one of them. Run is a function, and Suite › Run a method. A note covers the whole definition, or only the name.",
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
    `<style>${DIFF_CSS}</style>${await renderDiff(GO_FILE, options)}
     <h2>Split view</h2>${await renderDiff(GO_FILE, { ...options, diffStyle: "split" })}`,
  );
}
