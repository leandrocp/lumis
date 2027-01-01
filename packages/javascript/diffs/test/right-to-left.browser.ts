/** A diff in a page that reads from right to left. It needs layout, so a browser. */
import { afterEach, describe, expect, it } from "vitest";
import { attach } from "../src/attach.js";
import { diffFiles, renderDiff } from "../src/index.js";
import type { RenderDiffOptions } from "../src/index.js";
import { drawn } from "./drawn.js";
import { VIEWS } from "./touch-page.js";

const LONG = `call("${"-".repeat(200)}");`;
const HEBREW = "קובץ";
const ARABIC = "ملف";

async function show(
  direction: "ltr" | "rtl",
  options: RenderDiffOptions,
  names: readonly [old: string, new: string] = ["a.ts", "a.ts"],
): Promise<HTMLElement> {
  document.documentElement.dir = direction;
  const file = diffFiles(
    { name: names[0], contents: `first;\nold(1); // ${HEBREW}\nx;\ny;\n`, lang: "ts" },
    { name: names[1], contents: `first;\n${LONG}\nx;\ny;\n`, lang: "ts" },
  );
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(file, {
    folds: [{ side: "additions", lines: [3, 4], label: HEBREW }],
    ...options,
  });
  document.body.replaceChildren(page);
  await drawn();
  return page;
}

/** The left and the right edge of a text, in whole pixels from the left of the diff. */
function edges(page: Element, node: Node): [left: number, right: number] {
  const range = document.createRange();
  range.selectNodeContents(node);
  const { left, right } = range.getBoundingClientRect();
  const start = page.querySelector(".lumis-diffs")?.getBoundingClientRect().left ?? 0;
  return [Math.round(left - start), Math.round(right - start)];
}

/** Where everything is that a reader sees. */
function places(page: Element): unknown[] {
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const texts: unknown[] = [];
  while (walker.nextNode() != null) {
    texts.push([walker.currentNode.textContent, ...edges(page, walker.currentNode)]);
  }
  return texts;
}

function scrollAll(page: Element, by: number): number[] {
  const scrollers = [...page.querySelectorAll(".ldf-scroll")];
  for (const scroller of scrollers) scroller.scrollLeft = by;
  return scrollers.map(({ scrollLeft }) => scrollLeft);
}

afterEach(() => {
  document.documentElement.removeAttribute("dir");
});

const CASES = VIEWS.flatMap(([view, options]) => [
  { view, overflow: "scroll" as const, options },
  { view, overflow: "wrap" as const, options },
]);

describe.each(CASES)("the $view view with overflow $overflow", ({ options, overflow }) => {
  it("looks the same as in a page that reads from left to right", async () => {
    const leftToRight = await show("ltr", { ...options, overflow });
    const start = places(leftToRight);
    const startScroll = scrollAll(leftToRight, 90);
    const scrolled = places(leftToRight);
    expect(start.length).toBeGreaterThan(10);

    const rightToLeft = await show("rtl", { ...options, overflow });
    expect(places(rightToLeft)).toEqual(start);
    expect(scrollAll(rightToLeft, 90)).toEqual(startScroll);
    expect(places(rightToLeft)).toEqual(scrolled);
  });
});

describe.each(["ltr", "rtl"] as const)("names and labels in a page with dir=%s", (direction) => {
  it("keep their order beside other text", async () => {
    const page = await show(direction, {}, [`src/${HEBREW}`, `${ARABIC}/b.ts`]);
    const left = (selector: string): number => {
      const element = page.querySelector(selector);
      if (element == null) throw new Error(`The diff has no ${selector}`);
      return edges(page, element)[0];
    };

    const old = left(".ldf-name > :first-child");
    const now = left(".ldf-name > :last-child");
    const counts = [left(".ldf-count-added"), left(".ldf-count-removed")];
    expect([old, now, ...counts]).toEqual([old, now, ...counts].toSorted((a, b) => a - b));

    const summary = page.querySelector(".ldf-summary");
    const lines = summary?.lastChild;
    if (lines == null) throw new Error("The fold has no number of lines");
    expect(edges(page, lines)[0]).toBeGreaterThanOrEqual(left(".ldf-label"));
  });
});

it("leaves the direction of the page to a comment", async () => {
  const page = await show("rtl", {});
  attach(page, {
    lineAnnotations: [{ side: "additions", lineNumber: 1, metadata: null }],
    renderAnnotation: () => document.createElement("p"),
  });
  const comment = page.querySelector(".ldf-comments > p");
  if (comment == null) throw new Error("The diff has no comment");
  const row = comment.parentElement?.getBoundingClientRect();

  expect(getComputedStyle(comment).direction).toBe("rtl");
  const before = row?.left;
  scrollAll(page, 90);
  expect(comment.parentElement?.getBoundingClientRect().left).toBe(before);
  expect(before).toBeCloseTo(
    (page.querySelector(".ldf-file")?.getBoundingClientRect().left ?? 0) + 1,
    0,
  );
});
