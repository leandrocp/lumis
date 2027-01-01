/** Selecting a definition with the input of a real mouse and keyboard. */
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { attach } from "../src/attach.js";
import type { SelectionOptions } from "../src/attach.js";
import { diffFiles, renderDiff } from "../src/index.js";

const BEFORE = "class A {\n  f() {\n    a();\n  }\n\n  g() {}\n}\n";

afterEach(() => {
  document.body.replaceChildren();
});

it.each(["unified", "split"] as const)("takes Alt in the %s view", async (diffStyle) => {
  const name = "a.ts";
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(
    diffFiles({ name, contents: BEFORE }, { name, contents: BEFORE.replace("a();", "b();") }),
    { diffStyle },
  );
  document.body.append(page);
  const onLineSelected = vi.fn<NonNullable<SelectionOptions["onLineSelected"]>>();
  attach(page, { enableLineSelection: true, onLineSelected });
  const number = page.querySelector(".ldf-added .ldf-number");
  if (number == null) throw new Error("The diff has no added line");

  await userEvent.click(number, { modifiers: ["Alt"] });
  const method = { start: 2, side: "additions", end: 4, name };
  expect(onLineSelected.mock.calls).toEqual([[method, [method]]]);

  // Two lines down is the empty one of the class, whose last line the diff leaves out.
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Alt>}{Enter}{/Alt}");
  const all = { start: 1, side: "additions", end: 6, name };
  expect(onLineSelected.mock.calls.slice(1)).toEqual([[all, [all]]]);
  expect(page.contains(document.activeElement)).toBe(true);
});
