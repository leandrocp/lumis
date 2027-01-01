import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "@playwright/test";
import { recordPage } from "./recording.js";

const PACKAGE = join(import.meta.dirname, "..");

/** Builds the demo and uses it as a reader would. */
export async function demoPage(browser: Browser, path: string): Promise<number> {
  execFileSync("pnpm", ["run", "demo"], { cwd: PACKAGE, stdio: ["ignore", "ignore", "inherit"] });
  const html = readFileSync(join(PACKAGE, "demo/out/index.html"), "utf8");
  return recordPage(browser, path, { html, height: 720 }, async (recorder) => {
    const { page } = recorder;
    const added = page.locator("main .ldf-added");
    await recorder.moveTo(page.locator("main .ldf-range").nth(1));
    await recorder.hold(1200);
    await recorder.moveTo(added.nth(1).locator(".ldf-code"), { x: 300 });
    await recorder.click();
    for (const word of ["Which ", "browsers ", "are these?"]) {
      await page.keyboard.type(word);
      await recorder.hold(300);
    }
    await recorder.moveTo(page.getByLabel("Split"));
    await recorder.click();
    await recorder.moveTo(page.getByRole("button", { name: "Comment" }));
    await recorder.click();
    await recorder.moveTo(added.nth(3).locator(".ldf-number"));
    await recorder.click();
    await recorder.moveTo(added.nth(5).locator(".ldf-number"));
    await recorder.click("Shift");
    await recorder.moveTo(page.locator("main summary").first(), { x: 60 });
    await recorder.click();
  });
}
