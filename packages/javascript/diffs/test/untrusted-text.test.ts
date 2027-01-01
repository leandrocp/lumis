// @vitest-environment jsdom
/**
 * Every place where text of a caller or of a patch enters the package, with hostile text in it.
 * The list comes from the types of the public functions, so `tsc` fails for a new one without a case.
 */
import { describe, expect, it, vi } from "vitest";
import { attach } from "../src/attach.js";
import { diffFiles, parsePatch, renderDiff, renderFile } from "../src/index.js";
import type {
  DiffCodeAnnotation,
  DiffPathAnnotation,
  DiffPathFold,
  FileContents,
  FileDiffMetadata,
  RenderDiffOptions,
  RenderFileOptions,
} from "../src/index.js";

type Api = typeof import("../src/index.js");

/**
 * The functions that return a string. `buildDiffCss` returns CSS from a theme and no HTML, and
 * `test/summarize.test.ts` has the cases of `summaryToMarkdown`.
 */
type HtmlFunction = {
  [Name in keyof Api]: Api[Name] extends (...args: never[]) => string | Promise<string>
    ? Name
    : never;
}[Exclude<keyof Api, "buildDiffCss" | "summaryToMarkdown">];

/** The path of each value in `T` that can be any text. */
type TextPath<T, Path extends string> = T extends string
  ? string extends T
    ? Path
    : never
  : T extends (...args: never[]) => infer Result
    ? TextPath<Awaited<Result>, `${Path}()`>
    : T extends readonly (infer Item)[]
      ? TextPath<Item, `${Path}[]`>
      : T extends object
        ? string extends keyof T
          ? `${Path} key` | TextPath<T[string], `${Path} value`>
          : {
              [Key in keyof T & string]-?: TextPath<NonNullable<T[Key]>, `${Path}.${Key}`>;
            }[keyof T & string]
        : never;

interface TextPaths {
  renderDiff: TextPath<FileDiffMetadata, "file"> | TextPath<RenderDiffOptions, "options">;
  renderFile: TextPath<FileContents, "file"> | TextPath<RenderFileOptions, "options">;
}

/** What becomes of the text: the page has it unchanged, it is nowhere, or an error says this. */
type Outcome = "shown" | "unused" | "is no attribute";

type Cases<Name extends keyof TextPaths> = Record<
  TextPaths[Name],
  [outcome: Outcome, render: (text: string) => Promise<string>]
>;

const HOSTILE = ['"><img src=x onerror=alert(1)>', "</span><script>alert(1)</script>"];

const OLD: FileContents = { name: "a.ts", contents: "first;\nold;\nlast;\n" };
const NEW: FileContents = { name: "a.ts", contents: "first;\nnewer;\nlast;\n" };

const RANGE = { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } };

function change(fields: Partial<FileDiffMetadata> = {}): FileDiffMetadata {
  return { ...diffFiles(OLD, NEW), ...fields };
}

function changeHunk(fields: Partial<FileDiffMetadata["hunks"][number]>): FileDiffMetadata {
  const file = change();
  return { ...file, hunks: file.hunks.map((hunk) => Object.assign({}, hunk, fields)) };
}

function partial(oldCode: string, newCode: string): FileDiffMetadata {
  const [file] = parsePatch(
    `--- a.ts\n+++ a.ts\n@@ -1,2 +1,2 @@\n first;\n-${oldCode}\n+${newCode}\n`,
  );
  if (file == null) throw new Error("The patch has no file");
  return file;
}

/** A change whose versions come from `loadDiffFiles`. */
async function loaded(
  oldFile: Partial<FileContents>,
  newFile: Partial<FileContents>,
  file = partial("old;", "newer;"),
): Promise<string> {
  return renderDiff(file, {
    loadDiffFiles: async () => ({
      oldFile: { ...OLD, ...oldFile },
      newFile: { ...NEW, ...newFile },
    }),
  });
}

async function annotated(fields: Partial<DiffCodeAnnotation>, name = "a.ts"): Promise<string> {
  return renderDiff(change({ name }), {
    annotations: [{ ...RANGE, side: "additions", ...fields }],
  });
}

/** A diff with a path that names nothing in it. */
async function unresolved(item: DiffPathAnnotation | DiffPathFold): Promise<string> {
  return renderDiff(change(), {
    ...("label" in item ? { folds: [item] } : { annotations: [item] }),
    onUnresolvedPaths: () => {},
  });
}

const DIFF_CASES: Cases<"renderDiff"> = {
  "file.name": ["shown", async (name) => renderDiff(change({ name }))],
  "file.prevName": ["shown", async (prevName) => renderDiff(change({ prevName }))],
  // Lumis looks the language up and gives the id from its own list, or `plaintext`.
  "file.lang": ["unused", async (lang) => renderDiff(change({ lang }))],
  "file.newObjectId": ["unused", async (newObjectId) => renderDiff(change({ newObjectId }))],
  "file.prevObjectId": ["unused", async (prevObjectId) => renderDiff(change({ prevObjectId }))],
  "file.mode": ["unused", async (mode) => renderDiff(change({ mode }))],
  "file.prevMode": ["unused", async (prevMode) => renderDiff(change({ prevMode }))],
  "file.deletionLines[]": [
    "shown",
    async (line) => renderDiff(change({ deletionLines: ["first;\n", `${line}\n`, "last;\n"] })),
  ],
  "file.additionLines[]": [
    "shown",
    async (line) => renderDiff(change({ additionLines: [`${line}\n`, "newer;\n", "last;\n"] })),
  ],
  "file.hunks[].hunkContext": [
    "shown",
    async (hunkContext) => renderDiff(changeHunk({ hunkContext })),
  ],
  "file.hunks[].hunkSpecs": ["unused", async (hunkSpecs) => renderDiff(changeHunk({ hunkSpecs }))],
  "options.loadDiffFiles().oldFile.name": ["unused", async (name) => loaded({ name }, {})],
  "options.loadDiffFiles().oldFile.contents": [
    "shown",
    async (code) => loaded({ contents: `first;\n${code}\nlast;\n` }, {}, partial(code, "newer;")),
  ],
  "options.loadDiffFiles().oldFile.lang": ["unused", async (lang) => loaded({ lang }, {})],
  "options.loadDiffFiles().newFile.name": ["unused", async (name) => loaded({}, { name })],
  "options.loadDiffFiles().newFile.contents": [
    "shown",
    async (code) => loaded({}, { contents: `first;\n${code}\nlast;\n` }, partial("old;", code)),
  ],
  "options.loadDiffFiles().newFile.lang": ["unused", async (lang) => loaded({}, { lang })],
  "options.annotations[].class": ["shown", async (name) => annotated({ class: name })],
  "options.annotations[].data key": [
    "is no attribute",
    async (key) => annotated({ data: { [key]: "" } }),
  ],
  "options.annotations[].data value": ["shown", async (note) => annotated({ data: { note } })],
  "options.annotations[].message": ["shown", async (message) => annotated({ message })],
  "options.annotations[].name": ["shown", async (name) => annotated({ name }, name)],
  "options.annotations[].path[]": ["unused", async (name) => unresolved({ path: [name] })],
  "options.folds[].label": [
    "shown",
    async (label) => renderDiff(change(), { folds: [{ side: "additions", lines: [1, 2], label }] }),
  ],
  "options.folds[].name": [
    "shown",
    async (name) =>
      renderDiff(change({ name }), {
        folds: [{ side: "additions", lines: [1, 2], label: "x", name }],
      }),
  ],
  "options.folds[].path[]": ["unused", async (name) => unresolved({ path: [name], label: "x" })],
};

const FILE_CASES: Cases<"renderFile"> = {
  "file.name": ["shown", async (name) => renderFile({ ...NEW, name })],
  "file.contents": ["shown", async (contents) => renderFile({ ...NEW, contents })],
  "file.lang": ["unused", async (lang) => renderFile({ ...NEW, lang })],
  "options.annotations[].class": [
    "shown",
    async (name) => renderFile(NEW, { annotations: [{ ...RANGE, class: name }] }),
  ],
  "options.annotations[].data key": [
    "is no attribute",
    async (key) => renderFile(NEW, { annotations: [{ ...RANGE, data: { [key]: "" } }] }),
  ],
  "options.annotations[].data value": [
    "shown",
    async (note) => renderFile(NEW, { annotations: [{ ...RANGE, data: { note } }] }),
  ],
  "options.annotations[].message": [
    "shown",
    async (message) => renderFile(NEW, { annotations: [{ ...RANGE, message }] }),
  ],
};

const CASES = { renderDiff: DIFF_CASES, renderFile: FILE_CASES } satisfies Record<
  HtmlFunction,
  object
>;

const TAGS = new Set(["DIV", "SECTION", "SPAN", "DETAILS", "SUMMARY"]);

const ATTRIBUTES = new Set([
  "class",
  "role",
  "aria-label",
  "data-lumis-diffs-name",
  "data-lumis-diffs-language",
  "data-lumis-diffs-colors",
  "data-lumis-diffs-controls",
  "data-lumis-diffs-no-symbols",
  "data-lumis-diffs-symbol",
  "data-lumis-diffs-old-definitions",
  "data-lumis-diffs-new-definitions",
  "data-lumis-diffs-range",
  "data-lumis-diffs-message",
  // The one that the cases above ask for.
  "data-note",
]);

/** Parses HTML as a browser does, and checks that the package wrote all of its elements. */
function parse(html: string): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = html;
  const elements = [...page.querySelectorAll("*")];
  expect(elements.length).toBeGreaterThan(5);
  expect(elements.map(({ tagName }) => tagName).filter((tag) => !TAGS.has(tag))).toEqual([]);
  const names = elements.flatMap((element) => element.getAttributeNames());
  expect(names.filter((name) => !ATTRIBUTES.has(name) || name.startsWith("on"))).toEqual([]);
  return page;
}

async function outcomeOf(html: Promise<string>, text: string): Promise<string> {
  let page: HTMLElement;
  try {
    page = parse(await html);
  } catch (error) {
    return String(error);
  }
  const values = [...page.querySelectorAll("*")].flatMap((element) =>
    [...element.attributes].map(({ value }) => value),
  );
  return [page.textContent, ...values].some((value) => value.includes(text)) ? "shown" : "unused";
}

const ROWS = Object.entries(CASES).flatMap(([name, cases]) =>
  Object.entries(cases).flatMap(([path, [outcome, render]]) =>
    HOSTILE.map((text) => ({ name, path, text, outcome, render })),
  ),
);

describe("hostile text", () => {
  it.each(ROWS)("in $path of $name stays text: $text", async ({ text, outcome, render }) => {
    expect(await outcomeOf(render(text), text)).toContain(outcome);
  });

  it.each(HOSTILE)("everywhere in a patch stays text: %s", async (text) => {
    const quoted = text.replaceAll('"', String.raw`\"`);
    const files = parsePatch(
      [
        `diff --git "a/old${quoted}" "b/new${quoted}"`,
        "similarity index 50%",
        `rename from "old${quoted}"`,
        `rename to "new${quoted}"`,
        `--- "a/old${quoted}"`,
        `+++ "b/new${quoted}"`,
        `@@ -1,2 +1,2 @@ context${text}`,
        ` same${text}`,
        `-removed${text}`,
        `+added${text}`,
        "",
      ].join("\n"),
    );
    for (const diffStyle of ["unified", "split"] as const) {
      const page = parse(await renderDiff(files, { diffStyle }));
      for (const place of ["old", "new", "context", "same", "removed", "added"]) {
        expect(page.textContent).toContain(`${place}${text}`);
      }
    }
  });

  // jsdom has no layout, and none of these.
  Object.assign(HTMLElement.prototype, { showPopover: () => {}, scrollIntoView: () => {} });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );

  it.each(HOSTILE)("in a message that attach shows stays text: %s", async (message) => {
    const page = parse(await annotated({ message }));
    document.body.replaceChildren(page);
    attach(page, {});
    page.querySelector<HTMLElement>(".ldf-range")?.focus();

    const box = page.querySelector(".ldf-message");
    expect(box?.textContent).toBe(message);
    expect(box?.children).toHaveLength(0);
  });
});
