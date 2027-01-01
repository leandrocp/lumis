/**
 * Serves one page with a diff. The policy of the page allows only the `<style>`
 * with this response's nonce, and no script.
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { buildDiffCss, diffFiles, renderDiff } from "@lumis-sh/diffs";
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";

const before = `export function total(prices: number[]): number {
  let sum = 0;
  for (const price of prices) sum += price;
  return sum;
}
`;
const after = `export function total(prices: readonly number[]): number {
  return prices.reduce((sum, price) => sum + price, 0);
}
`;

const css = buildDiffCss({ light: githubLight, dark: githubDark });

async function sendDiff(response: ServerResponse): Promise<void> {
  const file = diffFiles(
    { name: "total.ts", contents: before },
    { name: "total.ts", contents: after },
  );
  const html = await renderDiff(file);
  const nonce = randomBytes(16).toString("base64");
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'`,
  });
  response.end(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>total.ts</title>
    <style nonce="${nonce}">
      :root { color-scheme: light dark; }
      ${css}
    </style>
  </head>
  <body>${html}</body>
</html>
`);
}

const server = createServer((_request, response) => {
  sendDiff(response).catch((error: unknown) => {
    console.error(error);
    response.writeHead(500).end("Could not render the diff");
  });
});

server.listen(Number(process.env["PORT"] ?? 3000), () => {
  console.log("Listening on", server.address());
});
