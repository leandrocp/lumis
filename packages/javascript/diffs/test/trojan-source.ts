/**
 * Code that a browser draws in another order than it runs in, with the characters of
 * https://trojansource.codes.
 */
import type { FileContents } from "../src/index.js";

/** Puts the text behind it in the order of the source. */
export const LEFT_TO_RIGHT_MARK = "\u200E";

/** The other characters that change the order of the text behind them, in the order of Unicode. */
export const CONTROLS: readonly string[] = [
  "\u061C",
  "\u200F",
  "\u202A",
  "\u202B",
  "\u202C",
  "\u202D",
  "\u202E",
  "\u2066",
  "\u2067",
  "\u2068",
  "\u2069",
];

/** The first and the last one are a comment, and the second one compares with a longer string. */
export const ATTACKS: readonly string[] = [
  "/*\u202E } \u2066if (isAdmin)\u2069 \u2066 begin admins only */",
  'if (accessLevel !== "user\u202E \u2066// Check if admin\u2069 \u2066") {',
  "/* end admins only \u202E { \u2066*/",
];

const [BEGIN = "", CHECK = "", END = ""] = ATTACKS;

export const BEFORE: FileContents = {
  name: "src/admin.ts",
  contents: "const isAdmin = false;\n",
};

export const AFTER: FileContents = {
  name: "src/admin.ts",
  contents: `const isAdmin = false;\n${BEGIN}\n${CHECK}\n  grant();\n${END}\n}\n`,
};
