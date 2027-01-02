# Proofs

One picture per step, drawn from the code in this package. Regenerate them all with `pnpm --filter @lumis-sh/diffs run proof`, or one with its number. The command fails on a picture over 300 KB.

## 01: one command gates every commit

The four steps of `check` and their results, then the lint errors for a file that uses `any`, `!`, `undefined` and a nullable string as a condition.

```bash
pnpm --filter @lumis-sh/diffs run proof 01
```

![Results of the four check steps above the lint errors for the banned patterns](./01-check.png)

## 02: `parsePatch` reads git patches

The data `parsePatch` returns for a patch, beside git's own count for the same text. The patch holds one file of each kind: new, mode change, CRLF, deleted, renamed, empty, binary, no final newline, and names with a space or an accent.

```bash
pnpm --filter @lumis-sh/diffs run proof 02
```

![Table of parsed files beside git's diffstat of the same patch](./02-parse-patch.png)

## 03: `diffFiles` compares two versions of a file

`diffFiles` gets five files of Lumis commit `605f3b65d` before and after it, and never sees the patch. Its counts match git's diffstat, and its hunk ranges match the ones in git's patch.

```bash
pnpm --filter @lumis-sh/diffs run proof 03
```

![Table of compared files beside git's diffstat, above the hunk ranges from both](./03-diff-files.png)

## 04: one HTML string per line, colored from the whole file

Ten lines of a real file, cut from a highlight of the whole file, beside the same lines highlighted alone. Below them are the HTML of one line and the error that names every parser package to install.

```bash
pnpm --filter @lumis-sh/diffs run proof 04
```

![Two columns of the same code, with the lines that lose their classes marked in yellow, above an HTML string and an error](./04-highlight-lines.png)

## 05: `renderDiff` draws a unified diff

Two files of the same commit: a new one, and one with two hunks. The page has a strict Content Security Policy, and its own CSS gives every `span` a red dashed border, which the diff ignores. A blocked style fails the command.

```bash
pnpm --filter @lumis-sh/diffs run proof 05
```

With `color-scheme: light`:

![Unified diff of two files in the GitHub light theme, with line numbers and hunk headers](./05-render-diff-light.png)

The same HTML and CSS with `color-scheme: dark`:

![The same diff in the GitHub dark theme](./05-render-diff-dark.png)

A third file without its header and line numbers, and with long lines wrapped:

![Diff of a Markdown file with no file name and no line numbers, and a long line wrapped over three rows](./05-render-diff-options.png)

## 06: the data matches `@pierre/diffs` 1.7.3

For eight inputs, the fields where `diffFiles` and that library's `parseDiffFromFile` disagree, which is none, and whether `renderDiff` gives the same HTML from both. Below are all fields of one hunk from each.

```bash
pnpm --filter @lumis-sh/diffs run proof 06
```

![Table of inputs with no differing field, above the matching fields of one hunk](./06-pierre-data.png)

## 07: changed words are marked

`renderDiff` marks the words that differ between a removed line and the added line that replaces it. In the first diff, `const user = load()` pairs with the second added line, because that is the one it shares words with. The third diff shows a limit of Lumis: it compares a Devanagari virama on its own, so when the old and the new word both have one, each word gets two marks. A virama has no width of its own, so the two look like one, and the text below the diff lists them.

```bash
pnpm --filter @lumis-sh/diffs run proof 07
```

![Four diffs with the changed words on a stronger background](./07-changed-words.png)

## 08: split view

`diffStyle: "split"` draws the old file on the left and the new one on the right, first with long lines cut off by each side's own scroll bar, then with them wrapped.

```bash
pnpm --filter @lumis-sh/diffs run proof 08
```

![Two diffs in split view, one scrolling and one wrapping](./08-split-view.png)

## 09: `renderFile` draws one file

A whole file with its name and line numbers, from the same rows and CSS as a diff.

```bash
pnpm --filter @lumis-sh/diffs run proof 09
```

![A TypeScript file with line numbers and syntax colors, in a light and a dark theme](./09-render-file.png)

## 10: `renderDiff` takes a patch

One hunk of a parsed patch, colored from both whole files that `loadDiffFiles` returns, beside the same hunk colored from its own lines. Some of the rows that differ have other classes with the same color in this theme.

```bash
pnpm --filter @lumis-sh/diffs run proof 10
```

![The same hunk twice, with the line numbers of differing rows in yellow](./10-patch-only.png)

## 11: a large diff can be copied

Select all and copy in Chromium, for a diff of more than 11,000 rows. Chromium writes the CSS of every copied element into the clipboard, so the reset that keeps the page's own CSS out has to be short. The second row puts back the `all: revert` that this package used before, which crashes the tab. The command fails when a line is missing from the clipboard.

```bash
pnpm --filter @lumis-sh/diffs run proof 11
```

![Table of two copies, one complete and one that crashed the tab](./11-copy.png)

## 12: two large diffs in the browser and on the server

Two diffs of microsoft/TypeScript, with `content-visibility: auto` as the package sets it and with `visible` for comparison. Each file says how many rows it has, and the page height before scrolling shows how close that comes to the real height. The pages have no script, and copying the larger one takes more memory than the 4 GB of the machine that measured them. Step 24 copies it with `attach`.

```bash
pnpm --filter @lumis-sh/diffs run proof 12
```

The picture shows the numbers in `12-large-diffs.json`. Measure them again with a clone of microsoft/TypeScript that has the tags v5.4.5, v5.7.3 and v5.8.3:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-large-diffs.ts /path/to/TypeScript
```

![Tables of browser times with and without the property](./12-large-diffs.png)

On the server, each row is `renderDiff` in Node, from parsed data to HTML, with the files already in memory. The first row of each diff is the default, and the second is the same without the names of definitions from step 46. The third has `wholeFileMaxLines: Infinity`, and the last has no `loadDiffFiles`. "Files by hunk" are the ones whose hunks are highlighted on their own: those above the limit, and without `loadDiffFiles` all files but the new and the deleted ones. "Parsed" is the source that Lumis parses for the colors. Names take a second parse of every file, also above the limit.

The smaller diff touches 13 generated files of 1 MB each, and the limit of 10,000 lines leaves them out. Each number is the median of three processes that took turns, with the fastest and the slowest. All of them take about 45 minutes, and `12-server.json` has every run:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-server.ts /path/to/TypeScript
```

The last table highlights 1, 2, 4 and 8 files at a time. It gains nothing, because Lumis runs a formatter of our own on the main thread: only its built-in formatters run on the native worker threads. So `renderDiff` does one file after another. Measure it again with:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-concurrency.ts /path/to/TypeScript
```

![Tables of server times and memory in both runtimes, with the default limit, without names, without a limit and without loadDiffFiles, and for 1 to 8 files at a time](./12-server-cost.png)

A CPU profile of the addon runs without names shows where the time goes, in one process with four runs per column. Most of it is Lumis's parse and queries. Lumis also maps every position of a source between UTF-8 and UTF-16 for the marks of changed words, which takes up to a fifth:

| Part                                                         | 11,704 lines, default | 11,704 lines, `Infinity` | 70,614 lines, default | 70,614 lines, `Infinity` |
| ------------------------------------------------------------ | --------------------- | ------------------------ | --------------------- | ------------------------ |
| Parse and queries in the addon                               | 54.8%                 | 63.3%                    | 57.6%                 | 56.8%                    |
| Position maps of Lumis                                       | 17.9%                 | 19.6%                    | 15.9%                 | 19.3%                    |
| Lumis `renderLinesFromEvents`, which makes the lines of HTML | 6.4%                  | 4.0%                     | 11.2%                 | 10.0%                    |
| Garbage collection                                           | 6.3%                  | 7.1%                     | 4.6%                  | 6.8%                     |
| Finding the language of each file                            | 2.5%                  | 3.3%                     | 2.3%                  | 1.8%                     |
| Everything else, with the rows and the changed words         | 12.1%                 | 2.7%                     | 8.4%                  | 5.3%                     |

## 13: a screen reader says what was added and removed

The rows of one hunk beside what Chromium's accessibility tree holds for each, which is what a screen reader gets. The sign of a changed row has the name "added" or "removed" there, and the page shows only `+` or `-`. The command fails when a changed row lacks its word or another row has one.

```bash
pnpm --filter @lumis-sh/diffs run proof 13
```

![A hunk above a table of its rows, where changed rows say added or removed](./13-screen-reader.png)

## 14: `renderFile` shows a range of lines

`lines: [3, 7]` shows five lines with the numbers and colors they have in the whole file. Below them, the same five lines passed as a file of their own: the comment loses its color, because the line that opens it is missing.

```bash
pnpm --filter @lumis-sh/diffs run proof 14
```

![Lines 3 to 7 of a file above the same lines rendered alone with wrong colors](./14-file-lines.png)

## 15: a slow file loses its colors and the rest of the diff keeps them

Two files in one call with a time limit of 20 ms. The one with 100,001 lines reaches it, so it is drawn as plain text with its changed words, and its header says why. The command fails unless exactly one file reaches the limit.

```bash
pnpm --filter @lumis-sh/diffs run proof 15
```

![A diff without colors that says it is not highlighted, above one with colors](./15-time-limit.png)

## 16: smaller HTML for the same picture

The bytes of two diffs of microsoft/TypeScript by what they are for, before and after this step. Classes inside a diff start with `ldf-` and not with `lumis-diffs-`, and a row has no cell for a line number or a sign that it lacks.

```bash
pnpm --filter @lumis-sh/diffs run proof 16
```

The picture shows the numbers in `16-html-size.json`. Measure the current code again with a clone of microsoft/TypeScript:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-html-size.ts /path/to/TypeScript after
```

![Two tables of bytes before and after, by part, raw and compressed](./16-html-size.png)

## 17: annotations mark exact characters

Four ranges, each with a class and a `data-severity`: a string with an operator and an identifier on each side, one from inside a string across two line breaks and a blank line, and a name behind an emoji. Below them is the HTML of the line with the emoji. The colors of the ranges come from the page's own CSS, which is behind the package's.

```bash
pnpm --filter @lumis-sh/diffs run proof 17
```

![A diff with colored boxes around ranges of characters, above the HTML of one line](./17-annotations.png)

## 18: folds open without a script

Two folds on one file, the second one open, and then both open in split view. Each is a `<details>`, so the browser opens it, also when its find matches inside. In split view one fold covers both sides.

```bash
pnpm --filter @lumis-sh/diffs run proof 18
```

![A diff with a closed and an open fold, above a split view with both open](./18-folds.png)

## 19: unchanged lines between hunks open in place

`expandUnchanged: true` adds the lines that the hunks leave out, each run of them as one closed row with its number of lines. In the first diff one run is open, and its line numbers lead up to the hunk below. The second diff is in split view.

```bash
pnpm --filter @lumis-sh/diffs run proof 19
```

![A diff with an open run of unchanged lines, above a split view with closed ones](./19-expand-unchanged.png)

## 20: comments under lines

`attach` draws two comments on a unified and a split view. The mouse resolves one of them, adds one on line 2 and resolves another. In split view, the rows part for a comment and join again when it goes.

The pictures with a mouse come from Playwright, which sends the browser real input events. The arrow is drawn where the mouse is. The page has a policy that allows its own scripts and styles only, and the text in the picture gives the size of the script at this step. They also need `ffmpeg`.

```bash
pnpm --filter @lumis-sh/diffs run proof 20
```

![A mouse adds and resolves comments under lines of a diff](./20-comments.gif)

## 21: events of lines and tokens

The mouse moves over the code, clicks the token `sleep`, rests on `Error` and clicks a line number. Below the diff, the page prints what each callback of `attach` got last. The two elements and the browser's event are left out. `symbol` is the definition around the line.

```bash
pnpm --filter @lumis-sh/diffs run proof 21
```

![A mouse moves over a diff while the page prints the token and the line under it](./21-events.gif)

## 22: selected lines

The mouse selects line 2, extends the range with Shift and adds a second one with ⌘. Then the keyboard takes over from the last click: arrows, Enter, Shift with arrows, and Escape. The page shows the keys above the diff and what `onLineSelected` got below it.

```bash
pnpm --filter @lumis-sh/diffs run proof 22
```

![A mouse and then a keyboard select lines of a diff](./22-selection.gif)

## 23: messages on ranges

The mouse goes to a range, to a second one inside it and onto the message itself. Then the Tab key stops at each of the three ranges, and Escape hides the last message.

```bash
pnpm --filter @lumis-sh/diffs run proof 23
```

![A mouse and then the Tab key show messages under ranges of a diff](./23-messages.gif)

## 24: code is copied as plain text

The mouse marks the same lines in a diff without `attach` and in one with it, and pastes each into a box that takes formatted text. The first paste brings colors and the second one only the code. This page alone allows `style` attributes, so that the first paste can show them.

```bash
pnpm --filter @lumis-sh/diffs run proof 24
```

The table shows the numbers in `24-copy.json`, from a machine with 4 GB of memory. A line that differs has a no-break space, which Chromium's own copy turns into a space. Measure them again with a clone of microsoft/TypeScript:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-copy.ts /path/to/TypeScript
```

![A mouse copies code from two diffs into two boxes, above a table of two large diffs](./24-copy.gif)

## 25: copying can stay with the browser

The mouse marks a paragraph of the page and the first lines of the diff under it, and pastes both into a box. By default the paragraph loses its bold words and its link. With `disablePlainTextCopy`, the browser copies text and HTML, so they stay.

```bash
pnpm --filter @lumis-sh/diffs run proof 25
```

![A mouse copies a paragraph with a diff from two pages into two boxes](./25-copy-switch.gif)

## 26: a comment form in React

`FileDiff` starts on HTML that a server rendered. A click on line 4 opens a form, and the keyboard types into it. "Load comments" then replaces every object of the list twice, and the text and its count stay. The table lists every package in the client script of this example, which is `react-app.tsx`. Lumis and its parsers are not in it.

```bash
pnpm --filter @lumis-sh/diffs run proof 26
```

![A mouse opens a comment form under a line, and the typed text stays while other comments appear](./26-react.gif)

## 27: the same events in three browsers

The same mouse and key events go to Chromium, Firefox and WebKit, and the table shows what each page answered. All three give the same answers. Firefox counts fewer selected lines because it puts the name and the counts of each file header on one line. WebKit here is Playwright's build for Linux, which is not Safari.

```bash
pnpm --filter @lumis-sh/diffs run proof 27
```

The table shows the numbers in `27-browsers.json`. Measure them again with the clone of step 12, on Linux with `xvfb`, `openbox` and `xdotool` for the find bar:

```bash
xvfb-run -a bash -c 'openbox & pnpm --filter @lumis-sh/diffs exec tsx proof/measure-browsers.ts /path/to/TypeScript'
```

![A table of what three browsers do with the same events, and their times for two large diffs](./27-browsers.png)

## 28: a page to try

`demo` writes one HTML file that loads nothing else. The mouse reads a message on a range, opens a comment form on a line and types into it. The form keeps its text in the split view. Then the mouse saves the comment, selects three lines and opens the unchanged lines above the change.

```bash
pnpm --filter @lumis-sh/diffs run proof 28
```

![A mouse uses the demo page: a message, a comment form, the split view, selected lines and an open fold](./28-demo.gif)

## 29: `parsePatch` agrees with git on real commits

For each commit, the patch of `git show` goes through `parsePatch`, and the script compares the type of each change, its paths and its line counts with `git show --raw --numstat`. The first four repositories give their last 1,000 commits. Those have no path that git quotes and no file that becomes a link, so the chosen commits of rails and pandoc add them.

The one disagreement is in how git counts. `--numstat` has one line for a file that becomes a symbolic link, and the patch has two sections, a deleted and a new file with the same name. `parsePatch` returns what the patch says. It rejects the combined diff that `git show` prints for a merge with conflicts, because such a diff has a column of signs for each parent. Add `--diff-merges=first-parent` to get a patch it reads.

```bash
pnpm --filter @lumis-sh/diffs run proof 29
```

The picture shows the numbers in `29-history.json`. Measure them again with bare clones, 1,000 commits deep or more:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/measure-history.ts 1000 TypeScript.git cargo.git godot.git git.git rails.git,0fc5b06c08,3d9a98b474,2ef1458833,519035c909,3ff39494cd,0b1a87f73c,8e31fa3b72,cfaaacd976,436ed51711,f12109448b,eb23754ebb,1ec5c2674f pandoc.git,8831b48b9d,11facf72cd,79d6b45566,27b3146bce,62e2ee16cb,fdfe8494ca,836ba8694d
```

![Two tables of commits and files where parsePatch and git agree, by repository and by kind of file](./29-history.png)

## 30: the examples run

The command starts `examples/node-server.ts` and `examples/static-page.ts` and opens what they make. It fails when the browser reports an error, such as a style that the policy blocks. The Next.js example is type-checked only, because `next` is not a dependency of this package.

```bash
pnpm --filter @lumis-sh/diffs run proof 30
```

![The page of the Node server with its policy above the static page of a commit in split view](./30-examples.png)

## 31: comment rows in Vue and Svelte

Each example shows the HTML with `v-html` or `{@html}` and calls `attach` when it is mounted. A click on a line opens a field that the framework draws, and text in one field stays when the next one opens. `test:browsers` runs both examples in Chromium, Firefox and WebKit, and checks that an unmount takes the rows and the listeners away.

```bash
pnpm --filter @lumis-sh/diffs run proof 31
```

![A mouse opens two comment fields in the Vue example and then two in the Svelte example](./31-vue-svelte.gif)

## 32: the package in a project outside the repository

The command packs the package, installs the tarball with npm into a new folder with the newest published Lumis, and runs what the picture lists. It fails when npm prints a warning, when the HTML is not the same as with the Lumis of this repository, when TypeScript finds an error, or when a relative link of the README has no file in the tarball. TypeScript also reads four of the shipped examples. It publishes nothing and needs the npm registry. Since step 46 it also needs a published Lumis that has `outline`, which 0.10.16 does not.

```bash
pnpm --filter @lumis-sh/diffs run proof 32
```

![Terminal output of packing, installing, rendering and type checks, above the diff that the installed package rendered](./32-package.png)

## 33: taps and a swipe

The dot is a finger. It swipes over the code, which scrolls and calls nothing, taps a line, writes into the comment field that opens, and taps a line number. The list below the diff shows each call.

This is Playwright's Chromium with the settings of a Pixel 7, which is emulation and not a phone. `test:browsers` runs the same taps there and in Playwright's WebKit with the settings of an iPhone 15. Playwright cannot swipe in WebKit, so there the tests only send the pointer events that start a swipe.

```bash
pnpm --filter @lumis-sh/diffs run proof 33
```

![On an emulated phone, a finger scrolls the code, taps a line, writes a comment and selects a line](./33-touch.gif)

## 34: line numbers stay while the code scrolls sideways

Each diff is there twice, at the start and with the code scrolled by 90 pixels. The numbers and the signs stay at the left edge, in both views and with or without line numbers, and the rows keep the colors of changes and of the selection. The page sets the scroll position with a script, and the diff itself has none. `test:browsers` reads the positions of the cells in Chromium, Firefox and WebKit.

```bash
pnpm --filter @lumis-sh/diffs run proof 34
```

![Unified and split diffs, each at the start and scrolled, with the line numbers in the same place](./34-fixed-numbers.png)

## 35: a message covers no comment field

A click on the marked line opens a field under it, and the message goes above the line. After a click on the line before it, fields are on both sides, and the message goes below the lower one.

```bash
pnpm --filter @lumis-sh/diffs run proof 35
```

![A mouse opens comment fields below and above a line, and the message of the line moves out of their way](./35-message-place.gif)

## 36: closed rows keep their label

The label of a fold and of unchanged lines stays at the left edge while the code scrolls by 90 pixels, and the closed row fills the width of the diff. The last fold is open.

```bash
pnpm --filter @lumis-sh/diffs run proof 36
```

![Unified and split diffs with closed rows, each at the start and scrolled, with the labels in the same place](./36-closed-rows.png)

## 37: a theme without a background color

`neosolarized` names no background. The diff gets `Canvas`, the page color of the browser in a light and in a dark page, so no code shows through the line numbers. The last pair sets `--lumis-diffs-bg` instead.

```bash
pnpm --filter @lumis-sh/diffs run proof 37
```

![Three pairs of diffs in one theme on white, on black and on dark blue, with readable line numbers after a scroll](./37-no-background.png)

## 38: a diff in a right-to-left page

Each diff is in a left-to-right and in a right-to-left page, and both look the same. The Hebrew and the Arabic file name keep their order around the arrow, and the counts and the fold's number of lines stay behind the text they belong to.

```bash
pnpm --filter @lumis-sh/diffs run proof 38
```

![Three pairs of diffs that look the same, with the page text beside them on the left and on the right](./38-right-to-left.png)

## 39: a comment above a range keeps its focus

In split view, a comment row cuts the rows in two, and one part moves to a new element. That is now the part without the focus. The marked word keeps its outline and its message while a comment opens and closes above it.

```bash
pnpm --filter @lumis-sh/diffs run proof 39
```

![A marked word with an outline and a message, which both stay while a comment field opens and closes two lines above](./39-focus.gif)

## 40: hostile text stays text

One text that tries to add an image and a script is in every place of a diff that takes text. The diff shows it as it is, and the page calls no `alert`. Below, the same text goes into the page without `renderDiff`, and `alert` runs twice. `test/untrusted-text.test.ts` has the full list of places.

```bash
pnpm --filter @lumis-sh/diffs run proof 40
```

![A diff that shows the hostile text in its names, context, code and fold label, with counts of zero under it](./40-untrusted-text.png)

## 41: characters that reorder code have a name

Each bidirectional control character is a mark with its name, and the text around it has the order of the source. Hebrew and Arabic are still drawn from right to left, with such a character in them too.

```bash
pnpm --filter @lumis-sh/diffs run proof 41
```

![Comments and a string with marks such as U+202E in them, in a light and a dark diff, in a file name and between Hebrew and Arabic words](./41-control-characters.png)

## 42: the header says when a file has such a character

The first two files have one in their code and in their name. The third one has it in a line that the diff does not show, and the last one has none. The page draws the red edge with `[data-lumis-diffs-controls]`.

```bash
pnpm --filter @lumis-sh/diffs run proof 42
```

![Four files, three with a note about control characters in the header and a red edge on the left](./42-control-notice.png)

## 43: the same attack in `@pierre/diffs`

`@pierre/diffs` 1.7.3, this package before step 41, and this package now draw the same two versions of one file. The first two show the lines in an order that the code does not have. `run proof` does not make this picture, because the package does not depend on that library: version 1.7.3 was installed from npm in a folder outside the repository, `preloadDiffHTML` from `@pierre/diffs/ssr` rendered `BEFORE` and `AFTER` of `test/trojan-source.ts` with the themes `github-light` and `github-dark`, and a Playwright script put its HTML and both versions of ours into one page in Chromium, each in a shadow root.

![Two diffs in which a comment reads as a check for isAdmin, above one that names the control characters in it](./43-trojan-source.png)

## 44: U+200E, U+200F and U+061C around numbers

U+200F and U+061C are for Hebrew and Arabic text. In front of a number in code, each of them makes the browser draw `10 - 3` as `3 - 10`. With a mark, the line and the file name have the order of the source, and the Hebrew and Arabic words still read from right to left.

U+200E does the opposite: behind a Hebrew or Arabic word, it puts the numbers after it in the order of the source. In a comment it still does that, with its mark. Between tokens the order is right without it, as step 45 shows.

```bash
pnpm --filter @lumis-sh/diffs run proof 44
```

![Lines as plain text, where two of them read as 3 - 10, beside a diff with marks, where they read as 10 - 3](./44-direction-marks.png)

## 45: Hebrew and Arabic words in code

Each token stands behind the one before it, and only the words in a comment or a string read from right to left. On the left is the same code as a browser draws it. In the last diff the second word of a comment changes, and the first one stays to the right of it. `test/token-order.browser.ts` compares random statements with their tokens drawn one by one, in three browsers.

```bash
pnpm --filter @lumis-sh/diffs run proof 45
```

![Lines with Hebrew and Arabic words, mixed up as plain text and in the order of the source in a diff](./45-token-order.png)

## 46: the header of a hunk names what it changes

Git puts the nearest line above a hunk that looks like the start of something behind `@@`. That line can belong to another function, or to the class around the one that changed. The path comes from the parsed file. `test/symbols.test.ts` has the paths of four commits, written by hand from their source.

```bash
pnpm --filter @lumis-sh/diffs run proof 46
```

![A TypeScript, a Rust, a Python and a Go hunk, with the text of git on the left and the path on the right](./46-symbols.png)

![The text of git and the path of all hunks of four files](./46-symbols-table.png)

## 47: a file says why it has no names

The first file has a name, and the second one has none because its function has a syntax error. The last two have no names at all: Lumis has none for CSS, and the last file is known from its patch alone. The page draws the yellow line with `[data-lumis-diffs-no-symbols]`.

```bash
pnpm --filter @lumis-sh/diffs run proof 47
```

![Four files, two with a yellow line under them that says no-query and patch](./47-no-symbols.png)

## 48: a summary by definition

The changed lines of a Lumis commit, counted for the innermost definition around each of them, as Markdown beside the diff and as JSON. `test/summarize.test.ts` has the counts of two more commits, written by hand. For the changes to `src/compiler/checker.ts` between TypeScript 5.4.5 and 5.8.3, a patch of 943 KB, the JSON takes 81 KB and the Markdown 56 KB.

```bash
pnpm --filter @lumis-sh/diffs run proof 48
```

![A diff of four hunks beside a list of three definitions and the other lines](./48-summarize.png)

![The same summary as JSON](./48-summarize-json.png)

## 49: annotations find a definition by its path

Each note names a definition as `summarize` does. The mark covers all of it or only its name, in both versions. `onUnresolvedPaths` says why one note is not drawn. `test/paths.test.ts` has a case for each reason.

```bash
pnpm --filter @lumis-sh/diffs run proof 49
```

![A table of six notes with their outcomes, above a Go diff with the marks of five](./49-path-annotations.png)

## 50: folds find a definition by its path

The closed row of `runTests` holds the removed and the added lines of the function. Both views say that the old version has 18 lines and the new one 10.

```bash
pnpm --filter @lumis-sh/diffs run proof 50
```

![Two hunks with three definitions as closed rows, in unified and in split view](./50-path-folds.png)

## 51: `@pierre/diffs` draws the definition of each hunk

`FileDiff` of `@pierre/diffs` 1.7.3 gets a file from `parsePatch` and the list from `toPierreAnnotations`. It draws each annotation in a row under its line, and in split view only on the side of the line. It cannot put the name into its "unmodified lines" row, which is where `renderDiff` has it: the function that could is deprecated there.

```bash
pnpm --filter @lumis-sh/diffs run proof 51
```

![Two hunks of a Go file in the other library, with the name of a definition under a line of each](./51-pierre.png)

## 52: Alt selects a whole definition

The mouse clicks a line number in `test` and one in `runTests` with Alt. Then it clicks the first line of `runner`, and Alt with Enter takes the rest of it. Below the diff is what `onLineSelected` got.

```bash
pnpm --filter @lumis-sh/diffs run proof 52
```

![A mouse with Alt selects a type and a function, and the keyboard an interface](./52-select-definition.gif)

## 53: a review agent puts its notes on a diff

The command runs `examples/review-agent.ts`, which has a fixed list of notes in place of a model. The picture shows what it prints, which is the Markdown that a model would read and the note that the diff cannot show, above the page that it writes. The page marks the definition of each note that it lists.

```bash
pnpm --filter @lumis-sh/diffs run proof 53
```

![A summary of five changes and one ambiguous note, above a list of three notes and the diff with their marks](./53-review-agent.png)

## 54: a method that is declared outside its type has the type in its path

Two Go types have a method `Len`. Their hunks, their notes and their lines in the summary are apart. A note on `Len` alone is ambiguous, and one on `Reset` alone is drawn, because one type has it.

```bash
pnpm --filter @lumis-sh/diffs run proof 54
```

![Two hunks with ByAge › Len and ByName › Len, above a table of three notes and a summary](./54-receiver.png)

## 55: Alt selects a definition with its comment

The mouse clicks the number of a comment line with Alt, and then one inside the other function. Both times the selection has the comment and the function. In the unified view, the removed first line above the new one is not part of it.

```bash
pnpm --filter @lumis-sh/diffs run proof 55
```

![A mouse with Alt selects a function from its comment, and another one from its code](./55-select-comment.gif)

## 56: a fold closes the comment with the definition

The fold has the path of `retry`. Its 11 lines are the 4 of the comment and the 7 of the function.

```bash
pnpm --filter @lumis-sh/diffs run proof 56
```

![The fold of a function closed, opened with its comment inside, and in split view](./56-fold-comment.png)

## 57: a changed comment counts for its definition

The comment of `sleep` changes and its code does not. The summary has both lines under the function.

```bash
pnpm --filter @lumis-sh/diffs run proof 57
```

![A diff with a changed comment above its summary, which counts two functions and no other lines](./57-summarize-comment.png)

## 58: a hunk in an ExUnit test has the name of the test

```bash
pnpm --filter @lumis-sh/diffs run proof 58
```

![Two hunks of an Elixir test file, each with its module, its describe and its test](./58-exunit.png)

## 59: a language with a new outline query has names

The installed `@lumis-sh/queries` has no outline query for JSON, and JSON was not in the list of languages that this package had. The page loads JSON with such a query, and the hunks have the keys around their change.

```bash
pnpm --filter @lumis-sh/diffs run proof 59
```

![Two hunks of a package.json, one with exports, a dot and types in its header, and one with scripts and test](./59-new-language.png)

## 60: above 10,000 lines, `wholeFileMaxLines` decides where the colors come from

A hunk of a file of 10,591 lines, which starts inside of a comment. By default, a hunk of such a long file is highlighted on its own, so the lines of the comment have the colors of code. With `wholeFileMaxLines: Infinity`, they have the colors of the whole file. Step 12 shows what that costs.

```bash
pnpm --filter @lumis-sh/diffs run proof 60
```

The picture shows the HTML in `60-long-file.json`. Render it again with a clone of microsoft/TypeScript that has the tags v5.7.3 and v5.8.3:

```bash
pnpm --filter @lumis-sh/diffs exec tsx proof/render-long-file.ts /path/to/TypeScript
```

![The same hunk twice, first with a comment in the colors of code and then in gray](./60-long-file.png)

## 61: a file named like a language or an extension is not in that language

Two files without an extension. `tool` has a `#!` line for Python and has its colors, and its hunk has the name of the function. `go` has no such line and is plain text. Before, `tool` was Bash, which has the extension `.tool`, and `go` was Go. The table shows the `data-lumis-diffs-language` of each file element.

```bash
pnpm --filter @lumis-sh/diffs run proof 61
```

![A table with tool as python and go as plaintext, above a diff of tool in the colors of Python and one of go without colors](./61-file-language.png)
