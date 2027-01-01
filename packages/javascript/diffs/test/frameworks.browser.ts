/** The Vue and Svelte examples, in the browsers that run the React tests. */
import { flushSync, mount, unmount } from "svelte";
import { createApp } from "vue";
import { beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import SvelteReview from "../examples/svelte/DiffReview.svelte";
import VueReview from "../examples/vue/DiffReview.vue";
import { diffFiles, renderDiff } from "../src/index.js";

/** Shows the HTML, and returns what takes it away again. */
type Show = (target: HTMLElement, html: string) => () => Promise<void>;

const FRAMEWORKS: readonly (readonly [name: string, show: Show])[] = [
  [
    "Vue",
    (target, html) => {
      const app = createApp(VueReview, { html });
      app.mount(target);
      return async () => app.unmount();
    },
  ],
  [
    "Svelte",
    (target, html) => {
      const component = mount(SvelteReview, { target, props: { html } });
      flushSync();
      return () => unmount(component);
    },
  ],
];

const FILE = diffFiles(
  { name: "a.ts", contents: "first;\nsecond;\nthird;\n" },
  { name: "a.ts", contents: "first;\nchanged;\nthird;\n" },
);

let page = document.createElement("div");

beforeEach(() => {
  page = document.createElement("div");
  document.body.replaceChildren(page);
});

function codeOf(root: Element, text: string): Element {
  const found = [...root.querySelectorAll(".ldf-code")].find(
    (code) => code.textContent.trim() === text,
  );
  if (found == null) throw new Error(`No line ${text}`);
  return found;
}

/** Each comment with the code of the row above it. */
function comments(root: Element): string[] {
  return [...root.querySelectorAll("textarea")].map((field) => {
    const row = field.closest(".ldf-comments")?.previousElementSibling;
    const code = row?.querySelector(".ldf-code")?.textContent.trim() ?? "no line";
    return `${field.ariaLabel ?? ""}, under ${code}: ${field.value}`;
  });
}

describe.each(FRAMEWORKS)("the %s example", (_name, show) => {
  it("opens a comment under each clicked line and keeps what a reader types", async () => {
    show(page, await renderDiff(FILE));
    await userEvent.click(codeOf(page, "third;"));
    await expect.poll(() => comments(page)).toEqual(["Comment on line 3, under third;: "]);
    await userEvent.fill(page.querySelector("textarea") ?? page, "Why?");
    await userEvent.click(codeOf(page, "changed;"));
    await expect
      .poll(() => comments(page))
      .toEqual(["Comment on line 2, under changed;: ", "Comment on line 3, under third;: Why?"]);
  });

  it("takes its rows and listeners away on unmount", async () => {
    const takeAway = show(page, await renderDiff(FILE));
    await userEvent.click(codeOf(page, "third;"));
    await expect.poll(() => comments(page)).toHaveLength(1);
    const diff = page.querySelector(".lumis-diffs")?.parentElement;
    if (diff == null) throw new Error("No diff");
    await takeAway();
    expect(page.textContent).toBe("");
    // The listeners were on this element, which is no longer on the page.
    document.body.append(diff);
    await userEvent.click(codeOf(diff, "third;"));
    expect(diff.querySelectorAll(".ldf-comments")).toHaveLength(0);
  });
});
