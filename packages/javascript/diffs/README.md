# @lumis-sh/diffs

Diff and code rendering on top of [Lumis](https://lumis.sh). It takes a patch or two versions of a file and returns a highlighted diff as finished HTML, which needs no script, no shadow root and no `style` attribute.

The package is private and under construction. In the Lumis repository, `packages/javascript/diffs/proof/README.md` shows what each step added.

## Render a diff

```ts
import { buildDiffCss, diffFiles, renderDiff } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const file = diffFiles(
  { name: "math.ts", contents: "const a = 1\n" },
  { name: "math.ts", contents: "const a = 2\n" },
);

const html = await renderDiff(file);
const css = buildDiffCss({ light: githubLight, dark: githubDark });
```

Put `css` on the page once, as a file or in a `<style>` with your policy's nonce. The parser package of the file's language, here `@lumis-sh/wasm-typescript`, has to be installed.

The language comes from the file name. When no language claims the name, it comes from the start of the source, such as `#!/usr/bin/env python3`, and a file with neither is plain text. `lang: "python"` beside `name` and `contents` overrides both.

Colors follow the page's `color-scheme`, so a page that sets none shows the light theme:

```css
:root {
  color-scheme: light dark;
}
```

Line numbers and signs stay at the left edge while the code scrolls sideways under them. A few themes, such as `neosolarized`, have no background color. Their diffs get `Canvas`, the browser's own page color for the `color-scheme`, which can differ from the background that your CSS sets. `--lumis-diffs-bg` on `.lumis-diffs` overrides it.

A diff reads from left to right in every page, also under `<html dir="rtl">`. Comment rows keep the direction of the page.

`renderFile({ name, contents })` draws one file in the same look. `lines: [3, 7]` shows only those lines, colored from the whole file.

Two complete programs: [node-server.ts](./examples/node-server.ts) sends a page under a strict Content Security Policy, and [static-page.ts](./examples/static-page.ts) writes the changes between two commits to an HTML and a CSS file.

## Render a patch

`parsePatch` reads `git diff` and `diff -u` text. A patch leaves out most of the file, so give `renderDiff` a way to fetch both versions:

```ts
import { parsePatch, renderDiff } from "@lumis-sh/diffs";

const html = await renderDiff(parsePatch(patch), {
  loadDiffFiles: async (file) => ({
    oldFile: { name: file.name, contents: await readOldVersion(file.prevName ?? file.name) },
    newFile: { name: file.name, contents: await readNewVersion(file.name) },
  }),
});
```

Without `loadDiffFiles`, each hunk is highlighted on its own. Some lines then get other colors, and the file's element has `data-lumis-diffs-colors="patch"`. A file that only its `#!` line identifies is plain text when the patch does not show that line. The same happens to a file of more than 10,000 lines, see [Large diffs](#large-diffs).

## Names of changed definitions

The header of a hunk names the definitions around its first changed line that is in one, such as `Store › load`, in place of the text that git has behind `@@`. The row has the same text in `data-lumis-diffs-symbol`. The names come from both versions of the file: from the new one when an added line is in a definition, and from the old one when only a removed line is. A method that is declared outside its type has the name of the type in front, such as `ByAge › Len` in Go.

The comment directly above a definition is part of it here, for the header, `summarize`, a fold, an event and a selection. A blank line between them ends that. In Elixir, attributes such as `@doc` and `@spec` count as its comment.

A language has names when the installed `@lumis-sh/queries` has an outline query for it. Version 0.26.7 has one for Elixir, Go, Java, JavaScript, Python, Rust, TSX and TypeScript. A hunk without a changed line in a definition keeps git's text. So does one whose first such line is in a definition with a syntax error, because that name would be a guess. A file without any names says why in `data-lumis-diffs-no-symbols`:

| Value                                         | Meaning                                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patch`                                       | Only the patch is known. Pass `loadDiffFiles`.                                                                                                     |
| `no-query`                                    | The installed `@lumis-sh/queries` has no outline query for the language. A version before 0.26.7 has none at all.                                  |
| `no-parser`                                   | The parser package of the language is not installed, or Lumis does not take its version. `renderDiff` throws when it needs the package for colors. |
| `parse-failed`, `time-limit` or `match-limit` | Lumis could not read the definitions of the file. The time limit is 5 seconds, and `budget` does not change it.                                    |

`disableSymbols: true` turns the names off, also for [annotations](#by-the-name-of-a-definition) and folds with a `path`, and saves a second parse of each file, see [Large diffs](#large-diffs).

## Summary of a diff

`summarize` takes the same data and `loadDiffFiles` as `renderDiff`, and counts the changed lines of each definition. Its result has no HTML and every field is always there, so it fits a prompt or a check in CI. `summaryToMarkdown` turns it into a list:

```ts
import { summarize, summaryToMarkdown } from "@lumis-sh/diffs";

const summary = await summarize(parsePatch(patch), { loadDiffFiles });
const comment = summaryToMarkdown(summary);
```

```md
1 file, +12 -1

- `src/store.ts` changed, +12 -1
  - method `Store › load` +8 -1
  - other lines +4 -0
```

A line counts for the innermost definition around it, an added one in the new file and a removed one in the old file. `other` has the lines outside every definition, those in a definition with a syntax error, and all lines of a file without names. `noSymbols` then says why, with the values from above. The file of a language whose parser package is not installed has `no-parser` there, and `summarize` does not throw for it.

`toPierreAnnotations` gives the definition of each hunk to a page that still draws with `@pierre/diffs`. Its list goes into `lineAnnotations` of that library's `FileDiff`, for one file, and `metadata` has the `path` and the `kind`:

```ts
import { toPierreAnnotations } from "@lumis-sh/diffs";

const lineAnnotations = await toPierreAnnotations(file, { loadDiffFiles });
```

Each one is on the changed line that names the hunk, and that library draws it in a row below. The list is empty for a file without names and with `disableSymbols`. It throws when the parser package of the language is not installed.

## Annotations

`annotations` puts a `<span>` around characters, such as the range of a compiler error. Lines count from 1 and columns from 0 in UTF-16 code units, and `end` is behind the last character. A language server counts lines from 0, so add 1 to its lines:

```ts
const html = await renderDiff(file, {
  annotations: [
    {
      side: "additions",
      start: { line: 12, column: 4 },
      end: { line: 12, column: 9 },
      class: "error",
      data: { code: "TS2304" },
    },
  ],
});
```

Each span has the class `ldf-range`, which draws an underline, and your `class` and `data-` values. Put your CSS behind the CSS of `buildDiffCss` to change its look. In a diff of several files, each annotation also needs the `name` of its file. `renderFile` takes the same annotations without `side` and `name`.

### By the name of a definition

An annotation can have a `path` in place of a range, as `summarize` returns it. It then marks that definition in each version that has it:

```ts
const html = await renderDiff(files, {
  loadDiffFiles,
  annotations: [
    { name: "src/store.ts", path: ["Store", "load"], message: "This can return null now." },
  ],
  onUnresolvedPaths: (unresolved) => {
    for (const { item, reason } of unresolved) console.warn(item.path, reason);
  },
});
```

The mark covers the whole definition without its comment and has the class `ldf-definition`, because a hunk often leaves out the line with the name. When the diff shows only the comment of a definition, the mark is on the comment. `part: "name"` marks only the name. `side` looks in one version, and `kind` tells a Rust `struct` from its `impl`, or a TypeScript `interface` from a variable with the same name. Pass the `kind` of `summarize` too, and fewer paths are ambiguous.

The path of a Go method starts with its type: `["ByAge", "Len"]`. `["Len"]` means the same method as long as only one type has a `Len`. With a second type, also in the other version of the file, it is ambiguous. A function `Len` has the path `["Len"]` itself, so that path then means the function.

A path that names nothing to draw is never left out in silence. `onUnresolvedPaths` gets all of them in one call, and the rest of the diff is drawn. Without it, `renderDiff` throws an `UnresolvedPathError`, which has the same list in `unresolved`. `item` is the object that you passed, `side` is the version that the reason is about, or null, and `reason` is one of these, or a value from [Names of changed definitions](#names-of-changed-definitions):

| Reason          | Meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `no-file`       | The diff has no file with this `name`.                                      |
| `no-definition` | The file has no definition with this path, `kind` and `side`.               |
| `ambiguous`     | It means more than one. Add `kind`, `side` or the type of the method.       |
| `syntax-error`  | The definition or one around it has a syntax error, so its name is a guess. |
| `not-shown`     | The diff leaves out every line that the mark would cover.                   |
| `disabled`      | `disableSymbols` is on.                                                     |

[review-agent.ts](./examples/review-agent.ts) is a complete program for a review agent: it prints the summary that a model would read, draws a fixed list of notes by `path`, and prints the ones that the diff cannot show.

## Folds

`folds` shows lines as one closed row with a label and their number. The reader opens it in place without a script, and the browser's find opens one that it matches in:

```ts
const html = await renderDiff(file, {
  folds: [{ side: "additions", lines: [3, 40], label: "generated code" }],
});
```

A fold can have a `path` in place of `side` and `lines`, which works [as in an annotation](#by-the-name-of-a-definition):

```ts
const html = await renderDiff(file, {
  folds: [{ path: ["tests"], label: "tests" }],
});
```

It closes both versions of the definition with their comments in one row, or in one row each when other code is between them, as after a move. The number counts the lines that the diff shows of each version: `18 → 10 lines` when the old one has 18 and the new one 10, and one number when both have the same.

Folds of one side cannot overlap. In split view, the rows above, inside and below a fold scroll sideways on their own.

`expandUnchanged: true` adds the unchanged lines between hunks in the same way, each run of them as one closed row. The HTML then holds the whole file. A patch does not have these lines, so a file from `parsePatch` also needs `loadDiffFiles`. A fold that ends inside such a run continues in its row, so it shows as two closed rows.

## Comments

`attach` from `@lumis-sh/diffs/attach` adds interaction to the HTML of `renderDiff` once it is on the page. It is a script of its own, so a server render does not load it. It works under a strict Content Security Policy and loads nothing else.

`lineAnnotations` and `renderAnnotation` put your own elements into full-width rows under lines:

```ts
import { attach } from "@lumis-sh/diffs/attach";

// `element` holds the HTML of `renderDiff`.
const diff = attach(element, {
  lineAnnotations: [{ side: "additions", lineNumber: 12, metadata: { text: "Why 3?" } }],
  renderAnnotation: ({ metadata }) => {
    const comment = document.createElement("p");
    comment.textContent = metadata.text;
    return comment;
  },
});
```

`metadata` is yours. `lineNumber: 0` puts a comment above the first row, and in a diff of several files each annotation also needs the `name` of its file. A line that the diff does not show gets no comment, and one in a closed fold shows its comment when the reader opens the fold.

`diff.setLineAnnotations(annotations)` replaces the comments. An object that was in the last list keeps its element, so text that a reader is typing stays. `diff.cleanUp()` takes everything away again. In split view, the rows above and below a comment scroll sideways on their own.

## Events

`attach` calls you when a reader uses a line or a token. A token is a piece of code with one color:

```ts
attach(element, {
  onLineClick: ({ annotationSide, lineNumber, numberColumn, symbol }) => {},
  onTokenClick: ({ tokenText, scope, language, lineNumber, lineCharStart }) => {},
  onTokenEnter: ({ tokenElement }) => {},
});
```

`scope` is Lumis's name for what the token is, such as `function.call`, and `language` is the language of the file, also for code in another language inside it. An unchanged line counts as a line of the new file, except on the left of a split view. `numberColumn` is true for a click on the line number. A mark inside a token, such as a changed word, cuts it into two tokens.

`symbol` has the `path` and the `kind` of the innermost definition around the line, in the version that the line is of. It is null outside every definition, in one with a syntax error, with `disableSymbols`, and for a file [without names](#names-of-changed-definitions). The server finds the definitions and writes those of the shown lines into the HTML once per file, so no parser runs in the browser. They add 114 KB to the 5.1 MB of a diff of 11,704 lines, and 14 KB after Brotli.

A click that ends a text selection calls nothing, so a reader can mark code to copy it. Each event has one listener on `element`, whatever the size of the diff.

On a phone, a tap does what a click does. A swipe over the code scrolls it and calls nothing, and `onTokenEnter` is for the mouse only.

## Line selection

`enableLineSelection` lets a reader select lines by their numbers:

```ts
const diff = attach(element, {
  enableLineSelection: true,
  selectedLines: { start: 3, side: "additions", end: 7 },
  onLineSelected: (range, ranges) => {},
});
```

- A click selects a line, and a click on the only selected line takes the selection away.
- Shift and a click extend the last range.
- Ctrl or ⌘ and a click add another range, or remove the one under the mouse.
- Alt and a click select the innermost definition around the line, such as a whole function. On a Mac, that is the Option key.

On the keyboard, Tab goes to one line number of the diff and arrow keys go from there. Enter and Space do what a click does, with the same extra keys. Shift and an arrow extend the range, and Escape takes the selection away. Each Enter or Space also calls `onLineClick`.

A selected definition has the lines that the diff shows of it and of its comment, in the version of the line under the mouse. In the unified view, a removed first line above the new one is then not part of it. Where there is no definition, Alt selects the line alone, see `symbol` in [Events](#events) for when that is.

`range` is the one that changed last, or null, and `ranges` holds all of them. A range that starts on one side and ends on the other has an `endSide`. In split view, a range on one side selects only that half. `diff.setSelectedLines(ranges)` changes the selection from your code and calls nothing. Change the colors with the CSS variables `--lumis-diffs-selected` and `--lumis-diffs-selected-bg`.

With `disableLineNumbers` there is no number to click, so only `selectedLines` and `setSelectedLines` select.

## Messages on ranges

Give an annotation a `message`, and `attach` shows it while the mouse or the focus is on its range. It needs no option there:

```ts
const html = await renderDiff(file, {
  annotations: [
    {
      side: "additions",
      start: { line: 12, column: 4 },
      end: { line: 12, column: 9 },
      message: "Cannot find name 'retry'.",
    },
  ],
});

// On the page:
attach(element, {});
```

The message is plain text. Tab stops once at each range, a click keeps the message until the next one, and Escape hides it. It is under the range, or where it covers no comment row when one is open there. A range inside another one shows both messages. Without `attach`, the message is only in the HTML, as `data-lumis-diffs-message`.

## Copying

`attach` puts plain text into the clipboard when a reader copies code, without line numbers and signs. The browser on its own adds HTML with the colors, which is 34 MB for a diff of 11,704 lines. Text that a reader copies from inside a comment stays as the browser copies it.

A selection that starts in your own text and ends in the diff is also copied as plain text, so your text loses its formatting. `disablePlainTextCopy: true` leaves all copying to the browser:

```ts
attach(element, { disablePlainTextCopy: true });
```

Chromium then needs the memory that [Large diffs](#large-diffs) names, so keep the default for a diff of tens of thousands of lines.

A selection that runs over a comment holds the text of the comment too, and a split view puts the old lines in front of the new ones.

## React

`FileDiff` from `@lumis-sh/diffs/react` shows HTML that `renderDiff` or `renderFile` made on a server, and runs `attach` on it. The client bundle holds no highlighter. It needs `react` and `react-dom` 18 or later:

```tsx
"use client";

import { FileDiff } from "@lumis-sh/diffs/react";

export function Review({ html, comments, onComment }: ReviewProps) {
  return (
    <FileDiff
      prerenderedHTML={html}
      lineAnnotations={comments}
      renderAnnotation={({ metadata }) => <Thread key={metadata.id} thread={metadata} />}
      options={{ onLineClick: onComment, enableLineSelection: true }}
    />
  );
}
```

`options` takes the functions and switches of `attach`. `renderAnnotation` returns any React node. Give it a `key`, and the comment keeps its state, such as typed text, when the list has new objects or the HTML changes to another view. Without a `key`, its line and its place among the comments of that line decide.

With `selectedLines`, the selection is what you pass, and `onLineSelected` tells you what the reader wants. Without it, the component keeps the selection itself.

The server's HTML has the diff but no comments. They come when React starts in the browser. `prerenderedHTML` goes into the page as it is, so pass only what this package made.

For the Next.js App Router, [page.tsx](./examples/next-app-router/app/page.tsx) renders the diff in a server component and [review.tsx](./examples/next-app-router/app/review.tsx) shows it in a client component. Its [next.config.mjs](./examples/next-app-router/next.config.mjs) keeps Lumis's native addon out of the server bundle.

## Vue and Svelte

Both show the HTML themselves, so they need only `attach`. [DiffReview.vue](./examples/vue/DiffReview.vue) and [DiffReview.svelte](./examples/svelte/DiffReview.svelte) open a comment under a line that a reader clicks, and call `cleanUp` when they leave the page.

## Hebrew and Arabic in code

A browser draws `/* ملف */ - 10 - 3;` with the subtraction inside the comment. This package draws each token behind the one before it, and the words in a comment or a string still read from right to left, also where a changed word or an annotation cuts them. It follows the section on bidirectional ordering in [UTS 55](https://www.unicode.org/reports/tr55/#Ordering).

Sentences in Markdown, and the text of a file without colors, have the order that the browser gives them. So do words that have no token of their own and no token between them.

This needs the CSS of `buildDiffCss`. In the HTML, a token beside or with such words has the attribute `data-lumis-diffs-ltr`, and the code stays as it is.

## Characters that reorder code

A mark goes on each invisible character that changes the order of the text drawn after it: U+061C, U+200E, U+200F, U+202A to U+202E and U+2066 to U+2069. Unicode calls them `Bidi_Control`. With them, a comment can look like a condition that runs, which is known as [Trojan Source](https://trojansource.codes), and `10 - 3` can look like `3 - 10`. In code, in file names and behind `@@`, the mark is the name of the character, such as `U+202E`, and the text around it keeps its order. Hebrew and Arabic are still drawn from right to left.

U+200E is the one that keeps its effect. In a comment or a string, it puts the numbers behind a Hebrew or Arabic word in the order of the source, and never out of it.

A file that has one says "bidirectional control characters" in its header, and its element has `data-lumis-diffs-controls="bidi"`, for a page that wants to warn in its own way. This covers lines that the diff does not show when the whole file is known, and only the lines of the patch without `loadDiffFiles`.

The character stays in the HTML inside an element with the class `ldf-control`, so copied code, `tokenText` and columns still have it. The mark needs the CSS of `buildDiffCss`. Your own texts, such as the label of a fold or the message of a range, are shown as they are.

## Slow files

Lumis stops highlighting a file after 5 seconds. That file is then drawn without colors, its header says so, and its element has `data-lumis-diffs-colors="none"`. The other files keep their colors. Change the limit with Lumis's `budget` option, in milliseconds:

```ts
const html = await renderDiff(files, { budget: { timeLimit: 1000 } });
```

## Large diffs

On the server, `renderDiff` parses both versions of each file in full and then colors only the lines that the diff shows. The colors are those of the whole file. A file with Hebrew or Arabic letters is colored in full, because the place of such a word can depend on other lines.

A changed file with more than 10,000 lines in its longer version is the exception. Each of its hunks is highlighted on its own, as without `loadDiffFiles`, and its element has `data-lumis-diffs-colors="patch"`. Some lines then get other colors than in the whole file. A hunk that starts inside of a comment shows the rest of that comment as code. In two diffs of TypeScript, 1,282 of 3,394 and 4,222 of 21,121 rows of its long `.ts` files have other colors. The first diff also has 13 generated `.lcl` files with 2,691 rows. They are plain text by default, and only their full text shows that they are XML.

`wholeFileMaxLines` moves the limit, and `Infinity` turns it off:

```ts
const html = await renderDiff(files, { loadDiffFiles, wholeFileMaxLines: Infinity });
```

Before you turn it off, know what it costs:

- It takes the time to parse the long files. A diff of 11,704 lines with 18 such files, 13 of them generated ones of 1 MB, takes 19.4 seconds and 1.1 GB of memory instead of 2.5 seconds and 0.7 GB. One of 70,614 lines with 4 such files takes 9.9 seconds instead of 8.0. These times are without names, in Node with Lumis's native addon.
- It can need another parser. Lumis finds the language of some files only in their full text, such as in a `#!/bin/bash` on the first line. The hunks of such a long file are plain text by default. With `Infinity`, `renderDiff` throws when the parser package of that language is not installed.
- A long file can reach [the time limit](#slow-files) of Lumis, and is then drawn without any colors. By default its hunks have colors.

The names of changed definitions come from a second parse of both versions of each file, also above the limit. They take the first diff from 2.5 to 5.9 seconds and the second from 8.0 to 12.1. `disableSymbols: true` gives the time back:

```ts
const html = await renderDiff(files, { loadDiffFiles, disableSymbols: true });
```

The limit does not apply where every line is shown: `renderFile`, a new or a deleted file, and `expandUnchanged`. Leave out large generated files there, or cache the HTML. Steps 12 and 60 of `proof/README.md` in the repository have the numbers and a picture of both kinds of colors.

`wholeFileMaxLines` takes the place of `tokenizeMaxLength` in `@pierre/diffs`. Both count the lines of the longer version. Above its limit, 100,000 by default, that library shows plain text, and this one still colors the hunks.

Each file is a `<section>` with `content-visibility: auto`, so the browser lays out and draws only the files near the screen. Find, select all and copy still cover the whole diff. Without `attach`, Chromium needs more than 4 GB of memory to copy a diff of 70,614 lines at once, and the tab ends when there is no more. With `attach`, the same copy takes 0.4 seconds. In Firefox, a screen reader gets the code of a file only once the file is near the screen.

## Develop

Build Lumis once, because this package imports its `dist`:

```bash
pnpm --filter @lumis-sh/lumis run build
pnpm --filter @lumis-sh/lumis run build:native
```

Types, formatting, lint and tests run as one command. No CI job runs them for this package, so run it before every commit:

```bash
pnpm --filter @lumis-sh/diffs run check
```

The tests of `attach` and the React component, and those of the Vue and Svelte examples, run in Chromium, Firefox and WebKit. Chromium and WebKit also run touch tests with the settings of a phone:

```bash
pnpm --filter @lumis-sh/diffs exec playwright install --with-deps
pnpm --filter @lumis-sh/diffs run test:browsers
```

One page shows the package in use, with the script and the CSS in the file. The command prints its path and the nonce of its policy, and takes another nonce as an argument:

```bash
pnpm --filter @lumis-sh/diffs run demo
```

The proof pictures need Chromium:

```bash
pnpm --filter @lumis-sh/diffs run proof
```
