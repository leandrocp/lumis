/** `attach` with a finger, in browsers that emulate a phone. */
import { beforeEach, describe, expect, it } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { shownMessage, showDiff, VIEWS } from "./touch-page.js";

const CODE = ".ldf-added .ldf-code";

describe.each(VIEWS)("touch in the %s view", (_name, options) => {
  let calls: string[] = [];

  beforeEach(async () => {
    calls = await showDiff(options);
  });

  it("taps a line, and selects it by its number", async () => {
    const pointers: string[] = [];
    const note = ({ pointerType }: PointerEvent): void => void pointers.push(pointerType);
    document.addEventListener("pointerdown", note, { once: true });
    await commands.tap(CODE, 30);
    expect(pointers).toEqual(["touch"]);
    expect(calls.splice(0)).toEqual(["token const", "line 2"]);

    await commands.tap(".ldf-added .ldf-number");
    expect(calls.splice(0)).toEqual(["selected 2", "line 2, number"]);
    expect(document.querySelectorAll(".ldf-added.ldf-selected")).toHaveLength(1);

    await commands.tap(".ldf-added .ldf-number");
    expect(calls).toEqual(["selected nothing", "line 2, number"]);
    expect(document.querySelectorAll(".ldf-selected")).toHaveLength(0);
  });

  it("taps a comment field, which takes text and calls nothing", async () => {
    await commands.tap(CODE, 30);
    calls.length = 0;
    await commands.tap("textarea");
    await userEvent.keyboard("Why?");

    expect(document.querySelector("textarea")?.value).toBe("Why?");
    expect(calls).toEqual([]);
  });

  it("shows the message of a range after a tap, until the next one", async () => {
    await commands.tap(".ldf-range");
    expect(shownMessage()).toBe("Not defined");
    // The tap also opened a comment field under the line.
    const field = document.querySelector("textarea")?.getBoundingClientRect();
    const message = document.querySelector(".ldf-message")?.getBoundingClientRect();
    expect(message?.bottom).toBeLessThanOrEqual(field?.top ?? 0);
    await commands.tap(".ldf-removed .ldf-number");
    expect(shownMessage()).toBeNull();
  });

  it("does nothing for the pointer events of a swipe", () => {
    const token = document.querySelector(".ldf-range [class^='ldf-t-']");
    const messages = ["pointerover", "pointerdown", "pointermove"].map((type) => {
      token?.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch" }));
      return shownMessage();
    });

    expect(messages).toEqual([null, null, null]);
    expect(calls).toEqual([]);
  });
});
