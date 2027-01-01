import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { FileContents, FileDiffMetadata } from "../src/index.js";

interface PierreData {
  files: { oldFile: FileContents; newFile: FileContents; result: FileDiffMetadata }[];
  patches: { gitCases: FileDiffMetadata[]; commit: FileDiffMetadata[] };
}

/** What `@pierre/diffs` 1.7.3 returns. The file's `note` says for which calls. */
export const pierre: PierreData = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/pierre-data.json"), "utf8"),
);

/** Adds the path of each field that differs, without array indexes. */
export function addDifferences(
  ours: unknown,
  theirs: unknown,
  path: string,
  found: Set<string>,
): void {
  if (!isObject(ours) || !isObject(theirs)) {
    if (!isDeepStrictEqual(ours, theirs)) found.add(path);
    return;
  }
  const entries = new Map(Object.entries(theirs));
  for (const [key, value] of Object.entries(ours)) {
    addDifferences(value, entries.get(key), fieldPath(ours, path, key), found);
    entries.delete(key);
  }
  for (const key of entries.keys()) found.add(fieldPath(ours, path, key));
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function fieldPath(parent: object, path: string, key: string): string {
  if (Array.isArray(parent)) return path;
  return path === "" ? key : `${path}.${key}`;
}
