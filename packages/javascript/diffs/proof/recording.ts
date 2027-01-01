import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import type { Browser, Locator, Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { DIFF_CSS, proofPage } from "./page.js";

/** The client script as a page loads it, in one file with the global `LumisDiffs`. */
export const SCRIPT = bundle();

function bundle(): string {
  const { outputFiles } = buildSync({
    entryPoints: [join(import.meta.dirname, "../src/attach.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    globalName: "LumisDiffs",
    target: "es2022",
    write: false,
  });
  const [file] = outputFiles;
  if (file == null) throw new Error("esbuild wrote no file");
  return file.text;
}

/** The size of the script, for the text of a proof. */
export function scriptSize(): string {
  const bytes = Buffer.from(SCRIPT);
  const [raw, compressed] = [bytes, brotliCompressSync(bytes)].map(({ length }) =>
    length.toLocaleString("en"),
  );
  return `attach() is ${raw} bytes minified and ${compressed} with Brotli.`;
}

export interface Scene {
  title: string;
  /** What the recording shows. The size of the script follows it. */
  note: string;
  /** Trusted HTML. */
  body: string;
  css?: string;
  /** What the page does with `LumisDiffs.attach`. */
  script: string;
  /** Whether `script` brings all that it needs, so that the page has no `LumisDiffs`. */
  hasOwnBundle?: boolean;
  height: number;
  /** Lets the page show HTML with `style` attributes that somebody pastes. */
  allowsPastedStyles?: boolean;
}

const WIDTH = 900;

/** A page that allows its own style and scripts and nothing else. */
export function scenePage(scene: Scene): string {
  const { title, note, body, css = "", script, hasOwnBundle, allowsPastedStyles } = scene;
  const pasted = allowsPastedStyles === true ? "; style-src-attr 'unsafe-inline'" : "";
  const policy = `default-src 'none'; style-src 'nonce-n1'; script-src 'nonce-n1'${pasted}`;
  const [library, size] = hasOwnBundle === true ? ["", ""] : [SCRIPT, scriptSize()];
  return proofPage(title, `${note} ${size}`, `<style>${DIFF_CSS}${css}</style>${body}`)
    .replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replaceAll("<style>", '<style nonce="n1">')
    .replace(
      "</body>",
      () => `<script nonce="n1">${library}</script><script nonce="n1">${script}</script></body>`,
    );
}

/**
 * Draws an arrow where the mouse is, since a screenshot does not hold the real
 * one. It is a popover so that it stays above every other popover.
 */
const ARROW = `(() => {
  const arrow = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  arrow.setAttribute("viewBox", "0 0 16 24");
  arrow.innerHTML = '<path d="M1 1v17l4-4 3 7 3-1-3-7h6z" fill="#000" stroke="#fff" stroke-width="1.5"/>';
  const box = document.createElement("div");
  box.popover = "manual";
  box.append(arrow);
  Object.assign(box.style, { position: "fixed", inset: "auto", margin: 0, padding: 0, border: 0,
    width: "16px", height: "24px", background: "none", overflow: "visible", pointerEvents: "none" });
  document.body.append(box);
  let x = -30, y = -30;
  addEventListener("pointermove", (event) => { x = event.clientX; y = event.clientY; }, true);
  window.drawArrow = () => {
    if (box.matches(":popover-open")) box.hidePopover();
    box.style.left = x + "px";
    box.style.top = y + "px";
    box.showPopover();
  };
})()`;

/** Moves the mouse over a page and keeps a picture of each step. */
export class Recorder {
  readonly #frames: { picture: Buffer; ms: number }[] = [];
  #x = WIDTH - 60;
  #y = 40;

  constructor(readonly page: Page) {}

  /** Keeps the page as it is now for some time. */
  async hold(ms: number): Promise<void> {
    await this.page.evaluate("window.drawArrow()");
    await this.page.evaluate("new Promise((done) => requestAnimationFrame(() => done()))");
    this.#frames.push({ picture: await this.page.screenshot(), ms });
  }

  /** Moves the mouse in a line to a point of an element, over everything in between. */
  async moveTo(target: Locator, at: { x?: number; y?: number } = {}): Promise<void> {
    const box = await target.boundingBox();
    if (box == null) throw new Error(`${String(target)} is not on the page`);
    const x = box.x + (at.x ?? box.width / 2);
    const y = box.y + (at.y ?? box.height / 2);
    const steps = Math.max(4, Math.min(14, Math.round(Math.hypot(x - this.#x, y - this.#y) / 30)));
    const [startX, startY] = [this.#x, this.#y];
    for (let step = 1; step <= steps; step++) {
      const part = step / steps;
      await this.page.mouse.move(startX + (x - startX) * part, startY + (y - startY) * part);
      await this.hold(60);
    }
    [this.#x, this.#y] = [x, y];
  }

  /** Clicks where the mouse is, while a key is down when `key` names one. */
  async click(key: string | null = null): Promise<void> {
    if (key != null) {
      await this.page.keyboard.down(key);
      await this.hold(300);
    }
    await this.page.mouse.down();
    await this.page.mouse.up();
    await this.hold(900);
    if (key != null) await this.page.keyboard.up(key);
  }

  /** Holds the button down from where the mouse is to another place. */
  async drag(target: Locator, at: { x?: number; y?: number } = {}): Promise<void> {
    await this.page.mouse.down();
    await this.moveTo(target, at);
    await this.page.mouse.up();
    await this.hold(600);
  }

  async press(key: string, ms = 600): Promise<void> {
    const keys = key.split("+");
    for (const name of keys) await this.page.keyboard.down(name);
    await this.hold(ms);
    for (const name of keys.toReversed()) await this.page.keyboard.up(name);
  }

  /** Writes the frames as a GIF and returns its size in bytes. */
  save(path: string): number {
    const folder = mkdtempSync(join(tmpdir(), "lumis-diffs-proof-"));
    try {
      const list = this.#frames.map(({ picture, ms }, index) => {
        writeFileSync(join(folder, `${index}.png`), picture);
        return `file ${index}.png\nduration ${ms / 1000}\n`;
      });
      // The list needs the last frame twice, or ffmpeg drops its time.
      const last = `file ${this.#frames.length - 1}.png\n`;
      writeFileSync(join(folder, "frames.txt"), list.join("") + last);
      const palette =
        "split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
      const input = `-v error -y -reinit_filter 0 -f concat -i ${join(folder, "frames.txt")}`.split(
        " ",
      );
      execFileSync("ffmpeg", input.concat("-vf", palette, "-fps_mode", "vfr", path));
      return statSync(path).size;
    } finally {
      rmSync(folder, { recursive: true });
    }
  }
}

type Play = (recorder: Recorder) => Promise<void>;

/** Plays a scene in a browser and writes it as a GIF. Returns its size in bytes. */
export async function record(
  browser: Browser,
  path: string,
  scene: Scene,
  play: Play,
): Promise<number> {
  return recordPage(browser, path, { html: scenePage(scene), height: scene.height }, play);
}

/** The same for a page that is finished. */
export async function recordPage(
  browser: Browser,
  path: string,
  { html, height }: { html: string; height: number },
  play: Play,
): Promise<number> {
  const page = await browser.newPage({ viewport: { width: WIDTH, height } });
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(html);
  await page.evaluate(ARROW);
  const recorder = new Recorder(page);
  await recorder.hold(1000);
  await play(recorder);
  await recorder.hold(1200);
  await page.close();
  if (errors.length > 0) throw new Error(`${path}: ${errors.join("\n")}`);
  return recorder.save(path);
}
