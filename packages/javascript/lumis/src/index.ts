/** Syntax highlighting with Tree-sitter and Neovim themes. */

import { createHighlighterModule } from "./core/highlighter.js";
import { createRuntime, getDefaultRuntime } from "./runtime/node.js";
import * as languages from "./languages.js";
import { availableThemes as listThemes, sanitizeThemeName as sanitizeName } from "./themes.js";

export { runtimeKind } from "./runtime/node.js";
export { highlightIter, highlightEvents } from "./core/highlighter.js";
export { parseCodeFenceMeta } from "./code-fence.js";
export { OutlineError } from "./outline.js";
export type { OutlineErrorCode } from "./outline.js";
export type { CodeFenceMeta, MetaAttribute } from "./code-fence.js";

const highlighter = createHighlighterModule({
  createRuntime,
  getDefaultRuntime,
});

/**
 * Create a reusable highlighter with languages loaded during setup.
 *
 * `createHighlighter` is async; the returned `hl.highlight()` is synchronous.
 *
 * The `languages` array accepts `Language` objects, `LanguageBundle` collections, and dynamic imports.
 *
 * @example Cherry-pick languages
 * ```ts
 * import { createHighlighter } from '@lumis-sh/lumis'
 * import { htmlInline } from '@lumis-sh/lumis/formatters'
 * import dracula from '@lumis-sh/themes/dracula'
 * import javascript from '@lumis-sh/wasm-javascript'
 *
 * const hl = await createHighlighter({ languages: [javascript] })
 * const html = hl.highlight('const x = 1', htmlInline({ language: javascript, theme: dracula }))
 * ```
 *
 * @example With a bundle
 * ```ts
 * import { createHighlighter } from '@lumis-sh/lumis'
 * import { htmlInline } from '@lumis-sh/lumis/formatters'
 * import dracula from '@lumis-sh/themes/dracula'
 * import web from '@lumis-sh/wasm-bundle-web'
 *
 * // Register all web languages. None are loaded yet.
 * const hl = await createHighlighter({ languages: [web] })
 *
 * // Load a language, then highlight synchronously.
 * await hl.loadLanguage(web.javascript)
 * const html = hl.highlight('const x = 1', htmlInline({ language: web.javascript, theme: dracula }))
 * ```
 */
export function createHighlighter(...args: Parameters<typeof highlighter.createHighlighter>) {
  return highlighter.createHighlighter(...args);
}

/**
 * Highlight code in a single async call.
 *
 * Initializes the parser, loads the language, and returns formatted output.
 * Uses a shared runtime so loaded languages persist across calls.
 *
 * For repeated highlighting, prefer {@link createHighlighter} which separates
 * async setup from synchronous rendering.
 *
 * @example
 * ```ts
 * import { highlight } from '@lumis-sh/lumis'
 * import { htmlInline } from '@lumis-sh/lumis/formatters'
 * import dracula from '@lumis-sh/themes/dracula'
 * import javascript from '@lumis-sh/wasm-javascript'
 *
 * const html = await highlight('const x = 1', htmlInline({ language: javascript, theme: dracula }))
 * ```
 */
export function highlight(...args: Parameters<typeof highlighter.highlight>) {
  return highlighter.highlight(...args);
}

/**
 * List the named functions, methods, classes, types and top-level variables
 * `source` defines.
 *
 * Definitions come in source order, each after the one around it, and `parent`
 * links the two. So the last definition whose `lines` contain a line is the
 * innermost one there, and its parents complete the path. An empty list means
 * the source has no named definitions.
 *
 * Elixir, Go, Java, JavaScript, Python, Rust, TSX and TypeScript have an
 * outline query. The query comes with `@lumis-sh/queries`.
 *
 * @throws {OutlineError} with `code` `"no-query"` for any other language, and
 * with another code instead of an outline with definitions missing.
 *
 * @example
 * ```ts
 * import { outline } from '@lumis-sh/lumis'
 * import typescript from '@lumis-sh/wasm-typescript'
 *
 * const definitions = await outline(source, typescript)
 *
 * const path: string[] = []
 * let found = definitions.findLast(({ lines: [first, last] }) => first <= 3 && 3 <= last)
 * while (found) {
 *   path.unshift(found.name)
 *   found = found.parent === undefined ? undefined : definitions[found.parent]
 * }
 * ```
 */
export function outline(...args: Parameters<typeof highlighter.outline>) {
  return highlighter.outline(...args);
}

/**
 * Whether {@link outline} has a query for `language`.
 *
 * The parser is not read or loaded, so this is cheap to ask before outlining
 * any file. The answer comes from the same packages `outline` uses: a
 * `@lumis-sh/queries` older than the language's query makes it `false`, and a
 * language whose package is missing rejects as `outline` does. Plain text and a
 * name no language has are `false`.
 *
 * @example
 * ```ts
 * import { hasOutline } from '@lumis-sh/lumis'
 * import typescript from '@lumis-sh/wasm-typescript'
 *
 * await hasOutline(typescript) // true
 * ```
 */
export function hasOutline(...args: Parameters<typeof highlighter.hasOutline>) {
  return highlighter.hasOutline(...args);
}

export type { CreateHighlighterOptions, Highlighter } from "./core/highlighter.js";
export type { LoadLanguages } from "./core/load-languages.js";
export type {
  Annotation,
  AnnotationRange,
  Budget,
  Decoration,
  Definition,
  DefinitionKind,
  Formatter,
  HighlightEvent,
  HighlightIterFn,
  HighlightOptions,
  HtmlElement,
  HighlightLinesInline,
  HighlightLinesLinked,
  HighlightLinesTerminal,
  HighlightLinesBBCode,
  LineSpec,
  HighlightRange,
  OffsetAnnotationRange,
  Position,
  PositionAnnotationRange,
  HighlightStyle,
  HtmlAttrs,
  HtmlStructure,
  Language,
  LanguageDefinition,
  LanguagePackageHandle,
  PlaintextLanguage,
  LoadableLanguage,
  LanguageBundle,
  LanguageInput,
  LanguageRef,
  LumisHighlightEvent,
  LazyLanguage,
  Theme,
  WasmRef,
  RuntimeWasmInput,
  RuntimeWasmBundle,
  LanguagePackageExports,
  RuntimeLanguagePackageBundle,
  SyntaxHighlightEvent,
  LanguageInfo,
  ThemeInfo,
} from "./types.js";
export type { LanguagePackageResolver, WasmResolver } from "./core/languages.js";

/** @deprecated Import { guess } from "@lumis-sh/lumis/languages" instead. */
export const guessLanguage = languages.guess;

/** @deprecated Import { get } from "@lumis-sh/lumis/languages" instead. */
export const getLanguage = languages.get;

/** @deprecated Import { available } from "@lumis-sh/lumis/languages" instead. */
export const availableLanguages = languages.available;

/** @deprecated Import { load } from "@lumis-sh/lumis/languages" instead. */
export const loadLanguages = languages.load;

/** @deprecated Import { loaded } from "@lumis-sh/lumis/languages" instead. */
export const loadedLanguages = languages.loaded;

/** @deprecated Import { configureWasmResolver } from "@lumis-sh/lumis/languages" instead. */
export const configureWasmResolver = languages.configureWasmResolver;

/** @deprecated Import { configurePackageResolver } from "@lumis-sh/lumis/languages" instead. */
export const configureLanguagePackageResolver = languages.configurePackageResolver;

/** @deprecated Import { withWasm } from "@lumis-sh/lumis/languages" instead. */
export const withWasm = languages.withWasm;

/** @deprecated Import { withWasmBundle } from "@lumis-sh/lumis/languages" instead. */
export const withWasmBundle = languages.withWasmBundle;

/** @deprecated Import { available } from "@lumis-sh/lumis/themes" instead. */
export const availableThemes = listThemes;

/** @deprecated Import { sanitizeThemeName } from "@lumis-sh/lumis/formatters/html" instead. */
export const sanitizeThemeName = sanitizeName;
