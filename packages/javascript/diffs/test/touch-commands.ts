/** Touch input for tests in a phone's browser, which Vitest has no function for. */
import type { Locator } from "@playwright/test";
import type { BrowserCommandContext } from "vitest/node";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** Taps an element, `x` pixels from its left edge or in the middle. */
    tap: (selector: string, x?: number) => Promise<void>;
    /** Puts a finger on an element, `x` pixels from its left edge, and moves it to the left. */
    swipeLeft: (selector: string, x: number, distance: number) => Promise<void>;
  }
}

const STEP = 10;

export async function tap(
  { iframe }: BrowserCommandContext,
  selector: string,
  x?: number,
): Promise<void> {
  await iframe.locator(selector).tap(x == null ? {} : { position: { x, y: 10 } });
}

/** Needs Chromium. Playwright has no swipe, and only Chromium takes the touches of one. */
export async function swipeLeft(
  { page, context, iframe }: BrowserCommandContext,
  selector: string,
  x: number,
  distance: number,
): Promise<void> {
  const box = await boxOf(iframe.locator(selector));
  const session = await context.newCDPSession(page);
  const start = box.x + x;
  const y = box.y + box.height / 2;
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", at?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at == null ? [] : [{ x: at, y }],
    });
  await touch("touchStart", start);
  for (let moved = STEP; moved <= distance; moved += STEP) await touch("touchMove", start - moved);
  await touch("touchEnd");
  await session.detach();
}

async function boxOf(locator: Locator): Promise<{ x: number; y: number; height: number }> {
  const box = await locator.boundingBox();
  if (box == null) throw new Error(`${String(locator)} is not on the page`);
  return box;
}
