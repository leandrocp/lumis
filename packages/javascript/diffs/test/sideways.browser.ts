/** What stays in place when the code scrolls sideways. It needs layout, so a browser. */
import neosolarized from "@lumis-sh/themes/neosolarized";
import { describe, expect, it } from "vitest";
import { buildDiffCss } from "../src/css.js";
import { drawn } from "./drawn.js";
import { showDiff, VIEWS } from "./touch-page.js";

const CASES = VIEWS.flatMap(([view, options]) => [
  { view, numbers: "with", options },
  { view, numbers: "without", options: { ...options, disableLineNumbers: true } },
]);

/** The cells beside the code that the page shows. */
function cellsIn(scroller: Element): Element[] {
  return [...scroller.querySelectorAll(".ldf-number, .ldf-sign")].filter(
    (cell) => cell.getClientRects().length > 0,
  );
}

function leftOf(element: Element): number {
  return Math.round(element.getBoundingClientRect().left);
}

/** The cell that a reader sees in the middle of this one. */
function cellOnTop(cell: Element): Element | null {
  const { left, top, width, height } = cell.getBoundingClientRect();
  return document.elementFromPoint(left + width / 2, top + height / 2);
}

describe.each(CASES)("the $view view $numbers line numbers", ({ options }) => {
  it.each([100, 10_000])("keeps the cells beside the code after a scroll by %i", async (by) => {
    await showDiff(options);
    await drawn();
    const scroller = document.querySelector(".ldf-added")?.closest(".ldf-scroll");
    if (scroller == null) throw new Error("The diff has no added row");
    const code = scroller.querySelector(".ldf-added > .ldf-code");
    if (code == null) throw new Error("The added row has no code");
    const cells = cellsIn(scroller);
    const before = cells.map((cell) => leftOf(cell));
    const codeBefore = leftOf(code);

    scroller.scrollLeft = by;

    expect(scroller.scrollLeft).toBeGreaterThan(50);
    expect(leftOf(code)).toBeLessThan(codeBefore - 50);
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.map((cell) => leftOf(cell))).toEqual(before);
    expect(cells.map((cell) => cellOnTop(cell))).toEqual(cells);
  });
});

it("moves a range out from under the cells when it gets the focus", async () => {
  await showDiff({});
  await drawn();
  const range = document.querySelector<HTMLElement>(".ldf-range");
  const scroller = range?.closest(".ldf-scroll");
  const sign = document.querySelector(".ldf-added .ldf-sign");
  if (range == null || scroller == null || sign == null) throw new Error("The diff has no range");
  scroller.scrollLeft = 200;
  expect(leftOf(range)).toBeLessThan(sign.getBoundingClientRect().right);

  range.focus();

  // A scroll offset can be a pixel off.
  await expect
    .poll(() => leftOf(range))
    .toBeGreaterThanOrEqual(Math.round(sign.getBoundingClientRect().right) - 1);
});

it("leaves the code where it is when a line number gets the focus", async () => {
  await showDiff({});
  await drawn();
  const scroller = document.querySelector(".ldf-scroll");
  const number = document.querySelector<HTMLElement>(".ldf-number[tabindex='0']");
  if (scroller == null || number == null) throw new Error("The diff has no number to focus");
  scroller.scrollLeft = 200;

  number.focus();
  await drawn();

  expect(document.activeElement).toBe(number);
  expect(scroller.scrollLeft).toBe(200);
});

function gutterColors(scheme: "light" | "dark"): string[] {
  document.documentElement.style.colorScheme = scheme;
  return [...document.querySelectorAll(".ldf-gutter")].map(
    (gutter) => getComputedStyle(gutter).backgroundColor,
  );
}

it("covers the code with the color of the page in a theme without a background", async () => {
  const style = document.createElement("style");
  style.textContent = buildDiffCss({ light: neosolarized, dark: neosolarized });
  document.head.append(style);
  await showDiff({});
  const light = gutterColors("light");
  const dark = gutterColors("dark");
  document.documentElement.style.removeProperty("color-scheme");
  style.remove();

  expect(light).toHaveLength(5);
  // A color that lets something through has a fourth number.
  for (const color of [...light, ...dark]) expect(color).not.toMatch(/rgba|\//u);
  for (const [index, color] of light.entries()) expect(color).not.toBe(dark[index]);
});
