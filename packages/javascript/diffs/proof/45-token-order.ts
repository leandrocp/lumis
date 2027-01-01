import { diffFiles, renderDiff } from "../src/index.js";
import { pair, PAIR_CSS } from "./44-direction-marks.js";
import { DIFF_CSS, proofPage } from "./page.js";

const CODE = [
  "/* ملف */ - 10 - 3;",
  "x = שלום - עולם - 10;",
  'f("שלום", "עולם", 12);',
  // oxlint-disable-next-line no-template-curly-in-string -- The code that is shown has a template string.
  "x = `${שלום - 10} עולם`;",
  "f( // א) שלום עולם (1, 2)",
];

const STYLES = [".שלום, .עולם > .ملف {", "  color: red; /* שלום עולם */", "}"];

export async function tokenOrder(): Promise<string> {
  const name = "src/greeting.ts";
  const html = await renderDiff(
    diffFiles(
      { name, contents: "greet(1); // שלום עולם\n" },
      { name, contents: "greet(1); // שלום חבר\n" },
    ),
  );
  return proofPage(
    "Hebrew and Arabic words in code",
    "On the right, each token stands behind the one before it, and only the words in a token read from right to left. In the last diff the second word of a comment changes, and the first one stays to the right of it.",
    `<style>${DIFF_CSS}${PAIR_CSS}</style>${await pair("src/words.ts", CODE)}
     ${await pair("src/words.css", STYLES)}
     <h2>A changed word</h2>${html}`,
  );
}
