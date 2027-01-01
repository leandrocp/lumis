import { devices } from "@playwright/test";
import type { Browser, Locator } from "@playwright/test";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { Recorder, scenePage } from "./recording.js";

const DEVICE = "Pixel 7";
const HEIGHT = 560;

const CSS = `
  body { padding: 16px 12px; }
  textarea { display: block; box-sizing: border-box; width: calc(100% - 24px); height: 44px; margin: 6px 12px; font: 16px/1.5 system-ui, sans-serif; }
  ol { margin: 12px 0 0; padding-inline-start: 24px; font: 13px/1.6 ui-monospace, "DejaVu Sans Mono", monospace; }
`;

const SCRIPT = `
  const list = document.querySelector("ol");
  const log = (text) => list.append(Object.assign(document.createElement("li"), { textContent: text }));
  const comments = [];
  const diff = LumisDiffs.attach(document.querySelector("#diff"), {
    enableLineSelection: true,
    renderAnnotation: () => document.createElement("textarea"),
    onLineClick: ({ annotationSide: side, lineNumber, numberColumn }) => {
      log("onLineClick: line " + lineNumber + (numberColumn ? ", its number" : ""));
      if (numberColumn) return;
      comments.push({ side, lineNumber });
      diff.setLineAnnotations(comments);
    },
    onTokenEnter: ({ tokenText }) => log("onTokenEnter: " + tokenText),
    onLineSelected: (range) => log("onLineSelected: line " + range?.start),
  });
`;

/** Draws the finger, which a screenshot does not hold. */
const FINGER = `(() => {
  const dot = document.createElement("div");
  dot.popover = "manual";
  Object.assign(dot.style, { position: "fixed", inset: "auto", margin: 0, padding: 0, width: "28px", height: "28px",
    border: "2px solid #fff", borderRadius: "50%", background: "#0969daaa", pointerEvents: "none" });
  document.body.append(dot);
  window.finger = null;
  window.drawArrow = () => {
    if (dot.matches(":popover-open")) dot.hidePopover();
    if (window.finger == null) return;
    dot.style.left = window.finger.x - 16 + "px";
    dot.style.top = window.finger.y - 16 + "px";
    dot.showPopover();
  };
})()`;

interface Place {
  x: number;
  y: number;
}

/** A point in the middle of an element's height, `x` pixels from its left edge. */
async function placeOf(target: Locator, x: number): Promise<Place> {
  const box = await target.boundingBox();
  if (box == null) throw new Error(`${String(target)} is not on the page`);
  return { x: box.x + x, y: box.y + box.height / 2 };
}

/** Plays taps and a swipe on an emulated phone and writes them as a GIF. */
export async function touchInput(browser: Browser, path: string): Promise<number> {
  const { viewport, ...device } = devices[DEVICE] ?? {};
  if (viewport == null) throw new Error(`Playwright has no device ${DEVICE}`);
  const context = await browser.newContext({
    ...device,
    viewport: { ...viewport, height: HEIGHT },
    deviceScaleFactor: 1.25,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const html = scenePage({
    title: "A finger on the diff",
    note: `Playwright's Chromium as a ${DEVICE}. This is emulation, not a phone.`,
    body: `<div id="diff">${await renderDiff(retryDiff())}</div><ol></ol>`,
    css: CSS,
    script: SCRIPT,
    height: HEIGHT,
  });
  await page.setContent(
    html.replace("<head>", '<head><meta name="viewport" content="width=device-width">'),
  );
  await page.evaluate(FINGER);
  const recorder = new Recorder(page);
  const session = await context.newCDPSession(page);

  /** Shows the finger at a place for some time, or nowhere. */
  const show = async (at: Place | null, ms: number): Promise<void> => {
    await page.evaluate(`window.finger = ${JSON.stringify(at)}`);
    await recorder.hold(ms);
  };
  const tap = async (target: Locator, x: number): Promise<void> => {
    const at = await placeOf(target, x);
    await show(at, 500);
    await page.touchscreen.tap(at.x, at.y);
    await show(at, 200);
    await show(null, 900);
  };
  const swipe = async (target: Locator, x: number, distance: number): Promise<void> => {
    const start = await placeOf(target, x);
    const touch = async (type: "touchStart" | "touchMove", at: Place): Promise<void> => {
      await session.send("Input.dispatchTouchEvent", { type, touchPoints: [at] });
      await show(at, 110);
    };
    await touch("touchStart", start);
    const step = Math.sign(distance) * 30;
    for (let moved = step; Math.abs(moved) <= Math.abs(distance); moved += step) {
      await touch("touchMove", { ...start, x: start.x + moved });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await show(null, 900);
  };

  await show(null, 1000);
  const added = page.locator(".ldf-added");
  await swipe(added.nth(0).locator(".ldf-code"), 250, -210);
  await swipe(added.nth(0).locator(".ldf-code"), 250, 210);
  await tap(added.nth(1).locator(".ldf-code"), 60);
  await tap(page.locator("textarea"), 60);
  for (const word of ["Cap ", "this ", "wait."]) {
    await page.keyboard.type(word);
    await recorder.hold(350);
  }
  await tap(added.nth(2).locator(".ldf-number"), 20);
  await recorder.hold(1200);
  await context.close();
  if (errors.length > 0) throw new Error(`${path}: ${errors.join("\n")}`);
  return recorder.save(path);
}
