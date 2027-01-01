import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { Browser, BrowserContextOptions } from "@playwright/test";
import { escape } from "@lumis-sh/lumis/formatters/html";
import { pre, proofPage } from "./page.js";

const EXAMPLES = join(import.meta.dirname, "../examples");
const PORT = "4130";
const TOP = { viewport: { width: 1000, height: 200 } };
// The examples import this package by its name, which its tsconfig.json points at `src/`.
const NODE_ARGS = ["--import", import.meta.resolve("tsx")];
const ENV = { ...process.env, TSX_TSCONFIG_PATH: join(EXAMPLES, "../tsconfig.json") };

interface Shown {
  title: string;
  note: string;
  picture: string;
}

/** Opens a page of an example. Fails when the browser reports an error, such as a blocked style. */
async function photograph(
  browser: Browser,
  url: string,
  options: BrowserContextOptions,
): Promise<{ picture: string; policy: string }> {
  const page = await browser.newPage(options);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const response = await page.goto(url);
  if (errors.length > 0) throw new Error(`${url}: ${errors.join("\n")}`);
  const picture = (await page.screenshot()).toString("base64");
  const headers = await response?.allHeaders();
  await page.close();
  return { picture, policy: headers?.["content-security-policy"] ?? "none" };
}

async function nodeServer(browser: Browser): Promise<Shown> {
  const server = spawn(process.execPath, [...NODE_ARGS, join(EXAMPLES, "node-server.ts")], {
    env: { ...ENV, PORT },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await once(server.stdout, "data");
    const { picture, policy } = await photograph(browser, `http://127.0.0.1:${PORT}/`, TOP);
    // Each response has another nonce, and the picture stays the same without it.
    const note = `Content-Security-Policy: ${policy.replace(/'nonce-[^']+'/u, "'nonce-…'")}`;
    return { title: "node-server.ts", note, picture };
  } finally {
    server.kill();
  }
}

async function staticPage(browser: Browser): Promise<Shown> {
  const folder = mkdtempSync(join(tmpdir(), "lumis-diffs-"));
  try {
    const program = join(EXAMPLES, "static-page.ts");
    const args = [...NODE_ARGS, program, ".", "605f3b65d^", "605f3b65d", folder];
    const note = execFileSync(process.execPath, args, { encoding: "utf8", env: ENV });
    const { picture } = await photograph(browser, `file://${join(folder, "diff.html")}`, TOP);
    return { title: "static-page.ts . 605f3b65d^ 605f3b65d out", note, picture };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

export async function examples(): Promise<string> {
  const browser = await chromium.launch();
  try {
    const shown = [await nodeServer(browser), await staticPage(browser)];
    return proofPage(
      "The examples, started and opened in Chromium",
      "The first 200 pixels of each page. A style that the policy blocks would fail this command.",
      shown
        .map(
          ({ title, note, picture }) =>
            `<h2>${escape(title)}</h2><p>${escape(note)}</p><img width="1000" alt="" src="data:image/png;base64,${picture}">`,
        )
        .join(""),
    );
  } finally {
    await browser.close();
  }
}

/** What the example of a review agent prints, and the page that it writes. */
export async function reviewAgent(): Promise<string> {
  const browser = await chromium.launch();
  const folder = mkdtempSync(join(tmpdir(), "lumis-diffs-"));
  try {
    const args = [...NODE_ARGS, join(EXAMPLES, "review-agent.ts"), folder];
    const output = execFileSync(process.execPath, args, { encoding: "utf8", env: ENV });
    const { picture } = await photograph(browser, `file://${join(folder, "review.html")}`, {
      viewport: { width: 700, height: 570 },
      deviceScaleFactor: 2,
    });
    return proofPage(
      "Notes of a review agent on a diff",
      "examples/review-agent.ts has four notes. The one on the deleted function is on its removed lines, and the one that fits two definitions is reported.",
      `<h2>What it prints</h2>${pre(output)}<h2>review.html</h2><img width="700" alt="" src="data:image/png;base64,${picture}">`,
    );
  } finally {
    await browser.close();
    rmSync(folder, { recursive: true });
  }
}
