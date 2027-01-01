// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import { attach } from "../src/attach.js";
import type { AttachedDiff, DiffLineAnnotation } from "../src/attach.js";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { scopeOf, tokenClass } from "../src/token-class.js";

/** `b;` and `c;` become `X;`, and `d2;` is new. */
function change(name = "a.ts"): FileDiffMetadata {
  return diffFiles(
    { name, contents: "a;\nb;\nc;\nd;\ne;\n" },
    { name, contents: "a;\nX;\nd;\nd2;\ne;\n" },
  );
}

async function render(
  input: FileDiffMetadata | readonly FileDiffMetadata[],
  options: RenderDiffOptions = {},
): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(input, options);
  return page;
}

type Comment = DiffLineAnnotation<string>;

function on(
  side: Comment["side"],
  lineNumber: number,
  metadata = `${side} ${lineNumber}`,
): Comment {
  return { side, lineNumber, metadata };
}

function note({ metadata }: Comment): HTMLElement {
  const element = document.createElement("p");
  element.textContent = `[${metadata}]`;
  return element;
}

function comment(
  page: HTMLElement,
  lineAnnotations: readonly Comment[] = [],
): AttachedDiff<string> {
  return attach(page, { lineAnnotations, renderAnnotation: note });
}

const VIEWS = {
  unified: {},
  split: { diffStyle: "split" },
  "split that wraps": { diffStyle: "split", overflow: "wrap" },
} as const satisfies Record<string, RenderDiffOptions>;

/** The rows as they are on the screen, where the halves of a split row are in one string. */
function screen(parent: Element): string[] {
  return [...parent.children].flatMap((child) => {
    if (child.matches(".ldf-comments")) return [child.textContent];
    if (child.matches(".ldf-header, .ldf-summary")) return [];
    if (child.matches(".ldf-row")) return [code(child)];
    if (!child.matches(".ldf-split")) return screen(child);
    const [left = [], right = []] = [...child.children].map((half) =>
      half.matches(".ldf-row")
        ? [code(half)]
        : [...half.querySelectorAll(".ldf-row")].map((row) => code(row)),
    );
    return left.map((text, index) => `${text}|${right[index] ?? ""}`);
  });
}

function code(row: Element): string {
  return row.querySelector(".ldf-code")?.textContent.trim() ?? "";
}

describe("comment rows", () => {
  it("go under the line of their side in every view", async () => {
    const comments = [
      on("additions", 2),
      on("deletions", 3),
      on("deletions", 4),
      on("additions", 5),
    ];
    const screens: Record<string, string[]> = {};
    for (const [name, options] of Object.entries(VIEWS)) {
      const page = await render(change(), options);
      comment(page, comments);
      screens[name] = screen(page).slice(1);
    }
    const split = [
      "a;|a;",
      "b;|X;",
      "[additions 2]",
      "c;|",
      "[deletions 3]",
      "d;|d;",
      "[deletions 4]",
      "|d2;",
      "e;|e;",
      "[additions 5]",
    ];

    expect(screens).toEqual({
      unified: [
        "a;",
        "b;",
        "c;",
        "[deletions 3]",
        "X;",
        "[additions 2]",
        "d;",
        "[deletions 4]",
        "d2;",
        "e;",
        "[additions 5]",
      ],
      split,
      "split that wraps": split,
    });
  });

  it("stack in one row when they are on both sides of it", async () => {
    for (const options of Object.values(VIEWS)) {
      const page = await render(change(), options);
      comment(page, [
        on("additions", 3, "new"),
        on("deletions", 4, "old"),
        on("additions", 3, "2"),
      ]);

      expect(screen(page)).toContain("[new][old][2]");
      expect(page.querySelectorAll(".ldf-comments")).toHaveLength(1);
    }
  });

  it("find lines without visible numbers, in folds and between hunks", async () => {
    const contents = Array.from({ length: 20 }, (_, index) => `${index + 1};\n`).join("");
    const file = diffFiles(
      { name: "a.ts", contents },
      { name: "a.ts", contents: contents.replace("10;", "ten;") },
    );
    for (const options of Object.values(VIEWS)) {
      const page = await render(file, {
        ...options,
        disableLineNumbers: true,
        expandUnchanged: true,
        folds: [{ side: "additions", lines: [11, 12], label: "x" }],
      });
      comment(page, [on("deletions", 3), on("additions", 11)]);

      const folds = [...page.querySelectorAll(".ldf-fold")].map((fold) => screen(fold));
      expect(folds[0]?.slice(2, 4)).toEqual([expect.stringContaining("3;"), "[deletions 3]"]);
      expect(folds[1]?.slice(0, 2)).toEqual([expect.stringContaining("11;"), "[additions 11]"]);
    }
  });

  it("go above the first row for line 0, also in a file without rows", async () => {
    const comments = [on("additions", 0)];
    const page = await render(change());
    comment(page, comments);
    expect(page.querySelector(".ldf-header + .ldf-comments")?.textContent).toBe("[additions 0]");

    const bare = await render(change(), { disableFileHeader: true });
    comment(bare, comments);
    expect(bare.querySelector(".ldf-file > .ldf-comments:first-child")).not.toBeNull();

    const renamed = await render(
      parsePatch(
        "diff --git a/a.ts b/b.ts\nsimilarity index 100%\nrename from a.ts\nrename to b.ts\n",
      ),
    );
    comment(renamed, comments);
    expect(renamed.querySelector(".ldf-header + .ldf-comments")).not.toBeNull();
  });

  it("find their file by name, and throw when they cannot", async () => {
    const page = await render([change('a "1".ts'), change("b.ts")]);
    comment(page, [{ ...on("additions", 1), name: 'a "1".ts' }]);

    const files = [...page.querySelectorAll(".ldf-file")];
    expect(files.map((file) => file.querySelectorAll(".ldf-comments").length)).toEqual([1, 0]);
    expect(() => comment(page, [on("additions", 1)])).toThrow("needs the name of its file");
    expect(() => comment(page, [{ ...on("additions", 1), name: "c.ts" }])).toThrow("no file c.ts");
  });

  it("leave out a line that the diff does not show, and an annotation without an element", async () => {
    const page = await render(change());
    const html = page.innerHTML;
    attach(page, {
      lineAnnotations: [on("additions", 99), on("additions", 1)],
      renderAnnotation: () => null,
    });
    comment(page, [on("deletions", 99)]);

    expect(page.innerHTML).toBe(html);
  });

  it("keep the element of an annotation that stays", async () => {
    const page = await render(change(), VIEWS.split);
    const [first, second] = [on("additions", 2), on("additions", 4)];
    const diff = comment(page, [first]);
    const element = page.querySelector(".ldf-comments > p");

    diff.setLineAnnotations([second, first]);
    expect(page.querySelectorAll(".ldf-comments > p")).toHaveLength(2);
    expect(page.querySelector(".ldf-comments > p")).toBe(element);
    diff.setLineAnnotations([second]);
    expect(element?.isConnected).toBe(false);
  });

  it("leave the HTML as it was, in whatever order they come and go", async () => {
    const all = [on("deletions", 1), on("deletions", 3), on("deletions", 4), on("additions", 4)];
    for (const options of Object.values(VIEWS)) {
      const page = await render(change(), options);
      const html = page.innerHTML;
      const rows = screen(page);
      const diff = comment(page);
      // Each number says which of the four are there.
      const sets = Array.from({ length: 16 }, (_, bits) =>
        all.filter((_annotation, index) => Math.floor(bits / 2 ** index) % 2 === 1),
      );
      for (const before of sets) {
        for (const after of sets) {
          diff.setLineAnnotations(before);
          diff.setLineAnnotations(after);
          const shown = screen(page).filter((text) => text.startsWith("["));
          expect(shown.toSorted()).toEqual(after.map(({ metadata }) => `[${metadata}]`).toSorted());
          expect(screen(page).filter((text) => !text.startsWith("["))).toEqual(rows);
        }
      }
      diff.cleanUp();
      expect(page.innerHTML).toBe(html);
    }
  });
});

/** The token with this text, in the first row that has one. */
function token(page: Element, text: string): HTMLElement {
  const found = [...page.querySelectorAll<HTMLElement>('[class^="ldf-t-"]')].find(
    (element) => element.textContent === text,
  );
  if (found == null) throw new Error(`No token ${text}`);
  return found;
}

function rowOf(page: Element, text: string): HTMLElement {
  const row = [...page.querySelectorAll<HTMLElement>(".ldf-row")].find(
    (element) => code(element) === text,
  );
  if (row == null) throw new Error(`No row ${text}`);
  return row;
}

function pointerTo(target: Element, from: Element | null = null): void {
  target.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: from }));
}

describe("events", () => {
  it("say which line was clicked, and whether on its number", async () => {
    const contents = Array.from({ length: 12 }, (_, index) => `${index + 1};\n`).join("");
    const file = diffFiles(
      { name: "a.ts", contents },
      { name: "b.ts", contents: contents.replace("2;\n", "two;\nmore;\n") },
    );
    const clicked: Record<string, unknown[]> = {};
    for (const [name, options] of Object.entries(VIEWS)) {
      const page = await render(file, { ...options, expandUnchanged: true });
      const lines: unknown[] = [];
      attach(page, {
        onLineClick: ({ annotationSide, lineNumber, lineType, numberColumn, ...rest }) => {
          lines.push([annotationSide, lineNumber, lineType, numberColumn, rest.name]);
          expect(rest.lineElement.contains(rest.numberElement)).toBe(true);
          expect(rest.numberElement.textContent).toBe(String(lineNumber));
        },
      });
      for (const text of ["2;", "more;", "3;", "9;"]) {
        rowOf(page, text).querySelector<HTMLElement>(".ldf-code")?.click();
      }
      rowOf(page, "two;").querySelector<HTMLElement>(".ldf-number")?.click();
      for (const row of page.querySelectorAll<HTMLElement>(".ldf-hunk, .ldf-empty")) row.click();
      clicked[name] = lines;
    }
    const changes = [
      ["deletions", 2, "change-deletion", false, "b.ts"],
      ["additions", 3, "change-addition", false, "b.ts"],
    ];
    const number = ["additions", 2, "change-addition", true, "b.ts"];
    // The first half of a split row with this text is the old line.
    const split = [
      ...changes,
      ["deletions", 3, "context", false, "b.ts"],
      ["deletions", 9, "context-expanded", false, "b.ts"],
      number,
    ];

    expect(clicked).toEqual({
      unified: [
        ...changes,
        ["additions", 4, "context", false, "b.ts"],
        ["additions", 10, "context-expanded", false, "b.ts"],
        number,
      ],
      split,
      "split that wraps": split,
    });
  });

  it("give the place, the scope and the language of a token", async () => {
    const page = await render(
      diffFiles(
        { name: "a.ts", contents: "" },
        { name: "a.ts", contents: 'const a = 1;\nlet t = "😀", name = call(2);\n' },
      ),
    );
    const tokens: unknown[] = [];
    attach(page, {
      onTokenClick: ({ tokenElement, ...props }, event) => {
        tokens.push(props);
        expect(tokenElement).toBe(event.target);
      },
    });
    token(page, "call").click();
    rowOf(page, "const a = 1;").click();

    expect(tokens).toEqual([
      {
        type: "token",
        side: "additions",
        lineNumber: 2,
        lineCharStart: 21,
        lineCharEnd: 25,
        tokenText: "call",
        scope: "function.call",
        language: "typescript",
        name: "a.ts",
      },
    ]);
  });

  it("tell once that the mouse comes to a token", async () => {
    const page = await render(
      diffFiles({ name: "a.ts", contents: "" }, { name: "a.ts", contents: "let a = 1;\n" }),
    );
    const entered: string[] = [];
    const diff = attach(page, { onTokenEnter: ({ tokenText }) => void entered.push(tokenText) });
    const [word, number] = [token(page, "let"), token(page, "1")];

    pointerTo(word);
    pointerTo(word, word);
    pointerTo(rowOf(page, "let a = 1;"), word);
    pointerTo(number, word);
    pointerTo(word, number);
    expect(entered).toEqual(["let", "1", "let"]);

    diff.cleanUp();
    pointerTo(number, word);
    expect(entered).toHaveLength(3);
  });

  it("ignore the click that ends a text selection", async () => {
    const page = await render(change());
    document.body.append(page);
    const lines: number[] = [];
    attach(page, { onLineClick: ({ lineNumber }) => void lines.push(lineNumber) });
    const row = rowOf(page, "X;");

    getSelection()?.selectAllChildren(row);
    row.click();
    expect(lines).toEqual([]);
    row.querySelector<HTMLElement>(".ldf-number")?.click();
    getSelection()?.removeAllRanges();
    row.click();
    expect(lines).toEqual([2, 2]);
    page.remove();
  });

  it("read every scope of Lumis back from its class", () => {
    const path = join(import.meta.dirname, "../../../../highlights.toml");
    const { scopes } = parse(readFileSync(path, "utf8"));
    if (!Array.isArray(scopes)) throw new TypeError(`${path} has no scopes`);
    const names = scopes.filter((scope) => typeof scope === "string");
    const element = document.createElement("span");

    expect(names.length).toBeGreaterThan(200);
    for (const scope of names) {
      element.className = tokenClass(scope);
      expect(scopeOf(element)).toBe(scope);
    }
  });
});
