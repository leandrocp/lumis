import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { marked } from "marked";
import { home } from "./home.mjs";

const template = await readFile("template.html", "utf8");
await mkdir("site", { recursive: true });

for (const file of await readdir("docs")) {
  const markdown = await readFile(join("docs", file), "utf8");
  const page = template
    .replace("{{title}}", basename(file, ".md"))
    .replace("{{content}}", () => marked.parse(markdown));
  await writeFile(join("site", file.replace(/\.md$/u, ".html")), page);
}

const content = await home();
const index = template.replace("{{title}}", "Handbook").replace("{{content}}", () => content);
await writeFile("site/index.html", index);
