/** Characters that change the order of the text behind them. It needs layout, so a browser. */
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { attach } from "../src/attach.js";
import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata, RenderDiffOptions } from "../src/index.js";
import { drawn } from "./drawn.js";
import { VIEWS } from "./touch-page.js";
import { AFTER, ATTACKS, BEFORE, CONTROLS, LEFT_TO_RIGHT_MARK } from "./trojan-source.js";

const HEBREW = "שלום עולם";
const ARABIC = "ملف جديد";

/** Pixels. */
const LINE_HEIGHT = 20;

/** Stands where a control character was. It is a neutral character of its own, as an image is. */
const NEUTRAL = "\uFFFC";

async function show(file: FileDiffMetadata, options: RenderDiffOptions = {}): Promise<HTMLElement> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(file, options);
  document.body.replaceChildren(page);
  await drawn();
  return page;
}

async function showLines(
  lines: readonly string[],
  options: RenderDiffOptions = {},
): Promise<HTMLElement> {
  const contents = `first;\n${lines.join("\n")}\n`;
  return show(diffFiles({ name: "a.ts", contents: "first;\n" }, { name: "a.ts", contents }), {
    lineDiffType: "none",
    ...options,
  });
}

/** The characters that an element shows, line by line from left to right, without its marks. */
function drawnText(element: Element): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const characters: { text: string; left: number; top: number }[] = [];
  while (walker.nextNode() != null) {
    const node = walker.currentNode;
    const code = node.textContent ?? "";
    for (let index = 0; index < code.length; index++) {
      const text = code.charAt(index);
      if ([...CONTROLS, LEFT_TO_RIGHT_MARK, NEUTRAL, "\n"].includes(text)) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      // WebKit adds an empty box at the other end of the text where the direction changes.
      const [box] = [...range.getClientRects()].toSorted((a, b) => b.width - a.width);
      if (box == null) throw new Error(`The browser does not draw ${text}`);
      characters.push({ text, left: box.left, top: box.top });
    }
  }
  return characters
    .toSorted((a, b) =>
      Math.abs(a.top - b.top) > LINE_HEIGHT / 2 ? a.top - b.top : a.left - b.left,
    )
    .map(({ text }) => text)
    .join("");
}

function withoutControls(text: string): string {
  return CONTROLS.reduce((rest, control) => rest.replaceAll(control, ""), text);
}

function addedCode(page: Element): Element[] {
  return [...page.querySelectorAll(".ldf-added > .ldf-code")];
}

function lettersOf(text: string): string[] {
  return text.match(/\p{Script=Hebrew}|\p{Script=Arabic}/gu) ?? [];
}

/** Right-to-left words with something behind, in front of and between them. */
function linesWith(characters: readonly string[]): string[] {
  return characters.flatMap((character) =>
    [HEBREW, ARABIC].flatMap((words) => [
      `f("${words}${character} ab", 12); // ${words} (1, 2)`,
      `f("${character}${words} 12", 34); // ${words}!`,
      `// ${words}${character}${words} 12`,
    ]),
  );
}

const CASES = VIEWS.flatMap(([view, options]) =>
  (["ltr", "rtl"] as const).map((direction) => ({ view, options, direction })),
);

afterEach(() => {
  document.documentElement.removeAttribute("dir");
});

describe.each(CASES)("the $view view in a page with dir=$direction", ({ options, direction }) => {
  it("draws code in the order of the source", async () => {
    document.documentElement.dir = direction;
    const lines = [
      ...ATTACKS,
      ...CONTROLS.map((control) => `f("ab${control}cd", 12); // (x)`),
      ...CONTROLS.map((control) => `x = ${control}10 - 3;`),
      [...CONTROLS, ...CONTROLS].join("x(1);"),
    ];
    const code = addedCode(await showLines(lines, options));

    expect(code.map((line) => line.textContent)).toEqual(lines.map((line) => `${line}\n`));
    expect(code.map((line) => drawnText(line))).toEqual(lines.map((line) => withoutControls(line)));
  });

  it("leaves Hebrew and Arabic as they are beside any other character", async () => {
    document.documentElement.dir = direction;
    const expected = addedCode(
      await showLines(linesWith(CONTROLS.map(() => NEUTRAL)), options),
    ).map((line) => drawnText(line));
    // The browser did change the order of the letters.
    expect(expected.some((text) => text.includes(HEBREW))).toBe(false);

    const code = addedCode(await showLines(linesWith(CONTROLS), options));
    expect(code.map((line) => drawnText(line))).toEqual(expected);
  });
});

it.each([HEBREW, ARABIC])("keeps the letters of %s in reading order", async (words) => {
  const lines = CONTROLS.flatMap((control) => [
    `// ${words}${control} ${words}`,
    `f("${words.replace(" ", `${control} `)}", 1);`,
    `f("${control}${words}${control}!");`,
  ]);
  const code = addedCode(await showLines(lines));
  expect(code.map((line) => lettersOf(drawnText(line)).toReversed())).toEqual(
    lines.map((line) => lettersOf(withoutControls(line))),
  );
});

it.each([HEBREW, ARABIC])("leaves its effect to U+200E behind %s", async (words) => {
  const mark = LEFT_TO_RIGHT_MARK;
  const reversed = words
    .split(" ")
    .toReversed()
    .map((word) => lettersOf(word).toReversed().join(""))
    .join(" ");
  const lines = [
    [`f("${words}${mark}", 12);`, `f("${reversed}", 12);`],
    [`x = "${words}"${mark} + 1 - 2;`, `x = "${reversed}" + 1 - 2;`],
    [`/* ${words}${mark} */ - 10 - 3;`, `/* ${reversed} */ - 10 - 3;`],
    [`// ${words}${mark} 10 - 3`, `// ${reversed} 10 - 3`],
  ] as const;
  const code = addedCode(await showLines(lines.map(([line]) => line)));

  expect(code.map((line) => line.textContent)).toEqual(lines.map(([line]) => `${line}\n`));
  expect(code.map((line) => drawnText(line))).toEqual(lines.map(([, expected]) => expected));
});

it("draws file names and the code behind @@ in the order of the source", async () => {
  const names = ["src/\u202Ecod.exe.ts", "\u2067a/\u200F2026_01(1).ts"] as const;
  const file = diffFiles(
    { name: names[0], contents: "a;\n" },
    { name: names[1], contents: "b;\n" },
  );
  const context = `${ATTACKS[0] ?? ""} \u061C10 - 3`;
  const hunks = file.hunks.map((hunk) => Object.assign({}, hunk, { hunkContext: context }));
  const page = await show({ ...file, hunks });

  expect([...page.querySelectorAll(".ldf-path")].map((name) => drawnText(name))).toEqual(
    names.map((name) => withoutControls(name)),
  );
  const heading = page.querySelector(".ldf-hunk > .ldf-code") ?? page;
  expect(drawnText(heading)).toBe(`@@ -1 +1 @@ ${withoutControls(context)}`);
});

it("names each character in a mark that fits into its line", async () => {
  const page = await showLines([LEFT_TO_RIGHT_MARK, ...CONTROLS].map((control) => `x${control}y`));
  const marks = [...page.querySelectorAll(".ldf-control")];
  expect(marks).toHaveLength(CONTROLS.length + 1);
  for (const mark of marks) {
    expect(mark.getBoundingClientRect().width).toBeGreaterThan(30);
    expect(getComputedStyle(mark, "::before").content).toMatch(
      /U\+(?:061C|20(?:0[EF]|2[A-E]|6[6-9]))|attr/u,
    );
  }
  const rows = [...page.querySelectorAll(".ldf-row")];
  expect([...new Set(rows.map((row) => row.getBoundingClientRect().height))]).toEqual([
    LINE_HEIGHT,
  ]);
});

it("counts a character in tokens and in the columns of annotations", async () => {
  const [comment = "", condition = ""] = ATTACKS;
  const from = comment.indexOf("if");
  const annotation = {
    side: "additions",
    start: { line: 2, column: from },
    end: { line: 2, column: comment.length },
    class: "marked",
  } as const;
  const page = await show(diffFiles(BEFORE, AFTER), { annotations: [annotation] });
  const tokens: unknown[][] = [];
  attach(page, {
    onTokenClick: ({ tokenText, lineCharStart, lineCharEnd }) => {
      tokens.push([tokenText, lineCharStart, lineCharEnd]);
    },
  });

  expect(page.querySelector(".marked")?.textContent).toBe(comment.slice(from));
  await userEvent.click(page.querySelector(".ldf-t-string > .ldf-control") ?? page);
  const start = condition.indexOf('"');
  const end = condition.lastIndexOf('"') + 1;
  expect(tokens).toEqual([[condition.slice(start, end), start, end]]);
});

describe.each([true, false])("copying with attach: %s", (isAttached) => {
  it("keeps the characters", async () => {
    const page = await show(diffFiles(BEFORE, AFTER));
    if (isAttached) attach(page, {});
    const field = document.createElement("textarea");
    document.body.append(field);

    getSelection()?.selectAllChildren(page);
    await userEvent.copy();
    await userEvent.click(field);
    await userEvent.paste();

    expect(field.value).toContain(AFTER.contents.trim());
  });
});
