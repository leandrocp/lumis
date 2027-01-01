/**
 * Measures the HTML of the two large diffs and writes the numbers to
 * `16-html-size.json` under a label. Takes the path of a clone of
 * microsoft/TypeScript with the tags v5.4.5, v5.7.3 and v5.8.3, and the label.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { LARGE_DIFFS, renderTypeScript } from "./typescript.js";

const PATH = "proof/16-html-size.json";

/** Markup by what it is for. The prefix is the one of this version or of an earlier one. */
const PARTS: Readonly<Record<string, RegExp>> = {
  "Syntax tokens": /<span class="(?:lumis-diffs|ldf)-t-[^"]*">/gu,
  "Number cells": /<span class="(?:lumis-diffs|ldf)-number">\d*<\/span>/gu,
  "Sign cells": /<span class="(?:lumis-diffs|ldf)-sign"[^>]*>.<\/span>/gu,
  "Rows and code cells":
    /<div class="(?:lumis-diffs|ldf)-row [^"]*">|<span class="(?:lumis-diffs|ldf)-code">/gu,
};

const [clone, label] = process.argv.slice(2);
if (clone == null || label == null) {
  throw new Error("Pass the path of a clone of microsoft/TypeScript and a label");
}

function bytes(text: string): number {
  return Buffer.byteLength(text);
}

function brotli(text: string, quality: number): number {
  return brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;
}

function measure(html: string): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const [name, pattern] of Object.entries(PARTS)) {
    let size = 0;
    for (const [match] of html.matchAll(pattern)) size += bytes(match);
    // A token and the cell or row around it also have a closing tag.
    if (name === "Syntax tokens") size += [...html.matchAll(pattern)].length * "</span>".length;
    if (name === "Rows and code cells") {
      size += ([...html.matchAll(pattern)].length / 2) * "</span></div>".length;
    }
    sizes[name] = size;
  }
  sizes["Code"] = bytes(html.replaceAll(/<[^>]*>/gu, ""));
  sizes["All HTML"] = bytes(html);
  sizes["Brotli, level 5"] = brotli(html, 5);
  sizes["Brotli, level 11"] = brotli(html, 11);
  return sizes;
}

const results = existsSync(PATH)
  ? (JSON.parse(readFileSync(PATH, "utf8")) as Record<string, Record<string, unknown>>)
  : {};
const measured: Record<string, unknown> = {};
for (const diff of LARGE_DIFFS) {
  const { command, html } = await renderTypeScript(clone, diff);
  measured[command] = measure(html);
  console.log(label, command, measured[command]);
}
results[label] = measured;
writeFileSync(PATH, `${JSON.stringify(results, null, 2)}\n`);
