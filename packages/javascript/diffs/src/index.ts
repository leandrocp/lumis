/** Diff and code rendering on top of Lumis. */

/** One version of a file. */
export interface FileContents {
  /** Path of the file. It picks the language. */
  name: string;
  contents: string;
  /** Language id or alias, for a file whose name does not say it. */
  lang?: string;
}
