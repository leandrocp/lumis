import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guessFile as guessFileInBrowser } from "../src/languages.browser.js";
import { guess as guessLanguage, guessFile as guessFileInNode } from "../src/languages.js";

interface DetectionCase {
  name: string;
  hint: string | null;
  source: string;
  expected: string;
}

const cases: DetectionCase[] = JSON.parse(
  readFileSync(new URL("../../../../fixtures/language-detection.json", import.meta.url), "utf8"),
);

describe("shared language detection", () => {
  it("loads the shared fixture corpus", () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
  });

  it.each(cases)("$name", (detection) => {
    expect(guessLanguage(detection.hint ?? undefined, detection.source)).toBe(detection.expected);
  });
});

interface FileCase {
  path: string;
  source: string;
  expected: string;
}

const fileCases: FileCase[] = JSON.parse(
  readFileSync(
    new URL("../../../../fixtures/language-file-detection.json", import.meta.url),
    "utf8",
  ),
);

describe("shared file detection", () => {
  it("loads the shared fixture corpus", () => {
    expect(fileCases.length).toBeGreaterThanOrEqual(25);
  });

  it.each(fileCases)("$path holding $source", ({ path, source, expected }) => {
    expect(guessFileInNode(path, source)).toBe(expected);
    expect(guessFileInBrowser(path, source)).toBe(expected);
  });
});
