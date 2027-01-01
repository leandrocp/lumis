/** A swipe with real touch input. Only Chromium can get one from a test. */
import { describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { shownMessage, showDiff, VIEWS } from "./touch-page.js";

describe.each(VIEWS)("a swipe in the %s view", (_name, options) => {
  it("scrolls the code and calls nothing", async () => {
    const calls = await showDiff(options);
    const code = document.querySelector(".ldf-added")?.closest(".ldf-scroll");
    // Starts on the range with the message.
    await commands.swipeLeft(".ldf-range", 30, 100);

    await expect.poll(() => code?.scrollLeft).toBeGreaterThan(50);
    expect(calls).toEqual([]);
    expect(shownMessage()).toBeNull();
    expect(document.querySelectorAll(".ldf-selected")).toHaveLength(0);
  });
});
