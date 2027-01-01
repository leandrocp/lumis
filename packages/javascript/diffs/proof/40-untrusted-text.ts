import { diffFiles, renderDiff } from "../src/index.js";
import type { DiffCodeAnnotation } from "../src/index.js";
import { DIFF_CSS, proofPage } from "./page.js";

const HOSTILE = '"><img src=x onerror=alert(1)></span><script>alert(2)</script>';

const BEFORE = `const a = 1;
const b = 2;
// removed: ${HOSTILE}

const c = 3;
const d = 4;
`;

const AFTER = `const a = 1;
const b = 2;
// added: ${HOSTILE}

const c = 3;
const d = 4;
`;

/** Counts what each half made, once its images had the time to fail. */
const COUNT_SCRIPT = `
  addEventListener("load", () => {
    for (const half of document.querySelectorAll("[data-half]")) {
      const elements = [...half.querySelector(".html").querySelectorAll("*")];
      const isHandler = (name) => name.startsWith("on");
      half.querySelector(".counts").textContent =
        "img elements: " + elements.filter((element) => element.matches("img")).length +
        " · script elements: " + elements.filter((element) => element.matches("script")).length +
        " · attributes that start with on: " +
        elements.flatMap((element) => element.getAttributeNames()).filter(isHandler).length +
        " · calls of alert: " + alerts[half.dataset.half];
    }
  });
`;

const CSS = ".counts { margin: 8px 0 0; color: #1f2328; font-weight: 600; }";

/** Counts the calls of `alert` for the half of the page that holds the script or the broken image. */
const ALERT_SCRIPT = `
  const alerts = { diff: 0, raw: 0 };
  window.alert = () => {
    const source = document.currentScript ?? event.target;
    alerts[source.closest("[data-half]").dataset.half]++;
  };
`;

export async function untrustedText(): Promise<string> {
  const file = diffFiles(
    { name: `old${HOSTILE}.ts`, contents: BEFORE },
    { name: `new${HOSTILE}.ts`, contents: AFTER },
  );
  const marked: DiffCodeAnnotation = {
    side: "additions",
    start: { line: 1, column: 6 },
    end: { line: 1, column: 7 },
    class: HOSTILE,
    data: { note: HOSTILE },
    message: HOSTILE,
  };
  const html = await renderDiff(
    {
      ...file,
      hunks: file.hunks.map((hunk) =>
        Object.assign({}, hunk, { hunkContext: `context${HOSTILE}` }),
      ),
    },
    {
      annotations: [marked],
      folds: [{ side: "additions", lines: [5, 6], label: `label${HOSTILE}` }],
    },
  );
  return proofPage(
    "Hostile text stays text",
    "The same text is in both file names, the hunk context, the code, the fold label, and the class, data and message of the annotation on the first line.",
    `<style>${DIFF_CSS}${CSS}</style><script>${ALERT_SCRIPT}</script>
     <h2>renderDiff</h2>
     <div data-half="diff"><div class="html">${html}</div><p class="counts"></p></div>
     <h2>The same text in a page without renderDiff, to show that it works as an attack</h2>
     <div data-half="raw"><div class="html"><span title="${HOSTILE}</div><p class="counts"></p></div>
     <script>${COUNT_SCRIPT}</script>`,
  );
}
