// @vitest-environment jsdom
import { act, StrictMode, useState } from "react";
import type { ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diffFiles, renderDiff, renderFile } from "../src/index.js";
import { FileDiff } from "../src/react.js";
import type { DiffLineAnnotation, FileDiffOptions, SelectedLineRange } from "../src/react.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Note {
  id?: string;
  text: string;
}

/** `b;` and `c;` become `X;`, and `d2;` is new. */
const FILE = diffFiles(
  { name: "a.ts", contents: "a;\nb;\nc;\nd;\ne;\n" },
  { name: "a.ts", contents: "a;\nX;\nd;\nd2;\ne;\n" },
);

/** New objects each time, as from a server. */
function notes(
  ...list: readonly [lineNumber: number, text: string, id?: string][]
): DiffLineAnnotation<Note>[] {
  return list.map(([lineNumber, text, id]) => ({
    side: "additions",
    lineNumber,
    metadata: { text, ...(id == null ? {} : { id }) },
  }));
}

function Form({ note: { text } }: { note: Note }): ReactNode {
  return <textarea aria-label={text} />;
}

function form({ metadata }: DiffLineAnnotation<Note>): ReactNode {
  return metadata.id == null ? (
    <Form note={metadata} />
  ) : (
    <Form key={metadata.id} note={metadata} />
  );
}

let page = document.createElement("div");
let root: Root | null = null;

beforeEach(() => {
  page = document.createElement("div");
  document.body.replaceChildren(page);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function show(node: ReactNode): void {
  root ??= createRoot(page);
  const current = root;
  act(() => current.render(node));
}

function field(text: string): HTMLTextAreaElement {
  const found = page.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${text}"]`);
  if (found == null) throw new Error(`No comment ${text}`);
  return found;
}

function rowOf(text: string): HTMLElement {
  const found = [...page.querySelectorAll<HTMLElement>(".ldf-row")].find(
    (row) => row.querySelector(".ldf-code")?.textContent.trim() === text,
  );
  if (found == null) throw new Error(`No row ${text}`);
  return found;
}

/** The code of the row above a comment. */
function above(comment: Element): string {
  const row = comment.closest(".ldf-comments")?.previousElementSibling;
  return [...(row?.querySelectorAll(".ldf-code") ?? [])].at(-1)?.textContent.trim() ?? "";
}

function click(text: string, keys: MouseEventInit = {}): void {
  const number = [...rowOf(text).querySelectorAll(".ldf-number")].at(-1);
  act(() => {
    number?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...keys }));
  });
}

function selected(): string[] {
  return [...page.querySelectorAll(".ldf-selected .ldf-code")].map(({ textContent }) =>
    textContent.trim(),
  );
}

describe("FileDiff", () => {
  it("shows the server's HTML, and adds comments in the browser", async () => {
    const errors = vi.spyOn(console, "error");
    const html = await renderDiff(FILE);
    const app = (
      <FileDiff
        className="mine"
        prerenderedHTML={html}
        lineAnnotations={notes([2, "why"])}
        renderAnnotation={form}
      />
    );
    page.innerHTML = renderToString(app);
    expect(page.innerHTML).toContain(html.slice(0, 200));
    expect(page.querySelector("textarea")).toBeNull();
    const row = rowOf("X;");

    act(() => {
      root = hydrateRoot(page, app);
    });
    expect(rowOf("X;")).toBe(row);
    expect(above(field("why"))).toBe("X;");
    expect(page.firstElementChild?.className).toBe("mine");
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("keeps what a reader typed when the parent makes a new list", async () => {
    const html = await renderDiff(FILE);
    const render = (annotations: readonly DiffLineAnnotation<Note>[]): void =>
      show(
        <StrictMode>
          <FileDiff
            prerenderedHTML={html}
            lineAnnotations={annotations}
            renderAnnotation={form}
            className={`list-${annotations.length}`}
          />
        </StrictMode>,
      );
    render(notes([2, "first", "1"], [2, "second", "2"], [3, "no key"]));
    const [second, unkeyed] = [field("second"), field("no key")];
    second.value = "typed";
    unkeyed.value = "too";
    second.focus();

    render(notes([2, "new", "3"], [3, "no key again"], [2, "second again", "2"]));
    expect([...page.querySelectorAll("textarea")].map(({ ariaLabel }) => ariaLabel)).toEqual([
      "new",
      "second again",
      "no key again",
    ]);
    expect(field("second again")).toBe(second);
    expect(field("no key again")).toBe(unkeyed);
    expect([second.value, unkeyed.value]).toEqual(["typed", "too"]);
    expect(document.activeElement).toBe(second);

    render(notes([4, "moved", "2"]));
    expect(field("moved")).toBe(second);
    expect(above(second)).toBe("d2;");
    expect(page.querySelectorAll(".ldf-comments")).toHaveLength(1);
  });

  it("keeps comments when the HTML changes", async () => {
    const views = await Promise.all([
      renderDiff(FILE),
      renderDiff(FILE, { diffStyle: "split" }),
      renderDiff(FILE),
    ]);
    const typed = new Set<Element>();
    for (const html of views) {
      show(
        <FileDiff
          prerenderedHTML={html}
          lineAnnotations={notes([3, "why"])}
          renderAnnotation={form}
        />,
      );
      typed.add(field("why"));
      expect(page.querySelectorAll(".ldf-comments")).toHaveLength(1);
    }
    expect(typed.size).toBe(1);
  });

  it("calls the functions of the last render", async () => {
    const html = await renderDiff(FILE);
    const calls: string[] = [];
    const options = (render: string): FileDiffOptions => ({
      onLineClick: ({ lineNumber }) => void calls.push(`${render} line ${lineNumber}`),
      onTokenClick: ({ tokenText }) => void calls.push(`${render} token ${tokenText}`),
      onTokenEnter: ({ tokenText }) => void calls.push(`${render} over ${tokenText}`),
    });
    show(<FileDiff prerenderedHTML={html} options={options("first")} />);
    show(<FileDiff prerenderedHTML={html} options={options("second")} />);

    const token = rowOf("d2;").querySelector(".ldf-code span");
    act(() => {
      token?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      token?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(calls).toEqual(["second over d2", "second token d2", "second line 4"]);
  });

  it("selects lines on its own or as the parent says", async () => {
    const html = await renderDiff(FILE);
    const ranges: (SelectedLineRange | null)[] = [];
    const options: FileDiffOptions = {
      enableLineSelection: true,
      onLineSelected: (range) => void ranges.push(range),
    };
    show(<FileDiff prerenderedHTML={html} options={options} />);
    click("X;");
    show(<FileDiff prerenderedHTML={html} options={{ ...options }} />);
    expect(selected()).toEqual(["X;"]);

    show(
      <FileDiff
        prerenderedHTML={html}
        options={options}
        selectedLines={{ start: 4, side: "additions", end: 4 }}
      />,
    );
    expect(selected()).toEqual(["d2;"]);
    click("X;");
    expect(ranges.at(-1)).toMatchObject({ start: 2, end: 2 });
    expect(selected()).toEqual(["d2;"]);

    show(<FileDiff prerenderedHTML={html} options={options} selectedLines={null} />);
    expect(selected()).toEqual([]);
  });

  it("extends a parent's selection from the line of the first click", async () => {
    const html = await renderDiff(FILE);
    function Parent(): ReactNode {
      const [range, setRange] = useState<SelectedLineRange | null>(null);
      return (
        <FileDiff
          prerenderedHTML={html}
          // A copy, as from an address bar.
          selectedLines={structuredClone(range)}
          options={{ enableLineSelection: true, onLineSelected: setRange }}
        />
      );
    }
    show(<Parent />);
    click("d;");
    click("X;", { shiftKey: true });
    expect(selected()).toEqual(["X;", "d;"]);
    click("d2;", { shiftKey: true });
    expect(selected()).toEqual(["d;", "d2;"]);
  });

  it("shows a file of renderFile", async () => {
    const html = await renderFile({ name: "a.ts", contents: "a;\nb;\n" });
    show(
      <FileDiff
        prerenderedHTML={html}
        lineAnnotations={notes([2, "why"])}
        renderAnnotation={form}
      />,
    );
    expect(above(field("why"))).toBe("b;");
  });
});
