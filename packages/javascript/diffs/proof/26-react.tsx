import { join } from "node:path";
import type { Browser } from "@playwright/test";
import { build } from "esbuild";
import { renderToString } from "react-dom/server";
import { renderDiff } from "../src/index.js";
import { retryDiff } from "./20-comments.js";
import { table } from "./page.js";
import { App } from "./react-app.js";
import { record } from "./recording.js";

const CSS = `
  .comment { display: flex; gap: 12px; align-items: center; margin: 6px 12px; padding: 8px 12px; border: 1px solid #d0d7de; border-radius: 6px; background: #fff; font: 13px/1.5 system-ui, sans-serif; color: #1f2328; }
  textarea { flex: 1; height: 40px; font: inherit; }
  button { padding: 2px 10px; border: 1px solid #d0d7de; border-radius: 6px; background: #f6f8fa; font: 12px/20px system-ui, sans-serif; }
  button:hover { background: #ddf4ff; }
`;

interface ClientBundle {
  code: string;
  /** Bytes of each package in the code. */
  packages: readonly (readonly [name: string, bytes: number])[];
}

/** Builds the client script of the example, as an app would for production. */
async function clientBundle(): Promise<ClientBundle> {
  const { outputFiles, metafile } = await build({
    entryPoints: [join(import.meta.dirname, "react-app.tsx")],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    metafile: true,
    write: false,
  });
  const packages = new Map<string, number>();
  for (const output of Object.values(metafile.outputs)) {
    for (const [path, { bytesInOutput }] of Object.entries(output.inputs)) {
      const name = packageOf(path);
      packages.set(name, (packages.get(name) ?? 0) + bytesInOutput);
    }
  }
  return {
    code: outputFiles.map(({ text }) => text).join(""),
    packages: [...packages].toSorted(([, a], [, b]) => b - a),
  };
}

function packageOf(path: string): string {
  const inside = path.split("node_modules/").at(-1);
  if (inside == null || inside === path) {
    return path.startsWith("src/") ? "@lumis-sh/diffs" : "the example";
  }
  const [scope = "", name = ""] = inside.split("/");
  return scope.startsWith("@") ? `${scope}/${name}` : scope;
}

function count(bytes: number): string {
  return `${bytes.toLocaleString("en")} bytes`;
}

export async function reactComments(browser: Browser, path: string): Promise<number> {
  const html = await renderDiff(retryDiff(), { disableFileHeader: true });
  const { code, packages } = await clientBundle();
  const scene = {
    title: "A comment form in React",
    note: "FileDiff shows HTML from the server. A click on a line opens a form, whose text is its own state.",
    body: `<div id="app">${renderToString(<App html={html} />)}</div><br>
      ${table(
        ["Package in the client bundle", `${count(code.length)} minified`],
        packages.map(([name, bytes]) => [name, count(bytes)]),
      )}`,
    css: CSS,
    script: code,
    hasOwnBundle: true,
    height: 760,
  };
  return record(browser, path, scene, async (recorder) => {
    const { page } = recorder;
    await recorder.moveTo(page.locator(".ldf-added .ldf-code").nth(1), { x: 90 });
    await recorder.click();
    await recorder.moveTo(page.locator("textarea"));
    await recorder.click();
    for (const word of ["100 ms ", "is short ", "for a network call."]) {
      await page.keyboard.type(word);
      await recorder.hold(350);
    }
    for (let load = 0; load < 2; load++) {
      await recorder.moveTo(page.getByRole("button", { name: "Load comments" }));
      await recorder.click();
    }
    await recorder.moveTo(page.getByRole("button", { name: "Save" }));
    await recorder.click();
  });
}
