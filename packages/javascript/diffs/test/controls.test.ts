// @vitest-environment jsdom
/** What the HTML has for a character that changes the order of text. `controls.browser.ts` looks at the order. */
import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff, renderFile } from "../src/index.js";
import { AFTER, BEFORE, CONTROLS, LEFT_TO_RIGHT_MARK } from "./trojan-source.js";

const LABELS = [
  "200E",
  "061C",
  "200F",
  "202A",
  "202B",
  "202C",
  "202D",
  "202E",
  "2066",
  "2067",
  "2068",
  "2069",
];

/** Each marked character with its name. */
function marks(page: Element): [string | null, string | null][] {
  return [...page.querySelectorAll(".ldf-control")].map((mark) => [
    mark.textContent,
    mark.getAttribute("aria-label"),
  ]);
}

function parse(html: string): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = html;
  return page;
}

const NOTICE = "bidirectional control characters";

const ALL = [LEFT_TO_RIGHT_MARK, ...CONTROLS];

const TEXT = ALL.join("");

const MARKS = ALL.map((control, index) => [control, `U+${LABELS[index] ?? ""}`]);

function hunk(line: number): string {
  return `@@ -${line} +${line} @@ ${TEXT}\n-old;\n+"${TEXT}";\n`;
}

describe("a character that changes the order of text", () => {
  it("has its name in code, whatever is in front of it", async () => {
    const code = `"é😀${TEXT}"; // ${TEXT}`;
    for (const name of ["a.ts", "a.txt"]) {
      const page = parse(await renderFile({ name, contents: `${code}\n${code}\n` }));
      expect(marks(page)).toEqual([...MARKS, ...MARKS, ...MARKS, ...MARKS]);
      expect(page.querySelector(".ldf-code")?.textContent).toBe(`${code}\n`);
    }
  });

  it("has its name when a file has no colors", async () => {
    const contents = `${"let x = f(1);\n".repeat(30_000)}"${TEXT}";\n`;
    const page = parse(await renderFile({ name: "a.rs", contents }, { budget: { timeLimit: 20 } }));
    expect([...page.querySelectorAll(".ldf-notice")].map((notice) => notice.textContent)).toEqual([
      NOTICE,
      "not highlighted: time limit",
    ]);
    expect(marks(page)).toEqual(MARKS);
  });

  it("has its name in each hunk of a patch, in the code behind @@ and in file names", async () => {
    const files = parsePatch(`--- a/${TEXT}.ts\n+++ b/new${TEXT}.ts\n${hunk(1)}${hunk(9)}`);
    const page = parse(await renderDiff(files));
    expect(marks(page)).toEqual(Array.from({ length: 6 }, () => MARKS).flat());
  });

  it("is the only thing that gets a mark", async () => {
    const plain = "a\u200B\u200D\u2029\u2065\u206A שלום;\n";
    expect(marks(parse(await renderFile({ name: "a.ts", contents: plain })))).toEqual([]);
    const page = parse(await renderDiff(diffFiles(BEFORE, AFTER)));
    expect(marks(page)).toHaveLength(10);
  });
});

/** The files that say they have such a character, by what follows the name in the header. */
function notices(html: string): (string | null)[] {
  return [...parse(html).querySelectorAll<HTMLElement>(".ldf-file")].map((file) => {
    const notice = file.querySelector(".ldf-notice")?.textContent ?? null;
    expect(file.dataset["lumisDiffsControls"] ?? null).toBe(notice == null ? null : "bidi");
    return notice;
  });
}

describe("the header of a file with such a character", () => {
  const filler = "x;\n".repeat(20);
  const control = CONTROLS[0] ?? "";
  const old = { name: "a.ts", contents: `first;\n${filler}// ${control}\n` };
  const now = { name: "a.ts", contents: `second;\n${filler}// ${control}\n` };
  const patch = "--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-first;\n+second;\n x;\n";

  it("says so for a character in either version or either name, and for no other file", async () => {
    const plain = { name: "b.ts", contents: "b;\n" };
    const files = [
      diffFiles(BEFORE, AFTER),
      diffFiles(AFTER, BEFORE),
      diffFiles({ name: "b.ts", contents: "a;\n" }, plain),
      diffFiles({ name: "b.ts", contents: "a;\n" }, { name: `${control}.ts`, contents: "b;\n" }),
      diffFiles({ name: `${control}.ts`, contents: "a;\n" }, plain),
    ];
    expect(notices(await renderDiff(files))).toEqual([NOTICE, NOTICE, null, NOTICE, NOTICE]);
  });

  it("says so for a line that is not shown, when the whole file is known", async () => {
    const loadDiffFiles = async () => ({ oldFile: old, newFile: now });
    for (const wholeFileMaxLines of [1, 10_000]) {
      const options = { wholeFileMaxLines, loadDiffFiles };
      expect(notices(await renderDiff(diffFiles(old, now), options))).toEqual([NOTICE]);
      expect(notices(await renderDiff(parsePatch(patch), options))).toEqual([NOTICE]);
    }
    expect(notices(await renderDiff(parsePatch(patch)))).toEqual([null]);
    expect(notices(await renderFile(now, { lines: [1, 2] }))).toEqual([NOTICE]);
    expect(notices(await renderFile({ name: "a.ts", contents: "x;\n" }))).toEqual([null]);
  });

  it("says so for the code that git puts behind @@", async () => {
    const text = patch.replace(" @@\n", ` @@ // ${control}\n`);
    expect(notices(await renderDiff(parsePatch(text)))).toEqual([NOTICE]);
  });

  it("leaves the attribute when there is no header", async () => {
    const page = parse(await renderDiff(diffFiles(BEFORE, AFTER), { disableFileHeader: true }));
    expect(page.querySelectorAll("[data-lumis-diffs-controls='bidi']")).toHaveLength(1);
  });
});
