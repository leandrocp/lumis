/** `outline` in a browser, over every case in `fixtures/outline.json`. */
import fixtureJson from "../../../../../fixtures/outline.json?raw";
import {
  createHighlighter,
  hasOutline,
  OutlineError,
  type Definition,
} from "../../src/index.browser.ts";
import { parsersFor, type OutlineFixture } from "../outline-fixture.ts";
import { importedLanguage } from "./imported-language.ts";

export interface OutlineOutcome {
  /** One per fixture case, in order, then the one for `unknown_kind`. */
  cases?: Definition[][];
  /** The error code for each language in the fixture's `no_query`. */
  noQuery?: string[];
  /** Every language `hasOutline` is true for, of the parsers and `no_query`. */
  outlined?: string[];
  error?: string;
}

declare global {
  interface Window {
    lumisOutline?: OutlineOutcome;
  }
}

try {
  const fixture = JSON.parse(fixtureJson) as OutlineFixture;
  const languages = await Promise.all(parsersFor(fixture).map((id) => importedLanguage(id)));
  const outlined: string[] = [];
  for (const language of [...languages, "plaintext", "not-a-language"]) {
    if (await hasOutline(language)) {
      outlined.push(typeof language === "string" ? language : language.id);
    }
  }
  const hl = await createHighlighter({ languages });
  const unknown = fixture.unknown_kind;
  const newer = await createHighlighter({
    languages: [await importedLanguage(unknown.language, undefined, [], unknown.query)],
  });
  window.lumisOutline = {
    outlined,
    cases: [
      ...fixture.cases.map(({ source, language }) => hl.outline(source, language)),
      newer.outline(unknown.source, unknown.language),
    ],
    noQuery: fixture.no_query.map((id) => {
      try {
        return `${hl.outline("{}", id).length} definitions`;
      } catch (error) {
        return error instanceof OutlineError ? error.code : String(error);
      }
    }),
  };
} catch (error) {
  window.lumisOutline = { error: String(error) };
}
