import results from "./27-browsers.json" with { type: "json" };
import { proofPage, table } from "./page.js";

/** What one browser did with the same mouse and key events. */
export interface BrowserResult {
  /** Name and version. */
  browser: string;
  mouse: string;
  keys: string;
  copy: string;
  message: string;
  colors: string;
  find: string;
  large: readonly DrawnDiff[];
}

export interface DrawnDiff {
  /** Lines of the patch. */
  lines: number;
  /** Milliseconds until the page is drawn, with `content-visibility: auto` and without. */
  auto: number;
  visible: number;
  /** Lines in the selection after select all. */
  selected: number;
}

const ROWS: Readonly<Record<string, (result: BrowserResult) => string>> = {
  "Click line 2, Shift and click line 4, Ctrl and click line 7": ({ mouse }) => mouse,
  "Tab, two arrows down, Enter, Shift and arrow, then Escape": ({ keys }) => keys,
  "Copy line 2": ({ copy }) => copy,
  "Mouse on a range with a message (popover)": ({ message }) => message,
  "Background in light and dark (light-dark())": ({ colors }) => colors,
  "Ctrl+F for a text in the second of two closed folds": ({ find }) => find,
};

const LARGE_ROWS: Readonly<Record<string, (diff: DrawnDiff) => string>> = {
  "drawn with content-visibility: auto": ({ auto }) => `${auto.toLocaleString("en")} ms`,
  "drawn with content-visibility: visible": ({ visible }) => `${visible.toLocaleString("en")} ms`,
  "lines after select all": ({ selected }) => selected.toLocaleString("en"),
};

/** Three rows for each large diff. */
function largeRows(): string[][] {
  const sizes = results[0]?.large ?? [];
  return sizes.flatMap(({ lines }, index) =>
    Object.entries(LARGE_ROWS).map(([name, read]) =>
      [`${lines.toLocaleString("en")} lines, ${name}`].concat(
        results.flatMap(({ large }) => large[index] ?? []).map((diff) => read(diff)),
      ),
    ),
  );
}

/** The results that `measure-browsers.ts` wrote. */
export function browsers(): string {
  const rows = Object.entries(ROWS).map(([name, read]) =>
    [name].concat(results.map((result) => read(result))),
  );
  return proofPage(
    "The same events in three browsers",
    "Playwright's builds for Linux. Its WebKit has Safari's engine but not Safari's settings or its macOS keys.",
    table(["", ...results.map(({ browser }) => browser)], rows.concat(largeRows())),
  );
}
