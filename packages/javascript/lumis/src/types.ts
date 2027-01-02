import type { Parser, Language as TSLanguage, Query } from "web-tree-sitter";

/**
 * A highlighted token's byte range and scope.
 *
 * ```ts
 * // { startByte: 0, endByte: 5, scope: "keyword", language: "javascript" }
 * ```
 */
export interface HighlightSpan {
  startByte: number;
  endByte: number;
  scope: string;
  language: string;
}

/**
 * Visual style for a scope from a theme.
 *
 * ```ts
 * const style: HighlightStyle = { fg: '#ff79c6', italic: true }
 * ```
 */
export interface HighlightStyle {
  fg?: string;
  bg?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean | "none" | "solid" | "wavy" | "double" | "dotted" | "dashed" | "undercurl";
  strikethrough?: boolean;
}

/**
 * Byte offset range of a highlighted token.
 *
 * ```ts
 * const range: HighlightRange = { start: 0, end: 5 }
 * ```
 */
export interface HighlightRange {
  start: number;
  end: number;
}

/** What a {@link Definition} defines. */
export type DefinitionKind =
  | "class"
  /**
   * A value the language itself calls a constant, such as a Rust or Go `const`,
   * or a Java enum constant with a body. A JavaScript `const` is a
   * `"variable"`.
   */
  | "constant"
  | "enum"
  /** A function, or a macro that is called like one. */
  | "function"
  /**
   * An implementation of a type or an interface, such as a Rust `impl` or an
   * Elixir `defimpl`. Its name can repeat the name of what it implements.
   */
  | "impl"
  /** An interface, a trait or a protocol. */
  | "interface"
  /** A function that belongs to a type, an implementation or an object. */
  | "method"
  /** A namespace or a module. */
  | "module"
  /** A struct or a union. */
  | "struct"
  /** A type alias, or a named type that no other kind describes. */
  | "type"
  /** A variable declared outside every function, whose value is not a function or a class. */
  | "variable"
  /**
   * A kind this version of Lumis has no name for, from a newer
   * `@lumis-sh/queries`. The definition's other fields are right.
   */
  | "unknown";

/**
 * One named definition. Returned by `outline`.
 *
 * ```ts
 * // { name: "load", nameRange: { start: 16, end: 20 }, kind: "method",
 * //   range: { start: 16, end: 42 }, lines: [2, 4], parent: 0, hasError: false }
 * ```
 */
export interface Definition {
  /** The name as the source spells it, such as `load`, `#secret` or `[Symbol.iterator]`. */
  name: string;
  /** The UTF-8 bytes the name covers, inside `range`. */
  nameRange: HighlightRange;
  kind: DefinitionKind;
  /**
   * The UTF-8 bytes the definition covers, from its first decorator or its own
   * first word. An `export` before it is not part of it, except for a default
   * export without a name, which is named `default`.
   */
  range: HighlightRange;
  /** The first and last line the whole definition covers, one-based and inclusive. */
  lines: [number, number];
  /**
   * The first and last of the lines directly above `lines` that hold only the
   * definition's comments, or the attributes an Elixir definition has. Neither
   * `lines` nor `range` contains them. Absent when there are none.
   */
  docLines?: [number, number];
  /** The index of the innermost definition around this one. Absent at the top level. */
  parent?: number;
  /**
   * The name of the type this definition belongs to, when the source declares
   * it outside that type: `ByAge` for the Go method `func (a *ByAge) Len()`.
   * The type can be in another file.
   */
  container?: string;
  /**
   * Whether the definition contains a syntax error. Its range is then a guess,
   * and so is what it appears to enclose.
   */
  hasError: boolean;
}

/** A zero-based source position with a UTF-8 byte column. */
export interface Position {
  line: number;
  column: number;
}

/** A half-open range expressed as absolute offsets measured in UTF-8 bytes. */
export interface OffsetAnnotationRange extends HighlightRange {
  type: "offset";
}

/** A half-open range expressed as zero-based lines and UTF-8 byte columns. */
export interface PositionAnnotationRange {
  type: "position";
  start: Position;
  end: Position;
}

/** A half-open annotation range expressed as offsets or source positions. */
export type AnnotationRange = OffsetAnnotationRange | PositionAnnotationRange;

/**
 * Metadata about a supported language. Returned by `languages.available()`.
 *
 * ```ts
 * import { available } from '@lumis-sh/lumis/languages'
 * const languages = available()
 * // [{ id: 'javascript', name: 'JavaScript', aliases: ['js', 'jsx'], extensions: ['*.js', ...] }, ...]
 * ```
 */
export interface LanguageInfo {
  id: string;
  name: string;
  /** Parser name, e.g. `embedded-template` for EJS and ERB. Absent for plaintext. */
  parser?: string;
  /** npm parser package, e.g. `@lumis-sh/wasm-embedded-template`. Absent for plaintext. */
  packageName?: string;
  aliases: string[];
  extensions: string[];
  globs: string[];
  emacsModes: string[];
  shebangs: string[];
}

/**
 * Metadata about a built-in theme. Returned by `themes.available()`.
 *
 * ```ts
 * import { available } from '@lumis-sh/lumis/themes'
 * const themes = available()
 * // [{ name: 'dracula', appearance: 'dark' }, { name: 'github_light', appearance: 'light' }, ...]
 * ```
 */
export interface ThemeInfo {
  name: string;
  appearance: "light" | "dark";
}

/**
 * Theme with color and style mappings for syntax scopes.
 *
 * ```ts
 * import dracula from '@lumis-sh/themes/dracula'
 * // dracula.name        → "dracula"
 * // dracula.appearance  → "dark"
 * // dracula.highlights  → { "keyword": { fg: "#ff79c6" }, ... }
 * ```
 */
export interface Theme {
  /** URL of the JSON Schema the theme file follows. */
  $schema?: string;
  name: string;
  appearance: "light" | "dark";
  revision?: string;
  /** SPDX license expression of the plugin the theme was extracted from. */
  license?: string;
  highlights: Record<string, HighlightStyle>;
}

export interface LanguageDefinition {
  id: string;
  aliases: string[];
}

/**
 * Pointer to a WASM parser binary on a CDN.
 *
 * ```ts
 * const ref: WasmRef = {
 *   packageName: '@lumis-sh/wasm-javascript',
 *   name: 'tree-sitter-javascript',
 *   version: '0.26.2',
 *   sha256: '...',
 * }
 * ```
 */
export interface WasmRef {
  packageName: string;
  name: string;
  version: string;
  /** Lowercase SHA-256 of the exact parser bytes. */
  sha256: string;
}

export type RuntimeWasmInput =
  | Uint8Array
  | ArrayBuffer
  | WebAssembly.Module
  | string
  | URL
  | Response;

export type RuntimeWasmBundle = Partial<Record<string, RuntimeWasmInput>>;

/**
 * A `@lumis-sh/wasm-*` package imported as a namespace. Its default export is
 * the language; before `@lumis-sh/lumis` 0.9 it was the parser alone, with the
 * language package beside it.
 *
 * ```ts
 * import * as elixirPackage from '@lumis-sh/wasm-elixir'
 * ```
 */
export interface LanguagePackageExports {
  readonly default: RuntimeWasmInput | Language;
  readonly languagePackage?: object;
}

/**
 * Imported packages by language id, for `withWasmBundle()`.
 */
export type RuntimeLanguagePackageBundle = Partial<Record<string, LanguagePackageExports>>;

/**
 * A language accepted by Lumis.
 *
 * A parser package exports its language, parser and queries included, and that
 * works the same in Node and in a browser:
 *
 * ```ts
 * import javascript from '@lumis-sh/wasm-javascript'
 * // javascript.id          → "javascript"
 * // javascript.aliases     → ["js", "jsx"]
 * // javascript.packageName → "@lumis-sh/wasm-javascript"
 * ```
 *
 * `@lumis-sh/lumis/langs/javascript` is the same language without the parser,
 * which Node reads from the installed package.
 */
export interface Language extends LanguageDefinition {
  /** Independently released package containing the parser and matching queries. */
  packageName?: string;
  /**
   * WASM parser source:
   * - `WasmRef` resolved from the installed package, or a configured resolver
   * - `Uint8Array` or `ArrayBuffer` passed directly (useful with browser bundlers)
   * - `WebAssembly.Module` compiled ahead of time, as a `.wasm` import is on
   *   Cloudflare Workers
   * - `URL` fetched directly (`file://` works in Node.js)
   * - `string` treated as file path (Node.js) or URL (browser)
   */
  wasm?: WasmRef | RuntimeWasmInput;
  /**
   * The package's `lumis.json`, carried by a language a parser package
   * exports. A browser needs it; Node can read the installed one.
   */
  languagePackage?: object;
  /**
   * This language's queries in `@lumis-sh/queries`, carried by a language a
   * parser package exports. Lumis highlights with the ones written for the
   * grammar revision of this parser, and with the language package's queries
   * when there are none.
   */
  queries?: object;
  /**
   * Grammars this language cannot highlight without, loaded along with it,
   * such as `markdown_inline` for `markdown`.
   */
  requires?: Language[];
}

/**
 * A handle to a published language package.
 *
 * Use `wasm` to override where the package's parser bytes come from. Bytes
 * downloaded from a URL are checked against the package's SHA-256 before
 * loading; bytes handed over directly are used as they are.
 */
export interface LanguagePackageHandle extends LanguageDefinition {
  packageName: string;
  /** Optional caller-selected source for the package's parser bytes. */
  wasm?: WasmRef | RuntimeWasmInput;
  /** The package's `lumis.json`, when the package was imported. */
  languagePackage?: object;
  /** The language's queries in `@lumis-sh/queries`, when the package was imported. */
  queries?: object;
}

export interface PlaintextLanguage extends LanguageDefinition {
  id: "plaintext";
}

/**
 * A language definition that contains everything the runtime needs to load it.
 *
 * Each variant declares only the fields it owns, so an object literal cannot
 * pass a forbidden discriminator or load field as explicit `undefined`.
 *
 * Queries are not a variant. A parser and the queries written against it are
 * released together inside a package, so a caller names the package and, at
 * most, where its parser bytes come from. Supplying queries directly is a
 * planned feature rather than a supported one; see `ARCHITECTURE.md`.
 */
export type LoadableLanguage = LanguagePackageHandle | PlaintextLanguage;

/**
 * A lazy language handle from a bundle. Callable to load the full {@link Language}.
 *
 * ```ts
 * import web from '@lumis-sh/wasm-bundle-web'
 *
 * web.javascript.id  // "javascript"
 * const language = await web.javascript()  // loads the full Language
 * ```
 */
export interface LazyLanguage {
  (): Promise<Language>;
  id: string;
  aliases: string[];
}

/**
 * A collection of lazy language handles. A bundle package's default export is
 * one:
 *
 * ```ts
 * import common from '@lumis-sh/wasm-bundle-common'
 * import web from '@lumis-sh/wasm-bundle-web'
 * import webExtra from '@lumis-sh/wasm-bundle-web-extra'
 * import system from '@lumis-sh/wasm-bundle-system'
 * import backend from '@lumis-sh/wasm-bundle-backend'
 * import full from '@lumis-sh/wasm-bundle-full'
 * ```
 */
export type LanguageBundle = Record<string, LazyLanguage>;

/**
 * What `createHighlighter({ languages })` accepts.
 *
 * - `Language` — loaded immediately
 * - `Promise<{ default: Language }>` — e.g. `import('@lumis-sh/wasm-css')`
 * - `() => Promise<{ default: Language }>` — lazy, loaded when called
 * - `LanguageBundle` — registered lazily, loaded on first use
 */
export type LanguageInput =
  | Language
  | Promise<{ default: Language }>
  | (() => Promise<{ default: Language }>)
  | LanguageBundle;

/**
 * How formatters and `hl.highlight()` identify a language.
 *
 * - `LanguageDefinition` — a language object or identifier-only `{ id, aliases }`
 * - `LazyLanguage` — a handle from a bundle
 * - `string` — a language ID like `"javascript"`
 */
export type LanguageRef = LanguageDefinition | LazyLanguage | string;

export interface CaptureMetadata {
  highlightScope?: string;
  isInjectionContent: boolean;
  isInjectionLanguage: boolean;
  isInjectionFilename: boolean;
  isLocalScope: boolean;
  isLocalDefinition: boolean;
  isLocalDefinitionValue: boolean;
  isLocalReference: boolean;
}

/** Deltas from `(#offset! @capture start_row start_col end_row end_col)`. */
export interface QueryCaptureOffset {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
}

export interface CompiledHighlightConfig {
  query: Query;
  injectionPatternEnd: number;
  localsPatternEnd: number;
  replayCapturesFromMatches: boolean;
  captureMetadata: Record<string, CaptureMetadata>;
  nonLocalVariablePatterns: boolean[];
  /** Per pattern index, the `#offset!` deltas keyed by capture name. */
  captureOffsets: Array<Record<string, QueryCaptureOffset> | undefined>;
}

export interface CompiledBracketConfig {
  query: Query;
  captureMetadata: Record<string, { isOpen: boolean; isClose: boolean }>;
  rainbowExcludePatterns: boolean[];
}

export interface CompiledOutlineConfig {
  query: Query;
  /** The kind each `definition.*` capture stands for. */
  kinds: ReadonlyMap<string, DefinitionKind>;
}

/** A parser-backed language, with all Wasm state initialized. */
export interface WasmLoadedLanguage {
  readonly kind: "wasm";
  definition: LanguageDefinition;
  parser: Parser;
  language: TSLanguage;
  config: CompiledHighlightConfig;
  brackets?: CompiledBracketConfig;
  outline?: CompiledOutlineConfig;
}

/** Native parser state is owned by Rust, not by JavaScript. */
export interface NativeLoadedLanguage {
  readonly kind: "native";
  definition: LanguageDefinition;
}

/** Plaintext does not allocate a parser in either runtime. */
export interface PlaintextLoadedLanguage {
  readonly kind: "plaintext";
  definition: LanguageDefinition;
}

export type LoadedLanguage = WasmLoadedLanguage | NativeLoadedLanguage | PlaintextLoadedLanguage;

export const PLAINTEXT_LANG_ID = "plaintext";

/**
 * Wraps the `<pre>` block with custom HTML.
 *
 * ```ts
 * htmlInline({ header: { openTag: '<div class="code">', closeTag: '</div>' } })
 * ```
 */
export interface HtmlElement {
  openTag: string;
  closeTag: string;
}

/**
 * A single line number (1-based) or `[start, end]` inclusive range.
 *
 * ```ts
 * const lines: LineSpec[] = [1, [3, 5], 8]  // lines 1, 3-5, and 8
 * ```
 */
export type LineSpec = number | [number, number];

/**
 * Line highlighting for inline and multi-themes formatters.
 *
 * ```ts
 * htmlInline({ highlightLines: { lines: [1, [3, 5]], style: 'theme' } })
 * ```
 */
export interface HighlightLinesInline {
  lines: LineSpec[];
  /**
   * `"theme"` uses the theme's highlight background. Any other string is raw
   * CSS, written after the line layout so it can override it. `null` writes no
   * colors, for highlighting by class alone; the line keeps its layout, so the
   * class only has to set a background.
   *
   * Omitting it is the same as `"theme"`.
   */
  style?: string | null;
  class?: string;
}

/**
 * Line highlighting for the linked formatter.
 *
 * ```ts
 * htmlLinked({ highlightLines: { lines: [1, [3, 5]], class: 'active' } })
 * ```
 */
export interface HighlightLinesLinked {
  lines: LineSpec[];
  /** Defaults to `"l-highlighted"`. */
  class?: string;
}

/**
 * Line highlighting for the terminal formatter.
 *
 * A terminal has no class to hang a stylesheet off, so a highlighted line is
 * painted with a background colour.
 *
 * ```ts
 * terminal({ theme: dracula, highlightLines: { lines: [1, [3, 5]] } })
 * ```
 */
export interface HighlightLinesTerminal {
  lines: LineSpec[];
  /**
   * The background a highlighted line is painted with. Defaults to the theme's
   * `highlighted` background; with neither, nothing marks the line.
   */
  background?: string;
}

/**
 * Line highlighting for the BBCode formatter.
 *
 * A highlighted line is wrapped in `[highlighted]...[/highlighted]`, newline
 * included. The tag is derived from the `highlighted` theme scope the way every
 * other tag this formatter emits is derived from a scope, so there is nothing to
 * configure.
 *
 * ```ts
 * bbcodeScoped({ highlightLines: { lines: [1, [3, 5]] } })
 * ```
 */
export interface HighlightLinesBBCode {
  lines: LineSpec[];
}

/**
 * A caller-provided semantic range with typed data.
 *
 * This annotation marks only `price` in a one-line source:
 *
 * ```ts
 * const source = "let total = price;"
 * const annotation: Annotation<string> = {
 *   range: { type: "offset", start: 12, end: 17 },
 *   data: "search-match",
 * }
 *
 * // Offsets are UTF-8 bytes, which String.prototype.slice does not count.
 * const bytes = new TextEncoder().encode(source)
 * new TextDecoder().decode(bytes.subarray(annotation.range.start, annotation.range.end)) // "price"
 * ```
 *
 * When passed in highlighting options, a custom formatter receives
 * `annotationStart` before `price` and `annotationEnd` after it.
 */
export interface Annotation<T = unknown> {
  /** A tagged offset or position range into the formatted source. */
  range: AnnotationRange;
  /** Caller-owned data interpreted by custom formatters. */
  data: T;
}

/**
 * Default bound on the query matches tree-sitter keeps in progress at once.
 */
export const DEFAULT_MATCH_LIMIT = 8192;

/**
 * Largest match limit tree-sitter accepts; its query cursor documents
 * `1..=65536`.
 */
export const MAX_MATCH_LIMIT = 65536;

/**
 * Default bound on how long one render may take, in milliseconds.
 */
export const DEFAULT_TIME_LIMIT = 5000;

/**
 * Which limit bound a render.
 *
 * `"time"` means the text is there and none of it is highlighted; `"matches"`
 * means it is highlighted and some scopes are missing.
 */
export type BudgetExhausted = "time" | "matches";

/**
 * The work one render is allowed to do.
 *
 * Both dimensions bound the same render, so they travel together rather than as
 * two loose options. An omitted field takes its default.
 */
export interface Budget {
  /**
   * Bound on the query matches tree-sitter keeps in progress at once, for the
   * highlight and bracket queries alike. An integer from 1 to
   * {@link MAX_MATCH_LIMIT}; anything else throws.
   *
   * Tree-sitter walks its whole pool of in-progress matches before it emits
   * each capture, so the bound is what keeps highlighting linear on documents
   * whose markup nests deeply enough to keep many matches open at once. Raising
   * it recovers matches that would otherwise be dropped on such documents, at
   * that cost. Defaults to {@link DEFAULT_MATCH_LIMIT}.
   */
  matchLimit?: number;
  /**
   * How long this render may take, in milliseconds, or `0` for no bound. A
   * whole number of milliseconds; anything else throws.
   *
   * A render that runs out returns the whole file as plain text rather than an
   * error, and the HTML formatters mark it `data-lumis-budget="time"`. Loading
   * a language is not counted against it. Defaults to
   * {@link DEFAULT_TIME_LIMIT}.
   */
  timeLimit?: number;
}

/** Options for one highlighting operation. */
export interface HighlightOptions<T = unknown> {
  /** Caller-provided semantic ranges composed into the formatter event stream. */
  annotations?: readonly Annotation<T>[];
  /** Render nested brackets with rainbow-bracket decorations. */
  rainbowBrackets?: boolean;
  /**
   * In a document highlighted as `diff`, mark the words that changed between
   * removed lines and the added lines that replace them. Other languages
   * ignore it.
   */
  wordDiff?: boolean;
  /**
   * Highlight only these lines, and leave the rest of the source plain:
   *
   * ```ts
   * { lines: [[120, 160]] }
   * ```
   *
   * Line numbers start at 1 and each range includes both ends. Ranges may
   * overlap and come in any order, and lines the source does not have are
   * ignored. The output still holds the whole source, and these lines come out
   * as they do without this option. An empty list highlights nothing.
   *
   * The whole source is still parsed, so a line inside a multi-line string is
   * highlighted as a string. A language injected outside these lines is not
   * loaded or parsed. Rainbow brackets and changed words are marked in these
   * lines only. Annotations are placed wherever they are.
   */
  lines?: readonly LineSpec[];
  /**
   * Bound the work this render may do, in query matches and in wall clock:
   *
   * ```ts
   * { budget: { timeLimit: 1000, matchLimit: 16384 } }
   * ```
   */
  budget?: Budget;
}

/**
 * A nested syntax highlight event from tree-sitter.
 *
 * Events form a nested structure: a `start` event opens a scope,
 * `source` events provide text ranges, and `end` closes the scope.
 * Parent scopes stay open across child scopes (e.g. a `string` scope
 * wraps injected `tag` scopes inside template literals).
 */
export type SyntaxHighlightEvent =
  | { type: "start"; scope: string; language: string }
  | { type: "source"; start: number; end: number }
  | { type: "end" };

/**
 * An overlay whose data Lumis owns and every built-in formatter understands.
 *
 * A caller's {@link Annotation} carries data only that caller understands, so
 * the built-in formatters skip it. A decoration is a closed set they can switch
 * on, which is how line highlighting reaches the same event stream.
 *
 * A line decoration covers the line's text and the newline that ends it; the
 * last line of a source that does not end in one covers just the text.
 */
export type Decoration =
  | {
      type: "line";
      /** The 1-based line number. */
      number: number;
      /** Whether the caller asked for this line to be highlighted. */
      highlighted: boolean;
    }
  | {
      type: "rainbowBracket";
      /** Zero-based nesting depth, before built-ins cycle through six theme scopes. */
      depth: number;
    }
  | {
      type: "diffWord";
      /**
       * Which side of a diff the text is on: words only the removed lines have,
       * or words only the added lines have.
       */
      kind: "removed" | "added";
    };

/** Syntax and Lumis-owned decoration events, before caller annotations are composed. */
export type LumisHighlightEvent =
  | SyntaxHighlightEvent
  | { type: "decorationStart"; decoration: Decoration }
  | { type: "decorationEnd" };

/** A unified syntax, caller-annotation and Lumis-decoration event. */
export type HighlightEvent<T = unknown> =
  | LumisHighlightEvent
  | { type: "annotationStart"; range: HighlightRange; data: T }
  | { type: "annotationEnd" };

/**
 * Signature of the `highlightIter` free function and the `hl.highlightIter`
 * method on a {@link Highlighter} instance.
 *
 * ```ts
 * highlightIter(source, javascript, dracula, (text, language, range, scope, style) => {
 *   console.log(`${scope}: ${text}`)
 * })
 * ```
 *
 * Pass {@link HighlightOptions} last to opt into the same scopes the built-in
 * formatters produce:
 *
 * ```ts
 * highlightIter(source, javascript, dracula, onToken, {rainbowBrackets: true})
 * ```
 */
export type HighlightIterFn = (
  source: string,
  language: LanguageRef | undefined,
  theme: Theme | undefined,
  onToken: HighlightCallback,
  options?: HighlightOptions,
) => void;

/**
 * A formatter renders highlighted source code into an output string.
 *
 * Built-in formatters are created with `htmlInline()`, `htmlLinked()`, etc.
 * Custom formatters implement the same interface and render the already
 * highlighted, properly nested event stream.
 *
 * While `render()` is running, `this.language` is set to the resolved language
 * after detection, so the formatter can render language-dependent output
 * (e.g. `<code class="language-...">`) without re-running detection.
 *
 * ```ts
 * import { type Formatter } from '@lumis-sh/lumis'
 *
 * const formatter: Formatter = {
 *   language: javascript,
 *   render(source, events) {
 *     // Byte offsets, so decode the slice rather than using String.slice,
 *     // which counts UTF-16 code units.
 *     const bytes = new TextEncoder().encode(source)
 *     const decoder = new TextDecoder()
 *
 *     return events
 *       .filter(event => event.type === 'source')
 *       .map(event => decoder.decode(bytes.subarray(event.start, event.end)))
 *       .join('')
 *   },
 * }
 * ```
 *
 * Lumis adds event kinds as it grows, so a formatter should render the ones it
 * knows and ignore the rest rather than assuming the union is closed.
 */
export interface Formatter<T = unknown> {
  language?: LanguageRef;
  /**
   * Render the events into a document.
   *
   * `budget` names the limit that bound the render, when one did. The built-in
   * HTML formatters mark the `<pre>` with it; a formatter with nowhere to put
   * the fact ignores it, which is what the argument being optional is for.
   */
  render(source: string, events: readonly HighlightEvent<T>[], budget?: BudgetExhausted): string;
}

/**
 * Called for each highlighted token in `highlightIter`.
 * Scope and language identify the innermost scope. Style inherits unset
 * properties from enclosing scopes; false flags do not clear enclosing attributes.
 *
 * ```ts
 * hl.highlightIter(source, javascript, dracula, (text, language, range, scope, style) => {
 *   console.log(`${scope}: ${text}`)
 * })
 * ```
 */
export type HighlightCallback = (
  text: string,
  language: string,
  range: HighlightRange,
  scope: string,
  style: HighlightStyle | undefined,
) => void;

/** HTML attributes. Values of `undefined`, `null`, or `false` are omitted. */
export type HtmlAttrs = Record<string, string | number | boolean | undefined | null>;

/**
 * What an HTML formatter writes around the highlighted tokens.
 *
 * - `"block"`: `<pre><code>` holding one `<span class="l-line">` per line.
 * - `"inline"`: the token spans and the text between them, and nothing else.
 *   Lines are separated by `\n` and the last one has no terminator, as in a
 *   block. `preClass`, `preAttrs`, `codeAttrs`, `highlightLines`,
 *   `lineNumbers` and `header` have no effect. The theme's text and background
 *   color are not written either, because a block writes them on its `<pre>`;
 *   put `preAttrs()` or `multiThemesPreAttrs()` on your own element to keep
 *   them.
 */
export type HtmlStructure = "block" | "inline";

/**
 * Options for {@link htmlInline}.
 *
 * ```ts
 * htmlInline({ language: javascript, theme: dracula, preClass: 'my-code' })
 * ```
 */
export interface HtmlInlineOptions {
  language?: LanguageRef;
  /**
   * What to write around the highlighted tokens. `"block"`, the default, is a
   * `<pre><code>` block. `"inline"` is the token spans alone, for a `<code>` or
   * other element the page already owns; see {@link HtmlStructure}.
   */
  structure?: HtmlStructure;
  theme?: Theme;
  preClass?: string;
  /** Attributes merged into the wrapping `<pre>` tag. */
  preAttrs?: HtmlAttrs;
  /** Attributes merged into the nested `<code>` tag. */
  codeAttrs?: HtmlAttrs;
  /** @deprecated Customize theme styles with mapStyles instead. */
  italic?: boolean;
  /** Add `data-highlight` attributes with scope names. */
  includeHighlights?: boolean;
  highlightLines?: HighlightLinesInline;
  /** Open each line with a `<span class="l-line-number">` gutter. */
  lineNumbers?: boolean;
  header?: HtmlElement;
}

export interface HtmlInlineFormatter extends Formatter, HtmlInlineOptions {}

/**
 * Options for {@link htmlLinked}.
 *
 * ```ts
 * htmlLinked({ language: javascript, preClass: 'my-code' })
 * ```
 */
export interface HtmlLinkedOptions {
  language?: LanguageRef;
  /**
   * What to write around the highlighted tokens. `"block"`, the default, is a
   * `<pre><code>` block. `"inline"` is the token spans alone, for a `<code>` or
   * other element the page already owns; see {@link HtmlStructure}.
   */
  structure?: HtmlStructure;
  preClass?: string;
  /** Attributes merged into the wrapping `<pre>` tag. */
  preAttrs?: HtmlAttrs;
  /** Attributes merged into the nested `<code>` tag. */
  codeAttrs?: HtmlAttrs;
  highlightLines?: HighlightLinesLinked;
  /** Open each line with a `<span class="l-line-number">` gutter. */
  lineNumbers?: boolean;
  header?: HtmlElement;
}

export interface HtmlLinkedFormatter extends Formatter, HtmlLinkedOptions {}

/**
 * Options for {@link htmlMultiThemes}.
 *
 * ```ts
 * htmlMultiThemes({
 *   language: javascript,
 *   themes: { light: githubLight, dark: githubDark },
 *   defaultTheme: 'light-dark()',
 * })
 * ```
 */
export interface HtmlMultiThemesOptions {
  language?: LanguageRef;
  /**
   * What to write around the highlighted tokens. `"block"`, the default, is a
   * `<pre><code>` block. `"inline"` is the token spans alone, for a `<code>` or
   * other element the page already owns; see {@link HtmlStructure}.
   */
  structure?: HtmlStructure;
  themes: Record<string, Theme>;
  /**
   * Theme whose colors are inlined as defaults.
   * Pass `"light-dark()"` to use the CSS `light-dark()` function instead. It is
   * a color function, so for font weight, font style and text decoration a
   * value both themes share is an ordinary declaration, and a value they
   * disagree on is one variable per theme with nothing inline, for a rule of
   * your own to switch.
   */
  defaultTheme?: string;
  /** Prefix for CSS custom properties. Defaults to `"--lumis"`. */
  cssVariablePrefix?: string;
  preClass?: string;
  /** Attributes merged into the wrapping `<pre>` tag. */
  preAttrs?: HtmlAttrs;
  /** Attributes merged into the nested `<code>` tag. */
  codeAttrs?: HtmlAttrs;
  /** @deprecated Customize theme styles with mapStyles instead. */
  italic?: boolean;
  includeHighlights?: boolean;
  highlightLines?: HighlightLinesInline;
  /** Open each line with a `<span class="l-line-number">` gutter. */
  lineNumbers?: boolean;
  header?: HtmlElement;
}

export interface HtmlMultiThemesFormatter extends Formatter, HtmlMultiThemesOptions {}

/**
 * Options for {@link bbcodeScoped}.
 *
 * ```ts
 * bbcodeScoped({ language: javascript })
 * ```
 */
export interface BBCodeScopedOptions {
  language?: LanguageRef;
  highlightLines?: HighlightLinesBBCode;
}

export interface BBCodeScopedFormatter extends Formatter, BBCodeScopedOptions {}

/**
 * Options for {@link terminal}.
 *
 * ```ts
 * terminal({ language: javascript, theme: dracula })
 * terminal({ language: javascript, theme: dracula, background: 'theme', width: 120 })
 * ```
 */
export interface TerminalOptions {
  language?: LanguageRef;
  theme?: Theme;
  /**
   * Fallback background for text the theme gives no background.
   *
   * Omit it to inherit the terminal's own background. `"theme"` reuses the
   * theme's `normal` background. Any other string is used as the color.
   */
  background?: string;
  /**
   * Pad each rendered line out to this width. Only takes effect alongside
   * {@link TerminalOptions.background} or a highlighted line, since padding is
   * only visible as background fill.
   */
  width?: number;
  highlightLines?: HighlightLinesTerminal;
  /** Open each line with a `<span class="l-line-number">` gutter. */
  lineNumbers?: boolean;
}

export interface TerminalFormatter extends Formatter, TerminalOptions {}
