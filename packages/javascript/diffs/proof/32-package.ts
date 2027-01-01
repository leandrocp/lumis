import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lexer, walkTokens } from "marked";
import { diffFiles, renderDiff } from "../src/index.js";
import { pre, proofPage } from "./page.js";

const LUMIS = ["@lumis-sh/lumis", "@lumis-sh/themes", "@lumis-sh/wasm-typescript"];
const INSTALLED = "node_modules/@lumis-sh/diffs";
const EXAMPLES = [
  "node-server.ts",
  "static-page.ts",
  "review-agent.ts",
  "next-app-router/app/page.tsx",
];

/** The environment without what pnpm sets for this script, which npm would read. */
const ENV = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^p?npm_/iu.test(name)),
);

/** A terminal in one folder. It keeps what it shows, and throws when a command fails. */
class Terminal {
  readonly lines: string[] = [];

  constructor(readonly folder: string) {}

  /** Runs a command and returns what it printed. */
  read(command: string, ...args: readonly string[]): string {
    const { status, stdout, stderr } = spawnSync(command, args, {
      cwd: this.folder,
      encoding: "utf8",
      env: ENV,
    });
    if (status !== 0) throw new Error(`${command} ${args.join(" ")}\n${stdout}${stderr}`);
    return `${stderr}${stdout}`.trim();
  }

  show(command: string, output: string): void {
    this.lines.push(`$ ${command}`, output, "");
  }

  /** Installs packages, and throws for a warning, such as one about a missing peer. */
  install(...packages: readonly string[]): void {
    const output = this.read("npm", "install", "--no-audit", "--no-fund", ...packages);
    if (/\bwarn\b/iu.test(output)) throw new Error(output);
    // The time is another one each run.
    this.show(`npm install ${packages.join(" ")}`, output.replace(/ in \S+$/u, ""));
  }

  /** Checks files without `skipLibCheck`, so the declarations of the package count too. */
  check(moduleResolution: "bundler" | "node16", files: readonly string[]): void {
    const config = {
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: "esnext",
        lib: ["esnext", "dom"],
        jsx: "react-jsx",
        types: ["node"],
        module: moduleResolution === "node16" ? "node16" : "esnext",
        moduleResolution,
      },
      files,
    };
    const name = `tsconfig.${moduleResolution}.json`;
    writeFileSync(join(this.folder, name), JSON.stringify(config));
    const output = this.read("npx", "tsc", "--project", name);
    const names = files.map((file) => file.replace(`${INSTALLED}/`, "")).join(" ");
    this.show(`npx tsc --project ${name}`, output || `no errors in ${names}`);
  }
}

/** Packs this package as a publish would, and returns the path of the tarball. */
function pack(terminal: Terminal): string {
  const output = spawnSync("pnpm", ["pack", "--json", "--pack-destination", terminal.folder], {
    encoding: "utf8",
  });
  if (output.status !== 0) throw new Error(output.stderr);
  const { filename, files }: { filename: string; files: readonly { path: string }[] } = JSON.parse(
    output.stdout.slice(output.stdout.indexOf("{")),
  );
  const paths = files.map(({ path }) => path);
  const own = paths.filter((path) => !path.startsWith("dist/"));
  terminal.show(
    "pnpm pack",
    [`dist/ with ${paths.length - own.length} files`, ...own.toSorted()].join("  "),
  );
  return filename;
}

/** Relative links of the README, each of which has to be a file of the package. */
function checkLinks(terminal: Terminal): void {
  const root = join(terminal.folder, INSTALLED);
  const links = new Set<string>();
  void walkTokens(lexer(readFileSync(join(root, "README.md"), "utf8")), (token) => {
    if (token.type !== "link" && token.type !== "image") return;
    const href = String(token["href"]);
    if (!URL.canParse(href) && !href.startsWith("#")) links.add(href.replace(/#.*$/u, ""));
  });
  const missing = [...links].filter((link) => !existsSync(join(root, link)));
  if (links.size === 0 || missing.length > 0) {
    throw new Error(`Links of the README without a file: ${missing.join(", ")}`);
  }
  terminal.lines.push(
    `# ${links.size} relative links in the README, each with a file in the tarball`,
  );
}

/** Renders a diff with the installed package, and compares it with the one of this repository. */
async function render(terminal: Terminal): Promise<{ html: string; css: string }> {
  const name = "limits.ts";
  const file = diffFiles(
    { name, contents: "export const retries = 3;\nexport const wait = (ms: number) => ms;\n" },
    { name, contents: "export const retries = 5;\nexport const wait = (ms: number) => ms;\n" },
  );
  writeFileSync(join(terminal.folder, "file.json"), JSON.stringify(file));
  const output: { html: string; css: string } = JSON.parse(terminal.read("node", "render.ts"));
  if (output.html !== (await renderDiff(file))) {
    throw new Error("Published Lumis gives other HTML than the Lumis of this repository");
  }
  const tokens = output.html.split('class="ldf-t-').length - 1;
  terminal.show(
    "node render.ts",
    `${output.html.length.toLocaleString("en")} characters of HTML with ${tokens} colored tokens, the same as in the repository`,
  );
  return output;
}

/** Installs the package as a project outside this repository does. Needs the npm registry. */
export async function installedPackage(): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "lumis-diffs-package-"));
  try {
    const terminal = new Terminal(folder);
    const tarball = pack(terminal);
    cpSync(join(import.meta.dirname, "consumer"), folder, { recursive: true });
    writeFileSync(join(folder, "package.json"), '{ "private": true, "type": "module" }');
    terminal.install(tarball.replace(folder, "."), ...LUMIS.map((name) => `${name}@latest`));
    if (existsSync(join(folder, "node_modules/react"))) throw new Error("npm installed React");
    terminal.show("npm ls", terminal.read("npm", "ls").split("\n").slice(1).join("\n"));
    const { html, css } = await render(terminal);
    terminal.install("-D", "typescript", "@types/node");
    terminal.check("bundler", ["render.ts", "attach.ts"]);
    terminal.check("node16", ["render.ts", "attach.ts"]);
    terminal.install("react", "react-dom", "@types/react");
    const examples = EXAMPLES.map((name) => `${INSTALLED}/examples/${name}`);
    terminal.check("bundler", ["react.tsx", ...examples]);
    terminal.check("node16", ["react.tsx"]);
    checkLinks(terminal);
    return proofPage(
      "The package in a project outside the repository",
      "pnpm pack, then npm in a new folder with the newest published Lumis. React comes only after the first checks.",
      `${pre(terminal.lines.join("\n"))}<h2>What node render.ts returned</h2><style>${css}</style>${html}`,
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
}
