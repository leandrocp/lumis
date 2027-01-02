/** Where a browser draws the tokens of code with Hebrew and Arabic in it. It needs layout. */
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { attach } from "../src/attach.js";
import { diffFiles, renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation, RenderDiffOptions } from "../src/index.js";
import { drawn, drawnText } from "./drawn.js";
import { VIEWS } from "./touch-page.js";

const WORDS = ["שלום", "עולם", "חבר", "ملف", "جديد", "ab", "x", "١٠", "7"] as const;
const NAMES = ["שלום", "עולם2", "ملف", "ab", "x"] as const;
const OPERATORS = ["+", "-", "*", "/", "<", "===", "&&"] as const;
const MARKS = [" ", ", ", " - ", "! ", " (", ") ", ": "] as const;

/** The same numbers in every run. */
function random(seed: number): (count: number) => number {
  let state = seed;
  return (count) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
    return (state >>> 8) % count;
  };
}

/** The tokens of a statement, with the spaces between them as tokens of their own. */
function statement(next: (count: number) => number): string[] {
  const pick = (from: readonly string[]): string => from[next(from.length)] ?? "";
  const words = (): string =>
    Array.from({ length: 1 + next(4) }, () => pick(WORDS)).join(pick(MARKS));
  const value = (depth: number): string[] => {
    const kind = next(depth > 2 ? 3 : 6);
    if (kind === 0) return [pick(NAMES)];
    if (kind === 1) return [String(1 + next(99))];
    if (kind === 2) return [`"${words()}"`];
    if (kind === 3)
      return [pick(NAMES), "(", ...value(depth + 1), ",", " ", ...value(depth + 1), ")"];
    if (kind === 4) return [pick(NAMES), "[", ...value(depth + 1), "]"];
    return [`/* ${words()} */`, " ", ...value(depth + 1)];
  };
  const more = Array.from({ length: 1 + next(3) }, () => [" ", pick(OPERATORS), " ", ...value(0)]);
  return [pick(NAMES), " ", "=", " ", ...value(0), ...more.flat(), ";", " ", `// ${words()}`];
}

async function show(
  name: string,
  lines: readonly string[],
  options: RenderDiffOptions = {},
): Promise<Element[]> {
  const contents = `${lines.join("\n")}\n`;
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(diffFiles({ name, contents: "" }, { name, contents }), {
    lineDiffType: "none",
    ...options,
  });
  document.body.replaceChildren(page);
  await drawn();
  const code = [...page.querySelectorAll(".ldf-added > .ldf-code")];
  expect(code.map((line) => line.textContent)).toEqual(lines.map((line) => `${line}\n`));
  return code;
}

/**
 * What a reader sees when each token is drawn alone and they stand in a row. All of them are on
 * the page before the first is measured, because each change would make the browser lay out the
 * whole diff again.
 */
function inOrder(lines: readonly (readonly string[])[]): string[] {
  const page = document.createElement("pre");
  // Without a letter like this one on the page, WebKit draws Arabic digits in another order.
  const letter = document.createElement("bdi");
  letter.textContent = "\u05D0";
  const tokens = new Map(
    lines.flat().map((text) => {
      const token = document.createElement("bdi");
      token.dir = "ltr";
      token.textContent = text;
      return [text, token] as const;
    }),
  );
  // It is the last one, because a space at the end of a line has the direction of the page.
  page.append(...tokens.values(), letter);
  document.body.append(page);
  const alone = new Map([...tokens].map(([text, token]) => [text, drawnText(token)]));
  page.remove();
  return lines.map((line) => line.map((text) => alone.get(text)).join(""));
}

/** Each line that a browser draws in another way than its tokens in a row. */
function wrong(code: readonly Element[], lines: readonly (readonly string[])[]): string[][] {
  const expected = inOrder(lines);
  return code.flatMap((line, index) => {
    const shown = drawnText(line);
    return shown === expected[index] ? [] : [[shown, expected[index] ?? ""]];
  });
}

const next = random(7);
const STATEMENTS = Array.from({ length: 150 }, () => statement(next));
const LINES = STATEMENTS.map((tokens) => tokens.join(""));

/** Ranges that cut tokens at any place. */
const CUTS = LINES.flatMap((line, index): DiffCodeAnnotation[] =>
  [0, 1].map(() => {
    const column = next(line.length - 1);
    const end = column + 1 + next(line.length - column);
    return {
      side: "additions",
      start: { line: index + 1, column },
      end: { line: index + 1, column: end },
    };
  }),
);

const CASES = VIEWS.flatMap(([view, options]) =>
  (["ltr", "rtl"] as const).map((direction) => ({ view, options, direction })),
);

afterEach(() => {
  document.documentElement.removeAttribute("dir");
});

describe.each(CASES)("the $view view in a page with dir=$direction", ({ options, direction }) => {
  it("draws every token behind the one before it", async () => {
    document.documentElement.dir = direction;
    const code = await show("a.ts", LINES, options);
    expect(wrong(code, STATEMENTS)).toEqual([]);
  });

  it("draws the same where ranges cut the tokens", async () => {
    document.documentElement.dir = direction;
    const code = await show("a.ts", LINES, { ...options, annotations: CUTS });
    expect(wrong(code, STATEMENTS)).toEqual([]);
  });
});

/** Tokens of lines that a file of the name has, where some words have no token of their own. */
const OTHER_LINES: readonly (readonly [string, readonly (readonly string[])[]])[] = [
  [
    "a.css",
    [
      [".", "שלום", ",", " ", ".", "עולם", " ", ">", " ", "#", "ملف", " ", "{", " ", "}"],
      [".", "ملف", " ", "{", " --", "שלום", ":", " 10", ";", " ", "}", " ", "/* חבר (ab */"],
    ],
  ],
  [
    "a.html",
    [
      ["<", "p", ">", "שלום ", "<", "b", ">", "עולם", "</", "b", ">", " חבר", "</", "p", ">"],
      ["<", "a", " ", "title", "=", '"שלום"', " ", "ملف", "=", '"1"', ">", "7", "</", "a", ">"],
      ["<", "b", ">", "חבר", "<!-- שלום עולם -->", "ملف", "</", "b", ">"],
    ],
  ],
  [
    "a.ts",
    [
      ["x", " ", "=", " ", "`", "${", "שלום", " ", "-", " ", "10", "}", " עולם חבר", "`", ";"],
      ["x", " ", "=", " ", "`", "שלום עולם ", "${", '"ملف"', " ", "+", " ", "1", "}", "`", ";"],
      ["f", "(", " ", "// א) שלום עולם (1, 2"],
      ["x", "(", ")", ";", " ", "// שלום TODO(עולם): חבר, (ملف) #12 שלום"],
      ["x", " ", "=", " ", "שלום", "/* עולם */", ";"],
      ["f", "(", '"א) שלום \\" עולם"', ",", " ", "10", ",", " ", '"ملف)"', ")", ";"],
      ["x", " ", "=", " ", "١٠", " ", "-", " ", "٣", ";"],
    ],
  ],
];

it.each(OTHER_LINES)("draws the tokens of %s in order", async (name, lines) => {
  const code = await show(
    name,
    lines.map((tokens) => tokens.join("")),
  );
  expect(wrong(code, lines)).toEqual([]);
});

it("keeps a comment one sentence where a word changes", async () => {
  const [hello, world, friend] = ["שלום", "עולם", "חבר"] as const;
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(
    diffFiles(
      { name: "a.ts", contents: `f( // א) ${hello} ${world}\n` },
      { name: "a.ts", contents: `f( // א) ${hello} ${friend}\n` },
    ),
  );
  document.body.replaceChildren(page);
  await drawn();
  const code = [...page.querySelectorAll(".ldf-removed > .ldf-code, .ldf-added > .ldf-code")];

  expect(page.querySelectorAll('[class^="ldf-t-diff-"]')).toHaveLength(2);
  const sentence = (word: string): string[] => ["f", "(", " ", `// א) ${hello} ${word}`];
  expect(wrong(code, [sentence(world), sentence(friend)])).toEqual([]);
});

it("leaves sentences in Markdown as they are", async () => {
  const line = "שלום **עולם** `חבר` ملف";
  const code = await show("a.md", [line]);
  expect(wrong(code, [[line]])).toEqual([]);
});

it("leaves a file without colors as it is", async () => {
  const lines = ["שלום - 10 - 3", "/* ملف */ - 10 - 3;"];
  const code = await show("a.txt", lines);
  expect(
    wrong(
      code,
      lines.map((line) => [line]),
    ),
  ).toEqual([]);
});

/** A line in a language that gives its names no token. */
const STYLE = '.שלום, .עולם { content: "חבר ab"; } /* ملف */';

/** The diff that `show` drew last. */
function diff(): HTMLElement {
  const element = document.querySelector<HTMLElement>(".lumis-diffs");
  if (element == null) throw new Error("The page has no diff");
  return element;
}

it("gives the text and the column of a token as they are in the code", async () => {
  await show("a.css", [STYLE]);
  const tokens: unknown[] = [];
  attach(diff(), {
    onTokenClick: ({ tokenText, lineCharStart }) => void tokens.push([tokenText, lineCharStart]),
  });
  await userEvent.click(diff().querySelector(".ldf-t-comment") ?? diff());
  expect(tokens).toEqual([["/* ملف */", STYLE.indexOf("/*")]]);
});

it.each([true, false])("copies only the code, with attach: %s", async (isAttached) => {
  await show("a.css", [STYLE]);
  if (isAttached) attach(diff(), {});
  const field = document.createElement("textarea");
  document.body.append(field);
  getSelection()?.selectAllChildren(diff().querySelector(".ldf-lines") ?? diff());
  await userEvent.copy();
  await userEvent.click(field);
  await userEvent.paste();

  expect(field.value.trim()).toBe(STYLE);
});
