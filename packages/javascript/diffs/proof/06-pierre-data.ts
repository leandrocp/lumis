import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { addDifferences, pierre } from "../test/pierre-data.js";
import { proofPage, table } from "./page.js";

/** Names and values of every field in the first hunk of a file. */
function hunkFields(file: FileDiffMetadata): [string, string][] {
  return Object.entries(file.hunks[0] ?? {}).map(([name, value]) => [
    name,
    JSON.stringify(value).replaceAll(',"', ', "'),
  ]);
}

export async function pierreData(): Promise<string> {
  const rows: string[][] = [];
  for (const { oldFile, newFile, result } of pierre.files) {
    const ours = diffFiles(oldFile, newFile);
    const found = new Set<string>();
    addDifferences(ours, result, "", found);
    const sameHtml = (await renderDiff(ours)) === (await renderDiff(result));
    rows.push([
      newFile.name,
      ours.type,
      found.size === 0 ? "none" : [...found].join(", "),
      sameHtml ? "the same" : "different",
    ]);
  }

  const [first] = pierre.files;
  if (first == null) throw new Error("The fixture has no files");
  const theirs = new Map(hunkFields(first.result));
  const fields = hunkFields(diffFiles(first.oldFile, first.newFile));
  return proofPage(
    "diffFiles returns the data of @pierre/diffs 1.7.3",
    "parseDiffFromFile of that version produced the right side. renderDiff takes either.",
    `<h2>Each input</h2>${table(["name", "type", "fields that differ", "HTML from both"], rows)}
     <h2>The hunk of the new file, core/light-dark.ts</h2>${table(
       ["field", "diffFiles", "parseDiffFromFile"],
       fields.map(([name, value]) => [name, value, theirs.get(name) ?? ""]),
     )}`,
  );
}
