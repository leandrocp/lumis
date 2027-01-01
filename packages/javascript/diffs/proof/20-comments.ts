import type { Browser } from "@playwright/test";
import { diffFiles, renderDiff } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";
import { record } from "./recording.js";

const BEFORE = `export function retry(task: Task, times = 3) {
  let attempt = 0;
  while (attempt < times) {
    attempt += 1;
    if (run(task)) return;
  }
  throw new Error("gave up");
}
`;

const AFTER = `export function retry(task: Task, times = 3) {
  for (let attempt = 1; attempt <= times; attempt++) {
    if (run(task)) return;
    sleep(2 ** attempt * 100);
  }
  throw new Error(\`gave up after \${times} attempts\`);
}
`;

/** A small change to draw interactions on. */
export function retryDiff(): FileDiffMetadata {
  const name = "retry.ts";
  return diffFiles({ name, contents: BEFORE }, { name, contents: AFTER });
}

const CSS = `
  .comment { display: flex; gap: 12px; align-items: center; margin: 6px 12px; padding: 8px 12px; border: 1px solid #d0d7de; border-radius: 6px; background: #fff; font: 13px/1.5 system-ui, sans-serif; color: #1f2328; }
  .comment p { flex: 1; margin: 0; }
  button { padding: 2px 10px; border: 1px solid #d0d7de; border-radius: 6px; background: #f6f8fa; font: 12px/20px system-ui, sans-serif; }
  button:hover { background: #ddf4ff; }
`;

const SCRIPT = `
  let comments = [
    { side: "deletions", lineNumber: 4, metadata: "Who waits between attempts?" },
    { side: "additions", lineNumber: 4, metadata: "100 ms is short for a network call." },
  ];
  const diffs = [...document.querySelectorAll(".lumis-diffs")].map((element) =>
    LumisDiffs.attach(element, { lineAnnotations: comments, renderAnnotation: draw }));
  function show(next) {
    comments = next;
    for (const diff of diffs) diff.setLineAnnotations(comments);
  }
  function draw(comment) {
    const box = document.createElement("div");
    const text = document.createElement("p");
    const button = document.createElement("button");
    box.className = "comment";
    text.textContent = comment.metadata;
    button.textContent = "Resolve";
    button.addEventListener("click", () => show(comments.filter((other) => other !== comment)));
    box.append(text, button);
    return box;
  }
  document.querySelector("#add").addEventListener("click", () =>
    show([...comments, { side: "additions", lineNumber: 2, metadata: "A new comment on line 2." }]));
`;

export async function commentRows(browser: Browser, path: string): Promise<number> {
  const diff = retryDiff();
  const scene = {
    title: "Comments under lines",
    note: "attach() with lineAnnotations and renderAnnotation, on a unified and a split view.",
    body: `<p><button id="add">Comment on line 2</button></p>
      ${await renderDiff(diff, { disableFileHeader: true })}<br>
      ${await renderDiff(diff, { disableFileHeader: true, diffStyle: "split" })}`,
    css: CSS,
    script: SCRIPT,
    height: 870,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    await recorder.moveTo(page.getByRole("button", { name: "Resolve" }).nth(2));
    await recorder.click();
    await recorder.moveTo(page.locator("#add"));
    await recorder.click();
    await recorder.moveTo(page.getByRole("button", { name: "Resolve" }).nth(1));
    await recorder.click();
  });
}
