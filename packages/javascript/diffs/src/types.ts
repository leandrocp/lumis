/**
 * The data shapes of a diff. Type and field names match `@pierre/diffs` 1.7.3,
 * so data written for one library reads in the other.
 */

/** One version of a file. */
export interface FileContents {
  /** Path of the file. It picks the language, and `contents` does when no language claims it. */
  name: string;
  contents: string;
  /** Language id or alias, for a file whose name does not say it. */
  lang?: string;
}

/**
 * What happened to a file. A copy counts as a rename, and the two rename types
 * say whether the contents changed too.
 */
export type ChangeTypes = "change" | "rename-pure" | "rename-changed" | "new" | "deleted";

/** A run of unchanged lines inside a hunk. */
export interface ContextContent {
  type: "context";
  lines: number;
  /** Index of the first line in {@link FileDiffMetadata.additionLines}. */
  additionLineIndex: number;
  /** Index of the first line in {@link FileDiffMetadata.deletionLines}. */
  deletionLineIndex: number;
}

/** A run of removed and added lines inside a hunk. Either count can be zero. */
export interface ChangeContent {
  type: "change";
  deletions: number;
  deletionLineIndex: number;
  additions: number;
  additionLineIndex: number;
}

/** One `@@` block. */
export interface Hunk {
  /** Unchanged lines between the previous hunk, or the top of the file, and this one. */
  collapsedBefore: number;
  /** First line in the new file, 1-based. When `additionCount` is 0, the line before the hunk. */
  additionStart: number;
  /** Lines the hunk covers in the new file, context included. */
  additionCount: number;
  /** Lines the hunk adds. */
  additionLines: number;
  /**
   * Index of the hunk's first line in {@link FileDiffMetadata.additionLines}. In
   * a deleted file compared in full, which has no such line, -1.
   */
  additionLineIndex: number;
  /** First line in the old file, 1-based. When `deletionCount` is 0, the line before the hunk. */
  deletionStart: number;
  /** Lines the hunk covers in the old file, context included. */
  deletionCount: number;
  /** Lines the hunk removes. */
  deletionLines: number;
  /**
   * Index of the hunk's first line in {@link FileDiffMetadata.deletionLines}. In
   * a new file compared in full, which has no such line, -1.
   */
  deletionLineIndex: number;
  hunkContent: (ContextContent | ChangeContent)[];
  /** The text git prints after the second `@@`, usually a line above the hunk. */
  hunkContext?: string;
  /** The whole header line with its newline, such as `@@ -1,5 +1,7 @@ fn main() {\n`. */
  hunkSpecs?: string;
  /** Row of the hunk in a split view of the whole file, 0-based. */
  splitLineStart: number;
  /** Rows the hunk takes in a split view. */
  splitLineCount: number;
  /** Row of the hunk in a unified view of the whole file, 0-based. */
  unifiedLineStart: number;
  /** Rows the hunk takes in a unified view. */
  unifiedLineCount: number;
  /** The hunk reaches the end of the old file, which has no final newline. */
  noEOFCRDeletions: boolean;
  /** The hunk reaches the end of the new file, which has no final newline. */
  noEOFCRAdditions: boolean;
}

/** The diff of one file. */
export interface FileDiffMetadata {
  /** Path of the new file, or of the old one when the file was deleted. */
  name: string;
  /** Old path, when it differs. */
  prevName?: string;
  /** Language id or alias, for a file whose name does not say it. */
  lang?: string;
  newObjectId?: string;
  prevObjectId?: string;
  /** Git file mode, such as `100644`. */
  mode?: string;
  /** Old git file mode, when the mode changed. */
  prevMode?: string;
  type: ChangeTypes;
  hunks: Hunk[];
  /** Rows in a split view, counting the lines between hunks. */
  splitLineCount: number;
  /** Rows in a unified view, counting the lines between hunks. */
  unifiedLineCount: number;
  /**
   * Whether `deletionLines` and `additionLines` hold only the lines a patch
   * shows. When false they hold both files in full.
   */
  isPartial: boolean;
  /** Lines of the old file, each with its line ending. */
  deletionLines: string[];
  /** Lines of the new file, each with its line ending. */
  additionLines: string[];
  /** Total length of `deletionLines`. */
  deletionCharacterCount: number;
  /** Total length of `additionLines`. */
  additionCharacterCount: number;
}
