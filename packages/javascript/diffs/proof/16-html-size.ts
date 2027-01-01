import { escape } from "@lumis-sh/lumis/formatters/html";
import sizes from "./16-html-size.json" with { type: "json" };
import { proofPage, table } from "./page.js";

function readable(bytes: number): string {
  return bytes < 1e6 ? `${Math.round(bytes / 1e3)} kB` : `${(bytes / 1e6).toFixed(2)} MB`;
}

/** The numbers that `measure-html-size.ts` wrote. */
export function htmlSize(): string {
  const after: Readonly<Record<string, Readonly<Record<string, number>>>> = sizes.after;
  const sections = Object.entries(sizes.before).map(([command, before]) => {
    const rows = Object.entries(before).map(([part, size]) => {
      const now = after[command]?.[part] ?? Number.NaN;
      return [part, readable(size), readable(now), `${Math.round((now / size - 1) * 100)}%`];
    });
    return `<h2><code>${escape(command)}</code></h2>${table(["Part", "Before", "After", "Change"], rows)}`;
  });
  return proofPage(
    "The HTML of a large diff is smaller",
    "Classes inside a diff start with ldf-, and a row leaves out the cells that have nothing in them.",
    sections.join(""),
  );
}
