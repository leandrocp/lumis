// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildDiffCss, diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffLoadedFiles, FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { highlightLines } from "../src/highlight.js";
import { versionOf } from "../src/load-files.js";
import { shownLine } from "../src/rendered-rows.js";
import { commitFile, commitPatch, gitCases } from "./fixture.js";

const light = { name: "l", appearance: "light", highlights: {} } as const;
const dark = { name: "d", appearance: "dark", highlights: {} } as const;

async function render(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  options?: RenderDiffOptions,
): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(input, options);
  return page;
}

function diff(before: string, after: string, name = "a.rs"): FileDiffMetadata {
  return diffFiles({ name, contents: before }, { name, contents: after });
}

function texts(parent: Element, selector: string): string[] {
  return [...parent.querySelectorAll(selector)].map((element) => element.textContent);
}

/** Each row as a patch writes it, with its two line numbers in front. */
function rowTexts(page: Element): string[] {
  return [...page.querySelectorAll(".ldf-row")].map((row) => {
    const numbers = texts(row, ".ldf-number");
    const isAdded = row.matches(".ldf-added");
    const oldNumber = isAdded ? "" : (numbers[0] ?? "");
    const newNumber = isAdded ? numbers[0] : (numbers[1] ?? "");
    return `${oldNumber}|${newNumber}|${codeText(row)}`;
  });
}

/** The sign and the code of a row, as a patch writes them. */
function codeText(row: Element): string {
  const [sign = " "] = texts(row, ".ldf-sign");
  return `${sign}${texts(row, ".ldf-code").join("").trimEnd()}`;
}

/** Takes what a hunk is in out of a page: its path, or the code that git has behind `@@`. */
function withoutHeadings(page: HTMLElement): HTMLElement {
  for (const file of page.querySelectorAll(".ldf-file")) {
    for (const name of ["no-symbols", "old-definitions", "new-definitions"]) {
      file.removeAttribute(`data-lumis-diffs-${name}`);
    }
  }
  for (const row of page.querySelectorAll(".ldf-hunk")) {
    row.removeAttribute("data-lumis-diffs-symbol");
    const code = row.querySelector(".ldf-code");
    if (code != null) code.textContent = code.textContent.replace(/^(@@ .*? @@) .*/u, "$1");
  }
  return page;
}

function commitDiffs(): FileDiffMetadata[] {
  return parsePatch(commitPatch).map(({ name }) =>
    diffFiles(
      { name, contents: commitFile("before", name) },
      { name, contents: commitFile("after", name) },
    ),
  );
}

/** The lines of a patch below its file headers, with the line numbers git's `@@` lines give. */
function patchRows(patch: string): string[] {
  const rows: string[] = [];
  let oldNumber = 0;
  let newNumber = 0;
  let inHunk = false;
  for (const line of patch.trimEnd().split("\n")) {
    const header = /^@@ -(\d+)\S* \+(\d+)\S* @@/u.exec(line);
    if (header != null) {
      oldNumber = Number(header[1]);
      newNumber = Number(header[2]);
      inHunk = true;
      rows.push(`|| ${header[0]}`);
    } else if (line.startsWith("diff --git")) {
      inHunk = false;
    } else if (line.startsWith("\\")) {
      rows.push("|| No newline at end of file");
    } else if (inHunk) {
      const isOld = !line.startsWith("+");
      const isNew = !line.startsWith("-");
      const text = `${line.slice(0, 1)}${line.slice(1).trimEnd()}`;
      rows.push(`${isOld ? oldNumber : ""}|${isNew ? newNumber : ""}|${text}`);
      oldNumber += Number(isOld);
      newNumber += Number(isNew);
    }
  }
  return rows;
}

describe("renderDiff", () => {
  it("writes the rows of git's patch for every file of a real commit", async () => {
    const expected = patchRows(commitPatch);
    expect(expected.length).toBeGreaterThan(300);

    const page = withoutHeadings(await render(commitDiffs()));

    expect(rowTexts(page)).toEqual(expected);
    expect(page.querySelectorAll(".ldf-file")).toHaveLength(17);
  });

  it("writes no style attribute, no style element and no script", async () => {
    const page = await render(commitDiffs());
    expect(page.querySelectorAll("[style], style, script, template")).toHaveLength(0);

    const unstyled = commitDiffs().filter(
      (file) => ![...file.deletionLines, ...file.additionLines].join("").includes("style="),
    );
    expect(unstyled.length).toBeGreaterThan(3);
    expect(await renderDiff(unstyled)).not.toContain("style=");
  });

  it("starts every class with the package prefix", async () => {
    const page = await render(commitDiffs(), { overflow: "wrap" });
    const classes = [...page.querySelectorAll("*")].flatMap((element) =>
      Array.from(element.classList),
    );

    expect(classes.length).toBeGreaterThan(1000);
    expect(classes.filter((name) => name !== "lumis-diffs" && !name.startsWith("ldf-"))).toEqual(
      [],
    );
  });

  it("colors a hunk from the code around it", async () => {
    const body = Array.from({ length: 9 }, (_, index) => `line ${index}\n`).join("");
    const page = await render(diff(`/*\n${body}let x;\n*/\n`, `/*\n${body}let y;\n*/\n`));

    const comment = (kind: string): string => texts(page, `.ldf-${kind} .ldf-t-comment`).join("");

    expect(comment("removed")).toBe("let x;");
    expect(comment("added")).toBe("let y;");
    expect(page.querySelectorAll(".ldf-t-keyword")).toHaveLength(0);
  });

  it("highlights the old side as the language of its old name", async () => {
    const file = diffFiles(
      { name: "a.rs", contents: "fn a() {}\n" },
      { name: "a.css", contents: "a { color: red }\n" },
    );
    const page = await render(file);

    expect(texts(page, ".ldf-name")).toEqual(["a.rs → a.css"]);
    expect(texts(page, ".ldf-removed .ldf-t-keyword-function")).toEqual(["fn"]);
    expect(texts(page, ".ldf-added .ldf-t-property")).toEqual(["color"]);
  });

  it("says which side has no final newline", async () => {
    const note = "|| No newline at end of file";

    expect(rowTexts(await render(diff("a", "a\n")))).toEqual([
      "|| @@ -1 +1 @@",
      "1||-a",
      note,
      "|1|+a",
    ]);
    expect(rowTexts(await render(diff("a\n", "a")))).toEqual([
      "|| @@ -1 +1 @@",
      "1||-a",
      "|1|+a",
      note,
    ]);
    expect(rowTexts(await render(diff("a\nz", "b\nz")))).toEqual([
      "|| @@ -1,2 +1,2 @@",
      "1||-a",
      "|1|+b",
      "2|2| z",
      note,
    ]);
  });

  it("renders new, deleted and unchanged files", async () => {
    const added = await render(diff("", "a\nb\n"));
    expect(rowTexts(added)).toEqual(["|| @@ -0,0 +1,2 @@", "|1|+a", "|2|+b"]);

    const deleted = await render(diff("a\nb\n", ""));
    expect(rowTexts(deleted)).toEqual(["|| @@ -1,2 +0,0 @@", "1||-a", "2||-b"]);

    const same = await render(diff("a\n", "a\n"));
    expect(texts(same, ".ldf-file")).toEqual(["a.rs+0-0"]);
    expect(await renderDiff([])).toBe('<div class="lumis-diffs ldf-unified"></div>');
  });

  it("escapes file names and code", async () => {
    const page = await render(diff("", '<img src="x">\n', "<b>&.unknown"));

    expect(page.querySelectorAll("img, b")).toHaveLength(0);
    expect(texts(page, ".ldf-name")).toEqual(["<b>&.unknown"]);
    expect(texts(page, ".ldf-added .ldf-code")).toEqual(['<img src="x">\n']);
  });

  it("leaves out the file header and hides the line numbers on request", async () => {
    const file = diff("a\n", "b\n");
    const page = await render(file, { disableFileHeader: true, disableLineNumbers: true });

    expect(page.querySelectorAll(".ldf-header")).toHaveLength(0);
    expect(page.querySelectorAll(".ldf-no-numbers")).toHaveLength(1);
    expect(texts(page, ".ldf-row")).toEqual(["@@ -1 +1 @@\n", "1-a\n", "1+b\n"]);
  });

  it("gives the number columns room for the longest number", async () => {
    const lines = "x\n".repeat(98);

    const upTo99 = await render(diff(`${lines}a\n`, `${lines}b\n`));
    expect(upTo99.querySelectorAll(".ldf-digits-2")).toHaveLength(1);
    const upTo100 = await render(diff(`${lines}a\n`, `${lines}a\nb\n`));
    expect(upTo100.querySelectorAll(".ldf-digits-3")).toHaveLength(1);
  });

  it("names the sign of each changed row for a screen reader", async () => {
    const page = await render(diff("a\nb\nc\n", "a\nx\ny\nc\n"));
    const names = [...page.querySelectorAll(".ldf-sign")].map((sign) =>
      sign.getAttribute("role") === "img" ? sign.getAttribute("aria-label") : "",
    );

    expect(names).toEqual(["removed", "added", "added"]);
  });

  it("says how many rows a file off screen has, in classes that the CSS knows", async () => {
    // Ten rows: a hunk header, one removed line, two added ones and six unchanged ones.
    const before = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";
    const file = diff(before, before.replace("5", "a\nb"));
    const css = buildDiffCss({ light, dark });
    const estimate = async (options?: RenderDiffOptions): Promise<number> => {
      const section = (await render(file, options)).querySelector("section");
      const classes = [...(section?.classList ?? [])].filter((name) => /-rows-/u.test(name));
      for (const name of classes) expect(css).toContain(`.${name} {`);
      return classes.reduce((sum, name) => sum + Number(name.split("-").at(-1)), 0);
    };

    expect(await estimate({ disableFileHeader: true })).toBe(10);
    expect(await estimate({ disableFileHeader: true, diffStyle: "split" })).toBe(9);
    // The bar with the file name is as high as two rows.
    expect(await estimate()).toBe(12);
  });

  it("writes the line a patch gives after the ranges of a hunk", async () => {
    const file = diff("a\n", "b\n");
    for (const hunk of file.hunks) hunk.hunkContext = "fn max<T>()";

    expect(rowTexts(await render(file))[0]).toBe("|| @@ -1 +1 @@ fn max<T>()");
  });

  it("rejects a language with no parser", async () => {
    await expect(
      renderDiff([diff("a\n", "b\n", "a.rb"), diff("a\n", "b\n", "a.java")]),
    ).rejects.toThrow(/@lumis-sh\/wasm-ruby for a\.rb\n.*@lumis-sh\/wasm-java for a\.java/u);
  });
});

async function loadDiffFiles({ name }: FileDiffMetadata): Promise<FileDiffLoadedFiles> {
  return {
    oldFile: { name, contents: commitFile("before", name) },
    newFile: { name, contents: commitFile("after", name) },
  };
}

/** A change on the last of 30,000 lines, which no machine highlights in 20 ms. */
function slowDiff(): FileDiffMetadata {
  const lines = "let x = f(1);\n".repeat(30_000);
  return diff(`${lines}let old = 1;\n`, `${lines}let new_one = 1;\n`, "slow.rs");
}

describe("the time limit", () => {
  it("takes the colors of the file that reaches it, and of no other file", async () => {
    const files = [slowDiff(), diff("let a = 1;\n", "let a = 2;\n", "fast.rs")];
    const page = await render(files, {
      budget: { timeLimit: 20 },
      wholeFileMaxLines: Infinity,
    });
    const [slow, fast] = page.querySelectorAll<HTMLElement>(".ldf-file");
    if (slow == null || fast == null) throw new Error("A file is missing");

    expect(slow.dataset.lumisDiffsColors).toBe("none");
    expect(texts(slow, ".ldf-notice")).toEqual(["not highlighted: time limit"]);
    expect(rowTexts(slow).slice(-2)).toEqual(["30001||-let old = 1;", "|30001|+let new_one = 1;"]);
    expect(texts(slow, "[class^='ldf-t-']")).toEqual(["old", "new_one"]);

    expect(fast.dataset.lumisDiffsColors).toBeUndefined();
    expect(texts(fast, ".ldf-notice")).toEqual([]);
    expect(texts(fast, ".ldf-t-keyword")).toEqual(["let", "let"]);
  });

  it("rejects a limit that Lumis rejects", async () => {
    await expect(renderDiff(diff("a\n", "b\n"), { budget: { timeLimit: -1 } })).rejects.toThrow(
      /budget\.timeLimit/u,
    );
  });
});

describe("a diff from a patch", () => {
  it("renders as diffFiles data does when both versions are loaded", async () => {
    const files = parsePatch(commitPatch);
    // Git puts a line of code behind the ranges, which two versions alone do not give.
    for (const hunk of files.flatMap((file) => file.hunks)) delete hunk.hunkContext;

    const html = await renderDiff(files, { loadDiffFiles });

    expect(html).toBe(await renderDiff(commitDiffs()));
    expect(files.every((file) => file.isPartial)).toBe(true);
  });

  it("shows the same rows from the patch alone, and says so on each file", async () => {
    const page = await render(parsePatch(commitPatch));
    const marked = [...page.querySelectorAll("[data-lumis-diffs-colors='patch']")];

    expect(rowTexts(withoutHeadings(page))).toEqual(patchRows(commitPatch));
    // The patch of the one new file shows all of it.
    expect(page.querySelectorAll(".ldf-file")).toHaveLength(17);
    expect(marked).toHaveLength(16);
  });

  it("colors each hunk on its own and marks its changed words", async () => {
    const before = ["/*", "1", "2", "3", "4", "let x = 1;", "5", "6", "7", "*/", "", "", ""];
    const after = before.with(5, "let x = 2;").with(12, "let y = 3;");
    const patch = `--- a/a.rs\n+++ b/a.rs\n@@ -5,3 +5,3 @@\n 4\n-let x = 1;\n+let x = 2;\n 5\n@@ -12,2 +12,2 @@\n \n-\n+let y = 3;\n`;
    const alone = await render(parsePatch(patch));
    const loaded = await render(parsePatch(patch), {
      loadDiffFiles: async ({ name }) => ({
        oldFile: { name, contents: `${before.join("\n")}\n` },
        newFile: { name, contents: `${after.join("\n")}\n` },
      }),
    });

    expect(rowTexts(alone)).toEqual(rowTexts(loaded));
    expect(texts(alone, ".ldf-t-keyword")).toEqual(["let", "let", "let"]);
    expect(texts(loaded, ".ldf-t-keyword")).toEqual(["let"]);
    for (const page of [alone, loaded]) {
      expect(texts(page, "[class$='-word']")).toEqual(["1", "2"]);
    }
  });

  it("does not load a new, a deleted or a renamed file, which has every line it shows", async () => {
    const names: string[] = [];
    const files = parsePatch(gitCases).filter((file) => !file.name.endsWith(".sql"));
    const html = await renderDiff(files, {
      loadDiffFiles: async (file) => {
        names.push(file.name);
        return loadFromPatch(file);
      },
    });

    expect(names.toSorted()).toEqual([
      "crlf.js",
      "no-newline.txt",
      "src/has space.txt",
      "src/hunks.rs",
      "src/olá.txt",
      "src/renamed-new.txt",
    ]);
    expect(html).not.toContain("data-lumis-diffs-colors");
  });

  it("rejects loaded versions that the patch was not made from", async () => {
    await expect(
      renderDiff(parsePatch(commitPatch), {
        loadDiffFiles: async (file) => {
          const { newFile } = await loadDiffFiles(file);
          return { oldFile: newFile, newFile };
        },
      }),
    ).rejects.toThrow(
      /^loadDiffFiles returned versions of \S+ that differ from the patch at @@ -/u,
    );
  });
});

/** Where the colors of each file come from, or null for the whole file. */
function colors(page: Element): (string | null)[] {
  return [...page.querySelectorAll<HTMLElement>(".ldf-file")].map(
    (file) => file.dataset["lumisDiffsColors"] ?? null,
  );
}

/** HTML as a browser writes it, without empty tokens, which Lumis leaves out next to annotations. */
function normalized(html: string): string {
  const code = document.createElement("span");
  code.innerHTML = html;
  for (const token of code.querySelectorAll("span:empty")) token.remove();
  return code.innerHTML;
}

/** The code of each row that has a number, and what it is in the highlighted version. */
async function rowsAndWholes(
  file: FileDiffMetadata,
  options: RenderDiffOptions,
): Promise<[rows: string[], wholes: string[]]> {
  const wholes = {
    deletions: (await highlightLines(versionOf(file, "deletions"))).lines,
    additions: (await highlightLines(versionOf(file, "additions"))).lines,
  };
  const page = await render(file, { ...options, lineDiffType: "none" });
  const lines = [...page.querySelectorAll<HTMLElement>(".ldf-row")]
    .filter((row) => row.querySelector(".ldf-range") == null)
    .flatMap((row) => shownLine(row) ?? []);
  return [
    lines.map(({ row }) => normalized(row.querySelector(".ldf-code")?.innerHTML ?? "")),
    lines.map(({ side, number }) => normalized(`${wholes[side][number - 1] ?? ""}\n`)),
  ];
}

describe("the colors of a row", () => {
  const mark = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } };
  it.each<[RenderDiffOptions, number]>([
    [{}, 250],
    // With an annotation, both halves of an unchanged row have their own code.
    [{ diffStyle: "split", annotations: [{ side: "deletions", ...mark }] }, 400],
    [{ expandUnchanged: true }, 5000],
  ])("are those of its line in the whole file with %j", async (options, least) => {
    let compared = 0;
    for (const file of commitDiffs().filter(({ type }) => type === "change")) {
      const [rows, wholes] = await rowsAndWholes(file, options);
      expect(rows, file.name).toEqual(wholes);
      compared += rows.length;
    }
    expect(compared).toBeGreaterThan(least);
  });
});

/** A change on the last line of a file with this many lines. */
function longDiff(lines: number): FileDiffMetadata {
  const start = "a\n".repeat(lines - 1);
  return diff(`${start}a\n`, `${start}b\n`, "a.txt");
}

describe("wholeFileMaxLines", () => {
  /** Two hunks in a comment of 30 lines, which only the whole file shows to be one. */
  const before = ["/*", ...Array.from({ length: 28 }, (_, index) => `let a${index};`), "*/", ""];
  const after = before.with(8, "let b = 1;").with(22, "let c = 2;");
  const old = { name: "a.rs", contents: before.join("\n") };
  /** Shorter than the old version by one line, which is in the second hunk. */
  const now = { name: "a.rs", contents: after.toSpliced(23, 1).join("\n") };

  it("colors a file hunk by hunk when its longer version has more lines", async () => {
    for (const file of [diffFiles(old, now), diffFiles(now, old)]) {
      const whole = await render(file, { wholeFileMaxLines: 30 });
      const hunks = await render(file, { wholeFileMaxLines: 29 });

      expect([colors(whole), colors(hunks)]).toEqual([[null], ["patch"]]);
      expect(texts(whole, ".ldf-t-keyword")).toEqual([]);
      expect(texts(hunks, ".ldf-t-keyword").length).toBeGreaterThan(10);
      expect(rowTexts(hunks)).toEqual(rowTexts(whole));
    }
  });

  it("gives the HTML of the patch alone but for the headings, with and without loadDiffFiles", async () => {
    const annotations = [
      { side: "additions", start: { line: 23, column: 4 }, end: { line: 23, column: 5 } },
    ] as const;
    for (const options of [{}, { diffStyle: "split" }] as const) {
      const files = parsePatch(commitPatch);
      const limited = { ...options, loadDiffFiles, wholeFileMaxLines: 0 };
      const [loaded, alone] = [await render(files, limited), await render(files, options)];
      expect(withoutHeadings(loaded).innerHTML).toBe(withoutHeadings(alone).innerHTML);

      const whole = await render(diffFiles(old, now), { ...options, annotations });
      const hunks = await render(diffFiles(old, now), {
        ...options,
        annotations,
        wholeFileMaxLines: 0,
      });
      expect(texts(hunks, ".ldf-range")).toEqual(["c"]);
      expect(rowTexts(hunks)).toEqual(rowTexts(whole));
    }
  });

  it("does not apply to a file that is shown in full", async () => {
    const empty = { name: "a.rs", contents: "" };
    const all = { wholeFileMaxLines: 0 };
    const page = await render([diffFiles(empty, now), diffFiles(old, empty)], all);
    expect(colors(page)).toEqual([null, null]);
    expect(texts(page, ".ldf-t-keyword")).toEqual([]);

    const expanded = await render(diffFiles(old, now), { ...all, expandUnchanged: true });
    expect(colors(expanded)).toEqual([null]);
    expect(texts(expanded, ".ldf-t-keyword")).toEqual([]);
  });

  it("is 10,000 lines unless you say otherwise", async () => {
    expect(colors(await render([longDiff(10_000), longDiff(10_001)]))).toEqual([null, "patch"]);
    expect(colors(await render(longDiff(10_001), { wholeFileMaxLines: Infinity }))).toEqual([null]);
  });
});

/** Whole files that put the lines of a patch where its hunks say. */
function loadFromPatch({ name, hunks, ...file }: FileDiffMetadata): FileDiffLoadedFiles {
  const old: string[] = [];
  const now: string[] = [];
  for (const hunk of hunks) {
    while (old.length < hunk.deletionStart - 1) old.push("filler\n");
    while (now.length < hunk.additionStart - 1) now.push("filler\n");
    const { deletionLineIndex, deletionCount, additionLineIndex, additionCount } = hunk;
    old.push(...file.deletionLines.slice(deletionLineIndex, deletionLineIndex + deletionCount));
    now.push(...file.additionLines.slice(additionLineIndex, additionLineIndex + additionCount));
  }
  return {
    oldFile: { name, contents: old.join("") },
    newFile: { name, contents: now.join("") },
  };
}

/** The rows of one side of a split view that have a line number or a hunk header. */
function sideTexts(rows: readonly Element[]): string[] {
  return rows
    .filter((row) => !row.matches(".ldf-empty, .ldf-note"))
    .map((row) => `${texts(row, ".ldf-number").join("")}|${codeText(row)}`);
}

/** What one side of a split view shows of the rows of a patch. */
function patchSide(rows: readonly string[], side: 0 | 1): string[] {
  return rows.flatMap((row) => {
    const parts = row.split("|");
    const code = parts.slice(2).join("|");
    if (code.startsWith(" @@")) return [side === 0 ? `|${code}` : "| "];
    return parts[side] === "" ? [] : [`${parts[side]}|${code}`];
  });
}

describe("split view", () => {
  it("puts the two sides of git's patch beside each other", async () => {
    const expected = patchRows(commitPatch);
    const page = withoutHeadings(await render(commitDiffs(), { diffStyle: "split" }));
    const side = (selector: string): string[] =>
      sideTexts([...page.querySelectorAll(`.ldf-scroll:${selector} .ldf-row`)]);

    expect(side("first-child")).toEqual(patchSide(expected, 0));
    expect(side("last-child")).toEqual(patchSide(expected, 1));
    for (const split of page.querySelectorAll(".ldf-split")) {
      const [left, right] = [...split.children].map((column) => texts(column, ".ldf-row"));
      expect(left).toHaveLength(right?.length ?? 0);
    }
  });

  it("fills the shorter side of a change with empty rows", async () => {
    const page = await render(diff("a\nb\nc\nkeep\n", "x\nkeep\nnew", "a.unknown"), {
      diffStyle: "split",
      overflow: "wrap",
    });

    expect(
      [...page.querySelectorAll(".ldf-split")].map((pair) =>
        [...pair.children]
          .map((row) => `${texts(row, ".ldf-number").join("")}${codeText(row)}`)
          .join(" / "),
      ),
    ).toEqual([
      " @@ -1,4 +1,3 @@ /  ",
      "1-a / 1+x",
      "2-b /  ",
      "3-c /  ",
      "4 keep / 2 keep",
      "  / 3+new",
      "  /  No newline at end of file",
    ]);
  });
});

/** The marked words of each changed row, with the row's sign in front. */
async function words(before: string, after: string, name?: string): Promise<string[]> {
  const page = await render(diff(before, after, name));
  const rows = [...page.querySelectorAll(".ldf-removed, .ldf-added")];
  return rows.map((row) => {
    const kind = row.matches(".ldf-removed") ? "minus" : "plus";
    const marked = texts(row, `.ldf-t-diff-${kind}-word`);
    expect(row.querySelectorAll("[class$='-word']")).toHaveLength(marked.length);
    return [kind === "minus" ? "-" : "+", ...marked].join("|");
  });
}

describe("changed words", () => {
  it("marks what differs between a removed line and the one that replaces it", async () => {
    expect(await words("let a = old(1);\n", "let a = new(1, 2);\n")).toEqual([
      "-|old",
      "+|new|, 2",
    ]);
  });

  it("pairs lines by the words they share and not by their position", async () => {
    expect(
      await words(
        "const user = load();\nsave(user);\n",
        "// Wait for the user.\nconst user = await load();\nsave(user, now);\n",
        "a.ts",
      ),
    ).toEqual(["-", "-", "+", "+|await ", "+|, now"]);
  });

  it("keeps words whole in Cyrillic and Chinese", async () => {
    expect(await words("// один старый мир\n", "// один новый мир\n")).toEqual([
      "-|старый",
      "+|новый",
    ]);
    expect(await words("// 你好 世界 一\n", "// 你好 朋友 一\n")).toEqual(["-|世界", "+|朋友"]);
  });

  // Lumis compares a virama (U+094D) on its own, so one in both words counts as unchanged.
  it("shows the gap that Lumis leaves at a virama in both words", async () => {
    expect(await words("// यह हिन्दी पाठ है\n", "// यह संस्कृत पाठ है\n")).toEqual([
      "-|हिन|दी",
      "+|संस|कृत",
    ]);
    expect(await words("// यह हिन्दी पाठ है\n", "// यह मराठी पाठ है\n")).toEqual([
      "-|हिन्दी",
      "+|मराठी",
    ]);
    expect(await words("// यह पुराना पाठ है\n", "// यह नया पाठ है\n")).toEqual(["-|पुराना", "+|नया"]);
  });

  it("compares lines that look like the markers of a patch", async () => {
    expect(await words("-- old comment\n", "-- new comment\n", "a.unknown")).toEqual([
      "-|old",
      "+|new",
    ]);
    expect(await words("@@ -1 +1 @@ a\n", "@@ -1 +2 @@ a\n", "a.unknown")).toEqual(["-|1", "+|2"]);
    expect(await words("> a b 1\r\n", "> a b 2\r\n", "a.unknown")).toEqual(["-|1", "+|2"]);
  });

  it("does not compare lines of separate changes", async () => {
    expect(await words("same words 1\nkeep\n", "keep\nsame words 2\n", "a.unknown")).toEqual([
      "-",
      "+",
    ]);
  });

  it("marks each of several changes on its own lines", async () => {
    const before = "é = 1\nkeep\nfoo(ü, 1)\n";
    const after = "é = 2\nkeep\nfoo(ü, 2)\n";

    expect(await words(before, after, "a.unknown")).toEqual(["-|1", "+|2", "-|1", "+|2"]);
  });

  it("marks nothing when turned off", async () => {
    const html = await renderDiff(diff("a 1\n", "a 2\n"), { lineDiffType: "none" });

    expect(html).not.toContain("-word");
  });
});

describe("buildDiffCss", () => {
  it("switches a token's color, and keeps the light one for older browsers", () => {
    const css = buildDiffCss({
      light: { ...light, highlights: { keyword: { fg: "#111111" }, comment: { fg: "#222222" } } },
      dark: { ...dark, highlights: { keyword: { fg: "#eeeeee" }, comment: { fg: "#222222" } } },
    });

    expect(css).toContain(
      ".ldf-t-keyword { color: #111111; color: light-dark(#111111, #eeeeee); }",
    );
    expect(css).toContain(".ldf-t-comment { color: #222222; }");
  });

  it("gives a scope that one theme lacks the style of its parent scope", () => {
    const css = buildDiffCss({
      light: { ...light, highlights: { string: { fg: "#111111" } } },
      dark: { ...dark, highlights: { "string.regexp": { fg: "#eeeeee" } } },
    });

    expect(css).toContain(
      ".ldf-t-string-regexp { color: #111111; color: light-dark(#111111, #eeeeee); }",
    );
    expect(css).toContain(
      ".ldf-t-string { color: #111111; color: light-dark(#111111, currentcolor); }",
    );
  });

  it("applies bold and italic only when both themes agree", () => {
    const css = buildDiffCss({
      light: { ...light, highlights: { type: { bold: true, italic: true } } },
      dark: { ...dark, highlights: { type: { bold: true } } },
    });

    expect(css).toContain(".ldf-t-type { font-weight: bold; }");
  });

  it("uses the theme's background for a change that has no text color", () => {
    const highlights = { "diff.plus": { bg: "#00ff00" }, "diff.minus": { fg: "#ff0000" } };
    const css = buildDiffCss({ light: { ...light, highlights }, dark: { ...dark, highlights } });

    expect(css).toContain("--lumis-diffs-added-bg: #00ff00;");
    expect(css).toContain(
      "--lumis-diffs-removed-bg: color-mix(in srgb, #ff0000 15%, var(--lumis-diffs-bg));",
    );
  });
});
