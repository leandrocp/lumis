import { chromium } from "@playwright/test";
import type { CDPSession } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { commitDiffs } from "./03-diff-files.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

const NAME = "packages/javascript/lumis/src/formatter/html-multi-themes.ts";

/** What holds text or has a name. */
const SPOKEN_ROLES: ReadonlySet<string> = new Set(["StaticText", "image"]);

/**
 * The texts in the accessibility tree of each row. They come from Chromium and
 * not from Playwright's `ariaSnapshot`, which works the tree out by itself and
 * lists texts that Chromium leaves out.
 */
async function rowTexts(session: CDPSession): Promise<string[][]> {
  const { nodes } = await session.send("Accessibility.getFullAXTree");
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const textsBelow = (id: string): string[] => {
    const node = byId.get(id);
    if (node == null) return [];
    if (node.ignored || !SPOKEN_ROLES.has(String(node.role?.value))) {
      return (node.childIds ?? []).flatMap((child) => textsBelow(child));
    }
    return [String(node.name?.value)];
  };

  const { root } = await session.send("DOM.getDocument");
  const { nodeIds } = await session.send("DOM.querySelectorAll", {
    nodeId: root.nodeId,
    selector: ".lumis-diffs-row",
  });
  return Promise.all(
    nodeIds.map(async (nodeId) => {
      const { node } = await session.send("DOM.describeNode", { nodeId });
      const row = nodes.find(({ backendDOMNodeId }) => backendDOMNodeId === node.backendNodeId);
      if (row == null) throw new Error("The accessibility tree lacks a row");
      return textsBelow(row.nodeId);
    }),
  );
}

export async function spokenRows(): Promise<string> {
  const html = await renderDiff(commitDiffs().filter(({ name }) => name === NAME));
  const page = `<style>${DIFF_CSS}</style>${html}`;
  const kinds = [...html.matchAll(/lumis-diffs-row lumis-diffs-(\w+)/gu)].map(([, kind]) => kind);

  const browser = await chromium.launch();
  let spoken: string[][] = [];
  try {
    const tab = await browser.newPage();
    await tab.setContent(page);
    // The tree has no rows before the browser has drawn them.
    await tab.evaluate(
      "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
    );
    spoken = await rowTexts(await tab.context().newCDPSession(tab));
  } finally {
    await browser.close();
  }

  const rows = spoken.map((texts, index) => {
    const kind = kinds[index] ?? "";
    const words = texts.filter((text) => text === "added" || text === "removed");
    const expected = kind === "added" || kind === "removed" ? kind : "";
    if (words.join(" ") !== expected) {
      throw new Error(`Row ${index + 1} says "${words.join(" ")}" and not "${expected}"`);
    }
    return [kind, texts.join(" ").replaceAll(/\s+/gu, " ").trim()];
  });
  if (rows.length !== kinds.length) throw new Error("The accessibility tree lacks a row");
  return proofPage(
    "A screen reader says what was added and removed",
    `The diff of ${NAME}, and the texts of each row in Chromium's accessibility tree.`,
    `${page}<h2>What a screen reader gets</h2>${table(["Row", "Texts"], rows)}`,
  );
}
