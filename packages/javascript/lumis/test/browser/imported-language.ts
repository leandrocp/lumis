import { lowestCompatibleLanguagePackageVersion } from "../../src/core/languages.ts";
import type { Language } from "../../src/types.ts";

const parsers = import.meta.glob<string>("../../../../../fixtures/test-parsers/*.wasm", {
  eager: true,
  query: "?url",
  import: "default",
});
const queries = import.meta.glob<string>("../../../../../queries/processed/*/*.scm", {
  eager: true,
  query: "?raw",
  import: "default",
});

function query(language: string, kind: string): string | undefined {
  return Object.entries(queries).find(([path]) =>
    path.endsWith(`/processed/${language}/${kind}.scm`),
  )?.[1];
}

/** What an imported `@lumis-sh/wasm-*` package exports, built from the committed fixtures. */
export async function importedLanguage(
  id: string,
  requires?: Language[],
  aliases: string[] = [],
  outline = query(id, "outline"),
): Promise<Language> {
  const entry = Object.entries(parsers).find(([path]) => path.endsWith(`/tree-sitter-${id}.wasm`));
  if (!entry) throw new Error(`no committed parser fixture for ${id}`);
  const wasm = new URL(entry[1], location.href);
  const bytes = await (await fetch(wasm)).arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const packageName = `@lumis-sh/wasm-${id}`;
  return {
    id,
    aliases: [],
    packageName,
    wasm,
    ...(requires ? { requires } : {}),
    languagePackage: {
      packageName,
      version: lowestCompatibleLanguagePackageVersion(),
      parser: { name: `tree-sitter-${id}`, grammarName: id, sha256 },
      languages: {
        [id]: {
          aliases,
          highlights: query(id, "highlights") ?? "",
          injections: query(id, "injections"),
          locals: query(id, "locals"),
          outline,
        },
      },
    },
  };
}
