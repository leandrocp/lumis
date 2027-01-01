// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { attach } from "../src/attach.js";
import type { AttachedDiff, DiffLineAnnotation, SelectedLineRange } from "../src/attach.js";
import { diffFiles, parsePatch, renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation, FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { drawn } from "./drawn.js";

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
    expect(() => comment(page, [on("additions", 1)])).toThrow("need the name of their file");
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
    diff.setLineAnnotations([on("additions", 2, "above"), first, on("additions", 2, "below")]);
    expect(element?.parentElement?.textContent).toBe("[above][additions 2][below]");
    expect(page.querySelector(".ldf-comments > p + p")).toBe(element);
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
        symbol: null,
      },
    ]);
  });

  it("name the innermost definition in the version of the line", async () => {
    const before = "class A {\n  old() {\n    a();\n  }\n  b = 1; c = 2;\n}\nend();\n";
    const after = before.replace("old() {\n    a();", "'&quot;<b>'() {\n    bee();");
    const file = diffFiles({ name: "a.ts", contents: before }, { name: "a.ts", contents: after });
    const named: Record<string, unknown[]> = {};
    for (const [name, options] of Object.entries(VIEWS)) {
      const page = await render(file, { ...options, expandUnchanged: true });
      const symbols: unknown[] = [];
      attach(page, {
        onLineClick: ({ symbol }) => void symbols.push(symbol),
        onTokenClick: ({ symbol }) => void symbols.push(symbol?.path.at(-1) ?? null),
      });
      for (const text of ["class A {", "a();", "bee();", "b = 1; c = 2;", "end();"]) {
        rowOf(page, text).querySelector<HTMLElement>(".ldf-code")?.click();
      }
      token(page, "bee").click();
      named[name] = symbols;
    }
    const all = [
      { path: ["A"], kind: "class" },
      { path: ["A", "old"], kind: "method" },
      { path: ["A", "'&quot;<b>'"], kind: "method" },
      // Two fields share the line, so it belongs to the class.
      { path: ["A"], kind: "class" },
      null,
      "'&quot;<b>'",
      { path: ["A", "'&quot;<b>'"], kind: "method" },
    ];
    expect(named).toEqual({ unified: all, split: all, "split that wraps": all });
  });

  it("have no definition with disableSymbols, or where a syntax error makes it a guess", async () => {
    const broken = "function bad() {\n  let = ;\n  a();\n}\n";
    const file = diffFiles(
      { name: "a.ts", contents: broken },
      { name: "a.ts", contents: broken.replace("a();", "b();") },
    );
    const fixed = diffFiles(
      { name: "a.ts", contents: "function f() {\n  a();\n}\n" },
      { name: "a.ts", contents: "function f() {\n  b();\n}\n" },
    );
    const symbols: unknown[] = [];
    const clickIn = async (
      input: FileDiffMetadata,
      options: RenderDiffOptions = {},
    ): Promise<void> => {
      const page = await render(input, options);
      attach(page, { onLineClick: ({ symbol }) => void symbols.push(symbol) });
      rowOf(page, "b();").querySelector<HTMLElement>(".ldf-code")?.click();
      expect(page.querySelectorAll("[data-lumis-diffs-new-definitions]")).toHaveLength(
        options.disableSymbols === true ? 0 : 1,
      );
    };
    await clickIn(file);
    await clickIn(fixed, { disableSymbols: true });
    await clickIn(fixed);
    expect(symbols).toEqual([null, null, { path: ["f"], kind: "function" }]);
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
});

/** The selected rows of a page, by their code. */
function selectedCode(page: Element): string[] {
  return [...page.querySelectorAll(".ldf-selected")].map((row) => code(row));
}

/** Clicks the number of the row with this code. `index` picks a half of a split row. */
function clickNumber(page: Element, text: string, keys: MouseEventInit = {}, index = 0): void {
  const rows = [...page.querySelectorAll(".ldf-row")].filter((row) => code(row) === text);
  const cell = [...(rows[index]?.querySelectorAll(".ldf-number") ?? [])].at(-1);
  if (cell == null) throw new Error(`No number for ${text}`);
  cell.dispatchEvent(new MouseEvent("click", { bubbles: true, ...keys }));
}

function press(key: string, keys: KeyboardEventInit = {}): void {
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...keys }),
  );
}

/** What a screen reader says for the focused number. */
function focused(): string {
  const { ariaLabel = null, ariaPressed = null } = document.activeElement ?? {};
  return `${ariaLabel ?? "nothing"}${ariaPressed === "true" ? ", pressed" : ""}`;
}

const SHIFT = { shiftKey: true };
const CTRL = { ctrlKey: true };

describe("line selection", () => {
  type Call = [SelectedLineRange | null, readonly SelectedLineRange[]];

  /** A page with a selection, and what `onLineSelected` got. */
  async function selectable(
    options: RenderDiffOptions = {},
    input: FileDiffMetadata | readonly FileDiffMetadata[] = change(),
  ): Promise<{ page: HTMLElement; diff: AttachedDiff<never>; calls: Call[] }> {
    const page = await render(input, options);
    document.body.replaceChildren(page);
    const calls: Call[] = [];
    const diff = attach<never>(page, {
      enableLineSelection: true,
      onLineSelected: (range, ranges) => void calls.push([range, ranges]),
    });
    return { page, diff, calls };
  }

  it("selects a line by its number, and takes it away again", async () => {
    const { page, calls } = await selectable();
    clickNumber(page, "X;");
    expect(selectedCode(page)).toEqual(["X;"]);
    rowOf(page, "a;").querySelector<HTMLElement>(".ldf-code")?.click();
    clickNumber(page, "X;");

    expect(selectedCode(page)).toEqual([]);
    const range = { start: 2, side: "additions", end: 2, name: "a.ts" };
    expect(calls).toEqual([
      [range, [range]],
      [null, []],
    ]);
  });

  it("extends from the first line in both directions with Shift", async () => {
    const { page, calls } = await selectable();
    clickNumber(page, "X;");
    clickNumber(page, "d2;", SHIFT);
    expect(selectedCode(page)).toEqual(["X;", "d;", "d2;"]);
    clickNumber(page, "b;", SHIFT);
    expect(selectedCode(page)).toEqual(["b;", "c;", "X;"]);

    expect(calls.map(([range]) => range)).toEqual([
      { start: 2, side: "additions", end: 2, name: "a.ts" },
      { start: 2, side: "additions", end: 4, name: "a.ts" },
      { start: 2, side: "deletions", end: 2, endSide: "additions", name: "a.ts" },
    ]);
  });

  it("stays on one side of a split view, unless the range has both", async () => {
    for (const options of [VIEWS.split, VIEWS["split that wraps"]]) {
      const { page } = await selectable(options);
      clickNumber(page, "b;");
      clickNumber(page, "d;", SHIFT);
      expect(selectedCode(page)).toEqual(["b;", "c;", "d;"]);

      clickNumber(page, "d2;", SHIFT);
      expect(selectedCode(page).toSorted()).toEqual(["X;", "b;", "c;", "d2;", "d;", "d;"]);

      clickNumber(page, "a;", {}, 1);
      clickNumber(page, "d2;", SHIFT);
      expect(selectedCode(page)).toEqual(["a;", "X;", "d;", "d2;"]);
    }
  });

  it("holds more than one range with Ctrl or ⌘", async () => {
    const { page, calls } = await selectable();
    clickNumber(page, "a;");
    clickNumber(page, "X;", CTRL);
    clickNumber(page, "d2;", SHIFT);
    clickNumber(page, "e;", { metaKey: true });
    expect(selectedCode(page)).toEqual(["a;", "X;", "d;", "d2;", "e;"]);
    expect(calls.at(-1)?.[1].map(({ start, end }) => [start, end])).toEqual([
      [1, 1],
      [2, 4],
      [5, 5],
    ]);

    clickNumber(page, "d;", CTRL);
    expect(selectedCode(page)).toEqual(["a;", "e;"]);
  });

  it("takes the definition around a line with Alt, by mouse and by keyboard", async () => {
    const before = "f();\nclass A {\n  old() {\n    a();\n  }\n\n  kept() {}\n}\n";
    const after = before.replace("  old() {\n    a();", "  now() {\n    b();\n    c();");
    const file = diffFiles({ name: "a.ts", contents: before }, { name: "a.ts", contents: after });
    const now = ["now() {", "b();", "c();", "}"];
    const ALT = { altKey: true };
    for (const options of Object.values(VIEWS)) {
      const { page, calls } = await selectable(options, file);
      clickNumber(page, "c();", ALT);
      expect(selectedCode(page)).toEqual(now);
      expect(calls).toEqual([
        [{ start: 3, side: "additions", end: 6, name: "a.ts" }, [expect.anything()]],
      ]);
      // A second time changes nothing, and Ctrl adds another one.
      clickNumber(page, "b();", ALT);
      expect(selectedCode(page)).toEqual(now);
      clickNumber(page, "kept() {}", { ...ALT, ...CTRL }, options === VIEWS.unified ? 0 : 1);
      expect(selectedCode(page)).toEqual([...now, "kept() {}"]);
      // Without a definition, it takes the line.
      clickNumber(page, "f();", ALT);
      expect(selectedCode(page)).toEqual(["f();"]);

      clickNumber(page, "a();");
      press("Enter", ALT);
      expect(calls.at(-1)?.[0]).toMatchObject({ start: 3, side: "deletions", end: 5 });
      expect(selectedCode(page)).toEqual(expect.arrayContaining(["old() {", "a();", "}"]));
      // Shift goes on from the first line of it.
      clickNumber(page, "class A {", SHIFT);
      expect(calls.at(-1)?.[0]).toMatchObject({ start: 2 });
    }
  });

  it("takes the comment above a definition with it, from either", async () => {
    const before = "start();\n\n// One.\nfunction f() {\n  a();\n}\n";
    const file = diffFiles(
      { name: "a.ts", contents: before },
      { name: "a.ts", contents: before.replace("a();", "b();") },
    );
    for (const text of ["// One.", "b();"]) {
      const { page, calls } = await selectable({}, file);
      clickNumber(page, text, { altKey: true });
      expect(calls.at(-1)?.[0]).toEqual({ start: 3, side: "additions", end: 6, name: "a.ts" });
    }
  });

  it("takes the lines of a definition that the diff shows", async () => {
    const before = `function f() {\n  a();\n${"  b();\n".repeat(20)}}\n`;
    const file = diffFiles(
      { name: "a.ts", contents: before },
      { name: "a.ts", contents: before.replace("a", "c") },
    );
    const { page, calls } = await selectable({}, file);
    clickNumber(page, "c();", { altKey: true });
    expect(selectedCode(page)).toEqual(["function f() {", "a();", "c();", "b();", "b();", "b();"]);
    expect(calls.at(-1)?.[0]).toMatchObject({ start: 1, end: 5 });

    const plain = await selectable({ disableSymbols: true }, file);
    clickNumber(plain.page, "c();", { altKey: true });
    expect(selectedCode(plain.page)).toEqual(["c();"]);
  });

  it("shows the ranges that you give it, without a call", async () => {
    const { page, diff, calls } = await selectable();
    diff.setSelectedLines({ start: 3, end: 4 });
    expect(selectedCode(page)).toEqual(["d;", "d2;"]);
    diff.setSelectedLines([
      { start: 2, side: "deletions", end: 3 },
      { start: 5, end: 99 },
    ]);
    expect(selectedCode(page)).toEqual(["b;", "c;", "e;"]);
    diff.setSelectedLines({ start: 50, end: 99 });
    expect(selectedCode(page)).toEqual([]);
    expect(calls).toEqual([]);

    const fixed = await render(change());
    attach(fixed, { selectedLines: { start: 1, end: 1 } });
    expect(selectedCode(fixed)).toEqual(["a;"]);
    clickNumber(fixed, "e;");
    expect(selectedCode(fixed)).toEqual(["a;"]);
    expect(fixed.querySelectorAll("[tabindex]")).toHaveLength(0);
  });

  it("is one stop for the Tab key, which the arrows move", async () => {
    const { page, calls } = await selectable();
    const stops = page.querySelectorAll<HTMLElement>("[tabindex]");
    expect(stops).toHaveLength(1);

    stops[0]?.focus();
    expect(focused()).toBe("line 1");
    press("ArrowDown");
    expect(focused()).toBe("old line 2");
    press("Enter");
    expect(focused()).toBe("old line 2, pressed");
    press("ArrowDown", SHIFT);
    press("ArrowDown", SHIFT);
    expect(selectedCode(page)).toEqual(["b;", "c;", "X;"]);
    press("ArrowDown");
    press(" ", CTRL);
    expect(calls.at(-1)?.[1]).toHaveLength(2);
    press("Escape");
    expect(calls.at(-1)).toEqual([null, []]);
    press("x");
    expect(focused()).toBe("line 3");
    expect(page.querySelectorAll("[tabindex]")).toHaveLength(1);
  });

  it("goes on in the next file with the arrows, and starts a range with Shift", async () => {
    const { page } = await selectable({}, [change("a.ts"), change("b.ts")]);
    clickNumber(page, "d2;");
    press("ArrowDown");
    expect(focused()).toBe("line 5");
    press("ArrowDown");
    expect(focused()).toBe("line 1");
    press("ArrowDown", SHIFT);
    expect(selectedCode(page)).toEqual(["a;", "b;"]);
    press("ArrowUp");
    press("ArrowUp");
    expect(focused()).toBe("line 5");
  });

  it("goes from side to side in a split view and skips closed folds", async () => {
    const folds: RenderDiffOptions["folds"] = [{ side: "additions", lines: [1, 2], label: "x" }];
    for (const options of [VIEWS.split, VIEWS["split that wraps"]]) {
      const { page } = await selectable({ ...options, folds });
      const stop = page.querySelector<HTMLElement>("[tabindex]");
      // The rows of lines 1 and 2 are closed, and line 3 has no new side.
      stop?.focus();
      expect(focused()).toBe("old line 3");
      press("ArrowRight");
      expect(document.activeElement).toBe(stop);
      press("ArrowDown");
      press("ArrowRight");
      expect(focused()).toBe("line 3");
      press("ArrowUp");
      expect(focused()).toBe("line 3");
      press("ArrowDown");
      expect(focused()).toBe("line 4");
      press("ArrowLeft");
      expect(focused()).toBe("line 4");
    }
  });

  it("leaves the HTML as it was after cleanUp", async () => {
    const page = await render(change());
    const html = page.outerHTML;
    const diff = attach(page, { enableLineSelection: true, selectedLines: { start: 1, end: 3 } });
    clickNumber(page, "X;", CTRL);
    expect(page.outerHTML).not.toBe(html);
    diff.cleanUp();
    expect(page.innerHTML).toBe(html.replaceAll(/^<div>|<\/div>$/gu, ""));
    clickNumber(page, "X;");
    expect(selectedCode(page)).toEqual([]);
  });
});

// jsdom has no popovers and no layout to scroll.
if (!("showPopover" in HTMLElement.prototype)) {
  Object.assign(HTMLElement.prototype, { showPopover: () => {}, scrollIntoView: () => {} });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
}

/** The message on the page. */
function shownMessage(): string | null {
  return document.querySelector(".ldf-message")?.textContent ?? null;
}

function rangeWith(
  message: string,
  [startLine, startColumn]: [number, number],
  [endLine, endColumn]: [number, number],
): DiffCodeAnnotation {
  return {
    side: "additions",
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
    message,
  };
}

describe("messages of ranges", () => {
  const annotations = [rangeWith("outer", [1, 9], [2, 5]), rangeWith("<inner>", [1, 10], [1, 11])];

  async function annotated(): Promise<{ page: HTMLElement; ranges: HTMLElement[] }> {
    const page = await render(
      diffFiles(
        { name: "a.ts", contents: "" },
        { name: "a.ts", contents: 'send("one two", b);\nlet c = 1;\n' },
      ),
      { annotations },
    );
    document.body.replaceChildren(page);
    return { page, ranges: [...page.querySelectorAll<HTMLElement>(".ldf-range")] };
  }

  it("show while the mouse is on the range or the message", async () => {
    const { page, ranges } = await annotated();
    attach(page, {});
    const [outer, inner, secondLine] = ranges;
    if (outer == null || inner == null || secondLine == null) throw new Error("No ranges");

    pointerTo(outer.firstElementChild ?? outer);
    expect(shownMessage()).toBe("outer");
    pointerTo(inner);
    expect(shownMessage()).toBe("<inner>\nouter");
    pointerTo(page.querySelector(".ldf-message") ?? page);
    expect(shownMessage()).toBe("<inner>\nouter");
    pointerTo(rowOf(page, "let c = 1;"));
    expect(shownMessage()).toBeNull();
    pointerTo(secondLine);
    expect(shownMessage()).toBe("outer");
    page.dispatchEvent(new MouseEvent("pointerleave"));
    expect(shownMessage()).toBeNull();
  });

  it("show with the focus, which stops once for each range, until Escape", async () => {
    const { page, ranges } = await annotated();
    const html = page.innerHTML;
    const diff = attach(page, {});
    expect(ranges.map(({ tabIndex }) => tabIndex)).toEqual([0, 0, -1]);

    ranges[0]?.focus();
    expect(shownMessage()).toBe("outer");
    expect(ranges[0]?.getAttribute("aria-describedby")).toBe(
      page.querySelector(".ldf-message")?.id,
    );
    if (ranges[1] != null) pointerTo(ranges[1]);
    pointerTo(rowOf(page, "let c = 1;"));
    expect(shownMessage()).toBe("outer");
    press("Escape");
    expect(shownMessage()).toBeNull();
    ranges[1]?.focus();
    expect(shownMessage()).toBe("<inner>\nouter");
    ranges[1]?.blur();
    expect(shownMessage()).toBeNull();

    diff.cleanUp();
    expect(page.innerHTML).toBe(html);
  });
});

/** Copies what is selected, and gives what the page put into the clipboard. */
function copied(target: Element): string | null {
  const data = new Map<string, string>();
  const event = new Event("copy", { bubbles: true, cancelable: true });
  Object.assign(event, {
    clipboardData: { setData: (type: string, text: string) => data.set(type, text) },
  });
  target.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(data.size > 0);
  expect([...data.keys()].filter((type) => type !== "text/plain")).toEqual([]);
  return data.get("text/plain") ?? null;
}

describe("copy", () => {
  it("puts plain text into the clipboard, also when the selection starts outside", async () => {
    const page = await render(change());
    const before = document.createElement("p");
    before.textContent = "Before";
    document.body.replaceChildren(before, page);
    await drawn();
    const diff = attach(page, {});

    getSelection()?.selectAllChildren(rowOf(page, "X;").querySelector(".ldf-code") ?? page);
    expect(copied(page)?.trim()).toBe("X;");
    getSelection()?.selectAllChildren(document.body);
    expect(copied(document.body)).toContain("Before");
    getSelection()?.selectAllChildren(before);
    expect(copied(before)).toBeNull();

    getSelection()?.selectAllChildren(page);
    diff.cleanUp();
    expect(copied(page)).toBeNull();
  });

  it("leaves everything to the browser with disablePlainTextCopy", async () => {
    const page = await render(change());
    document.body.replaceChildren(page);
    await drawn();
    attach(page, { disablePlainTextCopy: true });

    getSelection()?.selectAllChildren(page);
    expect(copied(page)).toBeNull();
  });

  it("leaves a selection inside a comment to the browser", async () => {
    const page = await render(change());
    document.body.replaceChildren(page);
    await drawn();
    comment(page, [on("additions", 2)]);
    const text = page.querySelector(".ldf-comments > p");
    if (text == null) throw new Error("No comment");

    getSelection()?.selectAllChildren(text);
    expect(copied(text)).toBeNull();
    getSelection()?.selectAllChildren(page);
    expect(copied(page)).toContain("[additions 2]");
  });
});
