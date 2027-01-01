/** The label of a closed row while the code scrolls sideways. It needs layout, so a browser. */
import { describe, expect, it } from "vitest";
import { drawn } from "./drawn.js";
import { diffFiles, renderDiff } from "../src/index.js";
import { VIEWS } from "./touch-page.js";

const LONG = `call(${"argument, ".repeat(40)}last);`;
const LINES = Array.from({ length: 20 }, (_, index) => `line${index};`);

function file(change: string): { name: string; contents: string } {
  return {
    name: "a.ts",
    contents: ["first;", ...LINES, `${change} ${LONG}`, "x;", "y;", ""].join("\n"),
  };
}

/** Shows a long changed line between a closed fold and the closed row of unchanged lines. */
async function showClosedRows(options: (typeof VIEWS)[number][1]): Promise<HTMLElement> {
  const html = await renderDiff(diffFiles(file("old();"), file("new();")), {
    ...options,
    expandUnchanged: true,
    folds: [{ side: "additions", lines: [23, 24], label: "the end" }],
  });
  const page = document.createElement("div");
  page.innerHTML = html;
  document.body.replaceChildren(page);
  await drawn();
  return page;
}

/** The box of the file without its border, which a closed row has to fill. */
function innerWidthOf(page: Element): [left: number, right: number] {
  const element = page.querySelector(".ldf-file");
  if (element == null) throw new Error("The page has no file");
  const { left, right } = element.getBoundingClientRect();
  return [left + 1, right - 1];
}

function textBox(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

describe.each(VIEWS)("a closed row in the %s view", (_name, options) => {
  it.each([100, 10_000])("keeps its label after a scroll by %i", async (by) => {
    const page = await showClosedRows(options);
    const summaries = [...page.querySelectorAll(".ldf-summary")];
    expect(summaries.map(({ textContent }) => textContent)).toEqual([
      "18 unchanged lines",
      "the end 2 lines",
    ]);
    const before = summaries.map((summary) => textBox(summary).left);

    const scrollers = [...page.querySelectorAll(".ldf-scroll")];
    for (const scroller of scrollers) scroller.scrollLeft = by;

    const scrolled = scrollers.filter(({ scrollLeft }) => scrollLeft > 50);
    expect(scrolled.length).toBeGreaterThan(0);
    for (const [index, summary] of summaries.entries()) {
      const { left, top, height } = textBox(summary);
      expect(left).toBeCloseTo(before[index] ?? -1, 0);
      expect(document.elementFromPoint(left + 2, top + height / 2)?.closest("summary")).toBe(
        summary,
      );
      const [fileLeft, fileRight] = innerWidthOf(page);
      expect(summary.getBoundingClientRect().left).toBeCloseTo(fileLeft, 0);
      expect(summary.getBoundingClientRect().right).toBeCloseTo(fileRight, 0);
    }
  });
});
