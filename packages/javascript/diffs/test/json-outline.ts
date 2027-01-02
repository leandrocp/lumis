import { outline } from "@lumis-sh/lumis";
import type { Language } from "@lumis-sh/lumis";
import { json } from "@lumis-sh/wasm-json";

/** Gives each key of an object a name. The installed queries have no outline query for JSON. */
export const JSON_OUTLINE = "(pair key: (string (string_content) @name)) @definition.variable";

/**
 * Loads JSON with {@link JSON_OUTLINE}, as a later release could have it. The rest
 * of the process keeps it, so nothing may have loaded JSON before.
 */
export async function loadJsonOutline(): Promise<void> {
  const { languages }: { languages: { json: object } } = JSON.parse(
    JSON.stringify(json.languagePackage),
  );
  // Under the name of the installed package, Lumis reads the installed queries.
  const packageName = "json-with-outline";
  const languagePackage = {
    ...json.languagePackage,
    packageName,
    languages: { json: { ...languages.json, outline: JSON_OUTLINE } },
  };
  const { id, aliases, wasm } = json;
  const language: Language = { id, aliases, packageName, wasm, languagePackage };
  await outline("{}", language);
}
