import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { AFTER, ATTACKS, BEFORE, CONTROLS, LEFT_TO_RIGHT_MARK } from "../test/trojan-source.js";
import { DIFF_CSS, proofPage } from "./page.js";

/** The characters of a file name that reads as `src/st.exe.doc` without the mark. */
const NAME = "src/\u202Ecod.exe.ts";

const WORDS = [
  '// "שלום עולם" is Hebrew and "ملف جديد" is Arabic.',
  'greet("שלום", "عالم", 12);',
  '// "שלום\u202E עולם" and "ملف\u2066 جديد" have a character inside.',
  'greet("שלום\u2067", "عالم", 12);',
];

const CSS =
  ".dark { color-scheme: dark; background: #0d1117; padding: 12px; margin: 12px -12px 0; }";

function added(name: string, lines: readonly string[]): FileDiffMetadata {
  return diffFiles(
    { name, contents: "first();\n" },
    { name, contents: `first();\n${lines.join("\n")}\n` },
  );
}

export async function controlCharacters(): Promise<string> {
  const attack = await renderDiff(diffFiles(BEFORE, AFTER));
  const change = diffFiles(
    { name: "src/doc.exe.ts", contents: `check("user");\n` },
    { name: NAME, contents: `check("us\u202Eer");\n` },
  );
  const [context = ""] = ATTACKS;
  const hunks = change.hunks.map((hunk) => Object.assign({}, hunk, { hunkContext: context }));
  return proofPage(
    "Characters that change the order of text have a name",
    "Lines 2 and 5 of the first diff are comments, and line 3 compares with a longer string. The page has no script.",
    `<style>${DIFF_CSS}${CSS}</style>
     ${attack}
     <div class="dark">${attack}</div>
     <h2>In a file name, behind @@ and in a changed word</h2>
     ${await renderDiff({ ...change, hunks }, { diffStyle: "split" })}
     <h2>Hebrew and Arabic, without and with such a character</h2>
     ${await renderDiff(added("words.ts", WORDS), { disableFileHeader: true })}
     <h2>All of them</h2>
     ${await renderDiff(added("all.ts", [`f("${[LEFT_TO_RIGHT_MARK, ...CONTROLS].join(" ")}", 12);`]), { disableFileHeader: true })}`,
  );
}
