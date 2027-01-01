/** Where a message goes when comment fields are open beside its line. It needs layout, so a browser. */
import { beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { drawn } from "./drawn.js";
import { shownMessage, showDiff, VIEWS } from "./touch-page.js";

function box(selector: string): DOMRect {
  const element = document.querySelector(selector);
  if (element == null) throw new Error(`The page has no ${selector}`);
  return element.getBoundingClientRect();
}

/** Pixels between two boxes from top to bottom. Less than 0 when one covers the other. */
function gap(a: DOMRect, b: DOMRect): number {
  return Math.max(a.top - b.bottom, b.top - a.bottom);
}

function fieldGaps(): number[] {
  return [...document.querySelectorAll("textarea")].map((field) =>
    gap(field.getBoundingClientRect(), box(".ldf-message")),
  );
}

function isInWindow({ top, bottom }: DOMRect): boolean {
  return top >= 0 && bottom <= innerHeight;
}

describe.each(VIEWS)("the message of a range in the %s view", (_name, options) => {
  beforeEach(async () => {
    await showDiff(options);
    await drawn();
  });

  it("is under the line, and above it once a comment field opens there", async () => {
    const range = document.querySelector<HTMLElement>(".ldf-range");
    range?.focus();
    expect(box(".ldf-message").top).toBeCloseTo(box(".ldf-range").bottom, 0);

    await userEvent.click(range ?? document.body);
    await drawn();

    expect(shownMessage()).toBe("Not defined");
    expect(fieldGaps()).toHaveLength(1);
    expect(Math.min(...fieldGaps())).toBeGreaterThanOrEqual(0);
    expect(box(".ldf-message").bottom).toBeCloseTo(box(".ldf-range").top, 0);
  });

  it("goes below the field when another one is above the line", async () => {
    document.querySelector<HTMLElement>(".ldf-context .ldf-code")?.click();
    await userEvent.click(document.querySelector(".ldf-range") ?? document.body);
    await drawn();

    expect(shownMessage()).toBe("Not defined");
    expect(fieldGaps()).toHaveLength(2);
    expect(Math.min(...fieldGaps())).toBeGreaterThanOrEqual(0);
    expect(box(".ldf-message").top).toBeGreaterThan(box(".ldf-range").bottom);
    expect(isInWindow(box(".ldf-message"))).toBe(true);
  });

  it("moves when a field beside it grows", async () => {
    document.querySelector<HTMLElement>(".ldf-context .ldf-code")?.click();
    await userEvent.click(document.querySelector(".ldf-range") ?? document.body);
    await drawn();
    const before = box(".ldf-range").top;

    for (const field of document.querySelectorAll("textarea")) field.style.height = "120px";
    await drawn();

    expect(box(".ldf-range").top).toBeGreaterThan(before);
    expect(Math.min(...fieldGaps())).toBeGreaterThanOrEqual(0);
  });
});

// In split view the rows of the line move in the page then, and the range loses the focus.
it("moves a message when the only field comes from another line", async () => {
  await showDiff({}, true);
  await drawn();
  document.querySelector<HTMLElement>(".ldf-context .ldf-code")?.click();
  await drawn();
  await userEvent.click(document.querySelector(".ldf-range") ?? document.body);
  await drawn();

  expect(shownMessage()).toBe("Not defined");
  expect(fieldGaps()).toHaveLength(1);
  expect(Math.min(...fieldGaps())).toBeGreaterThanOrEqual(0);
});
