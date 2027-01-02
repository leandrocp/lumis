import type { Language, PredicateStep, Query as TreeSitterQuery } from "web-tree-sitter";
import satisfies from "semver/functions/satisfies.js";
import minVersion from "semver/ranges/min-version.js";
import { buildHighlightEventsWithSourceIndex } from "../events.js";
import { compileOutlineConfig, OutlineError, outlineWithin } from "../outline.js";
import { LANGUAGES } from "../generated/languages-meta.js";
import { LANGUAGE_PACKAGES } from "../generated/language-packages.js";
import { cloneLanguageInfo, normalizeLanguageName } from "../catalog-metadata.js";
import { LANGUAGE_PACKAGE_VERSION_RANGE } from "../generated/package-version-range.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { HIGHLIGHT_NAMES } from "../highlights.js";
import type { RuntimeEnvironment } from "../runtime/runtime.js";
import type {
  Budget,
  BudgetExhausted,
  CaptureMetadata,
  CompiledBracketConfig,
  CompiledHighlightConfig,
  CompiledOutlineConfig,
  Definition,
  Formatter,
  HighlightOptions,
  LanguageDefinition,
  LoadedLanguage,
  LumisHighlightEvent,
  QueryCaptureOffset,
  RuntimeWasmInput,
  WasmRef,
} from "../types.js";
import { PLAINTEXT_LANG_ID, type LanguageInfo } from "../types.js";

export type WasmResolver = (language: string, wasm: WasmRef) => string | URL;
export type LanguagePackageResolver = (
  packageName: string,
  /** npm range compatible with this runtime's Tree-sitter ABI. */
  versionRange: string,
) => string | URL;

export interface PackagedLanguage {
  aliases: string[];
  highlights: string;
  injections?: string;
  locals?: string;
  brackets?: string;
  /** Absent when the language has no outline query. */
  outline?: string;
}

/**
 * A language package as published inside `@lumis-sh/wasm-*`. Mirrors
 * `LanguagePackage` in `crates/lumis-wasm-runtime/src/package.rs`.
 *
 * There is deliberately no `formatVersion` gate: runtimes resolve this document
 * from a compatible range, so the format is additive-only by contract and
 * compatibility is decided by shape.
 */
export interface LanguagePackage {
  packageName: string;
  version: string;
  parser: {
    name: string;
    grammarName: string;
    upstreamVersion?: string;
    revision?: string;
    sha256: string;
  };
  languages: Record<string, PackagedLanguage>;
}

export interface LanguageQuerySources {
  highlights: string;
  injections?: string;
  locals?: string;
  brackets?: string;
  /** Absent when the language has no outline query. */
  outline?: string;
}

export interface ResolvedLanguagePackage extends LanguageQuerySources {
  definition: LanguageDefinition;
  wasm: WasmRef;
  grammarName: string;
  /** The grammar revision the parser was built from, when its package says. */
  revision?: string;
  /**
   * The package's own queries, when the ones above came from
   * `@lumis-sh/queries`. They compile if the parser rejects those.
   */
  own?: LanguageQuerySources;
}

/**
 * One language's file in `@lumis-sh/queries`. Mirrors `LanguageQueries` in
 * `crates/lumis-wasm-runtime/src/package.rs`.
 */
interface LanguageQueries {
  language: string;
  /** At most one entry per grammar revision. */
  entries: QueriesEntry[];
}

/** A language's queries for one grammar revision. */
interface QueriesEntry extends LanguageQuerySources {
  /** The grammar revision these queries were compiled against. */
  revision: string;
  /** What a runtime must understand to highlight with these queries. */
  format: number;
}

const QUERIES_PACKAGE_NAME = "@lumis-sh/queries";
/**
 * The newest entry format this runtime highlights with. A query can rely on
 * behavior only newer runtimes have and still compile here, so an entry above
 * this is skipped.
 */
const QUERIES_FORMAT = 1;

function requireNonEmptyString(value: unknown): string {
  return typeof value === "string" && value !== ""
    ? value
    : invalidLanguagePackage(QUERIES_PACKAGE_NAME);
}

function parseQueriesFormat(value: unknown): number {
  if (value === undefined) return 1;
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : invalidLanguagePackage(QUERIES_PACKAGE_NAME);
}

function parseQueriesEntry(value: unknown): QueriesEntry {
  const entry = requireObject(value, QUERIES_PACKAGE_NAME);
  return {
    revision: requireNonEmptyString(property(entry, "revision")),
    format: parseQueriesFormat(property(entry, "format")),
    highlights: requireNonEmptyString(property(entry, "highlights")),
    injections: optionalString(property(entry, "injections"), QUERIES_PACKAGE_NAME),
    locals: optionalString(property(entry, "locals"), QUERIES_PACKAGE_NAME),
    brackets: optionalString(property(entry, "brackets"), QUERIES_PACKAGE_NAME),
    outline: optionalString(property(entry, "outline"), QUERIES_PACKAGE_NAME),
  };
}

/** The file for `id` that `file` holds, or nothing when it does not describe `id`. */
function languageQueriesFrom(file: unknown, id: string): LanguageQueries | undefined {
  try {
    const value = requireObject(file, QUERIES_PACKAGE_NAME);
    const entries: unknown = property(value, "entries");
    if (!Array.isArray(entries) || entries.length === 0) return undefined;
    const queries: LanguageQueries = {
      language: requireNonEmptyString(property(value, "language")),
      entries: entries.map((entry: unknown) => parseQueriesEntry(entry)),
    };
    return queries.language === id ? queries : undefined;
  } catch {
    return undefined;
  }
}

/** The file for `id` in `data`, or nothing when it does not describe `id`. */
function parseLanguageQueries(data: Uint8Array, id: string): LanguageQueries | undefined {
  try {
    return languageQueriesFrom(JSON.parse(decoder.decode(data)), id);
  } catch {
    return undefined;
  }
}

export interface SharedRuntimeCache {
  parserInit?: Promise<void>;
  wasmBytes: Map<string, Uint8Array>;
  wasmLoads: Map<string, Promise<Uint8Array>>;
  packages: Map<string, LanguagePackage>;
  packageLoads: Map<string, Promise<LanguagePackage>>;
}

function compileBracketConfig(
  language: Language,
  QueryCtor: typeof TreeSitterQuery,
  bracketsQuery?: string,
): CompiledBracketConfig | undefined {
  if (!bracketsQuery) return undefined;

  // A bracket query can name tokens a grammar lacks, such as "(" in HTML, so a
  // compile failure means "no rainbow brackets here" rather than a load failure.
  let query: InstanceType<typeof QueryCtor>;
  try {
    query = new QueryCtor(language, bracketsQuery);
  } catch {
    return undefined;
  }

  const captureMetadata: CompiledBracketConfig["captureMetadata"] = {};

  for (const captureName of query.captureNames) {
    captureMetadata[captureName] = {
      isOpen: matchesSpecialCapture(captureName, "open"),
      isClose: matchesSpecialCapture(captureName, "close"),
    };
  }

  // `(#set! rainbow.exclude)` has no value, so the property is stored as
  // `{ "rainbow.exclude": null }`. Detect it by key presence, not by value.
  const rainbowExcludePatterns = Array.from({ length: query.patternCount() }, (_, patternIndex) => {
    const properties = query.setProperties[patternIndex];
    return properties != null && "rainbow.exclude" in properties;
  });

  return { query, captureMetadata, rainbowExcludePatterns };
}

export interface LoadLanguageOptions {
  definition: LanguageDefinition;
  packageName?: string;
  /** Where the parser bytes come from. Queries always come from the package. */
  wasm?: WasmRef | RuntimeWasmInput;
  /** The `lumis.json` of an imported package, so nothing has to be resolved. */
  languagePackage?: object;
  /** The language's file in `@lumis-sh/queries` the imported package came with. */
  queries?: object;
}

export interface HighlighterRuntimeOptions {
  wasmResolver?: WasmResolver;
  languagePackageResolver?: LanguagePackageResolver;
  sharedCache?: SharedRuntimeCache;
}

export interface RuntimeLike {
  registerPackageRoot?(source: URL): Promise<void>;
  configureWasmResolver(fn: WasmResolver): void;
  configureLanguagePackageResolver(fn: LanguagePackageResolver): void;
  initParser(): Promise<void>;
  registerLanguage(def: LanguageDefinition): void;
  resolveLanguageId(nameOrAlias: string): string;
  getLoadedLanguage(nameOrAlias: string): LoadedLanguage | undefined;
  getLoadedLanguageIds(): string[];
  loadLanguage(opts: LoadLanguageOptions): Promise<LoadedLanguage>;
  /**
   * `languagePackage` and `queries` are what an imported package carries: its
   * `lumis.json`, and its language's file in `@lumis-sh/queries`.
   */
  resolveLanguagePackage(
    language: LanguageDefinition,
    packageName: string,
    languagePackage?: object,
    queries?: object,
  ): Promise<ResolvedLanguagePackage>;
  /**
   * Whether the packages `opts` resolves to hold an outline query, without
   * reading the parser.
   */
  packagesHaveOutline(opts: LoadLanguageOptions): Promise<boolean>;
  /** Parser bytes for `wasm`, resolved through this runtime's resolver and cached. */
  resolveParserWasm(language: string, wasm: WasmRef): Promise<Uint8Array>;
  loadPlaintext(): Promise<LoadedLanguage>;
  highlightEvents(
    source: string,
    language: LoadedLanguage,
    options?: { rainbowBrackets?: boolean; wordDiff?: boolean; budget?: Budget },
    /**
     * Filled in with which limit bound the render, when one did. An out
     * parameter rather than a wider return type because every caller wants the
     * events and only the formatters want this.
     */
    report?: { budget?: BudgetExhausted },
  ): LumisHighlightEvent[];
  /** Throws an `OutlineError` when there is no outline. */
  outline(source: string, language: LoadedLanguage): Definition[];
  format?(
    source: string,
    language: LoadedLanguage,
    formatter: Formatter,
    options?: HighlightOptions,
  ): string | undefined;
  formatAsync?(
    source: string,
    language: LoadedLanguage,
    formatter: Formatter,
    options?: HighlightOptions,
  ): Promise<string | undefined>;
}

export interface LanguagesModule {
  createRuntime(options?: HighlighterRuntimeOptions): RuntimeLike;
  configureWasmResolver(fn: WasmResolver): void;
  configureLanguagePackageResolver(fn: LanguagePackageResolver): void;
  initParser(): Promise<void>;
  registerLanguage(def: LanguageDefinition): void;
  resolveLanguageId(nameOrAlias: string): string;
  loadLanguage(opts: LoadLanguageOptions): Promise<LoadedLanguage>;
  resolveLanguagePackage(
    language: LanguageDefinition,
    packageName: string,
    languagePackage?: object,
  ): Promise<ResolvedLanguagePackage>;
  resolveParserWasm(language: string, wasm: WasmRef): Promise<Uint8Array>;
  loadPlaintext(): Promise<LoadedLanguage>;
  getLoadedLanguage(nameOrAlias: string): LoadedLanguage | undefined;
  getLoadedLanguageIds(): string[];
  availableLanguages(): LanguageInfo[];
  getDefaultRuntime(): RuntimeLike;
}

/** Tried in order; both serve the same `<package>@<version>/<file>` layout. */
export const CDNS = ["https://cdn.jsdelivr.net/npm", "https://unpkg.com"] as const;

/** @internal */
export const DEFAULT_RESOLVER: WasmResolver = (_language, wasm) =>
  `${CDNS[0]}/${wasm.packageName}@${wasm.version}/${wasm.name}.wasm`;
export const DEFAULT_LANGUAGE_PACKAGE_RESOLVER: LanguagePackageResolver = (
  packageName,
  versionRange,
) => `${CDNS[0]}/${packageName}@${versionRange}/lumis.json`;

/** Only used with the default resolver; a custom resolver names one location. */
/**
 * Raised for a language outside the set this project declared.
 *
 * Names the package rather than the URL, because the fix is to add it: the
 * declaration for a JavaScript project is what `package.json` holds, and this is
 * the language that was not in it.
 *
 * No install command, because there is no way to know which package manager the
 * project uses, and printing the wrong one is worse than printing none.
 *
 * A package published before it shipped a `lumis.json` cannot be loaded either,
 * so updating is the fix when it is already there.
 *
 * @internal
 */
export function notDeclared(what: string, install: string): Error {
  return new Error(
    `${what} could not be resolved from the imported packages or working directory ${process.cwd()}` +
      `\n  install or update ${install}, or pass its language or bundle to createHighlighter()`,
  );
}

/**
 * Raised in a browser for a package that was not imported. A browser has no
 * project to read, so what it imports is what it declares.
 *
 * @internal
 */
export function notImported(what: string, packageName: string): Error {
  return new Error(
    `${what} was not imported` +
      `\n  import ${packageName} and pass the whole package to withWasm(), updating it if it has` +
      `\n  no \`languagePackage\` export, or configure a resolver`,
  );
}

async function fetchFromCdns(primary: string, isDefault: boolean): Promise<Response> {
  const urls = isDefault ? CDNS.map((base) => primary.replace(CDNS[0], base)) : [primary];
  const failures: string[] = [];
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      failures.push(`HTTP ${response.status} ${response.statusText}`.trim());
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error([...new Set(failures)].join("; "));
}

const HIGHLIGHT_NAMES_SET = new Set(HIGHLIGHT_NAMES);
const PLAINTEXT_ALIASES = LANGUAGES.find(({ id }) => id === PLAINTEXT_LANG_ID)?.aliases ?? [];

/** The language each catalog id and alias names. */
const CATALOG_LANGUAGE_IDS = new Map(
  LANGUAGES.flatMap(({ id, aliases }) =>
    [id, ...aliases].map((name) => [normalizeLanguageName(name), id] as const),
  ),
);

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function createSharedRuntimeCache(): SharedRuntimeCache {
  return {
    wasmBytes: new Map<string, Uint8Array>(),
    wasmLoads: new Map<string, Promise<Uint8Array>>(),
    packages: new Map<string, LanguagePackage>(),
    packageLoads: new Map<string, Promise<LanguagePackage>>(),
  };
}

/** @internal */
export function cacheKey(ref: WasmRef): string {
  return `${ref.name}-${ref.version}-${ref.sha256}`;
}

function isWasmRef(wasm: object): wasm is WasmRef {
  return "packageName" in wasm && "name" in wasm && "version" in wasm && "sha256" in wasm;
}

function isRuntimeWasmInput(
  wasm: NonNullable<LoadLanguageOptions["wasm"]>,
): wasm is RuntimeWasmInput {
  return !(typeof wasm === "object" && wasm !== null && isWasmRef(wasm));
}

export function parseLanguagePackage(
  data: Uint8Array,
  expectedPackageName: string,
): LanguagePackage {
  const parsed: unknown = JSON.parse(decoder.decode(data));
  const value = parseLanguagePackageValue(parsed, expectedPackageName);
  const owners = new Map<string, string>();
  for (const [id, language] of Object.entries(value.languages)) {
    const owner = normalizeLanguageName(id);
    if (owners.has(owner)) {
      throw new Error(`Invalid Lumis language package: ${expectedPackageName}`);
    }
    owners.set(owner, owner);
    for (const alias of language.aliases) {
      const existing = owners.get(normalizeLanguageName(alias));
      if (existing !== undefined && existing !== owner) {
        throw new Error(`Invalid Lumis language package: ${expectedPackageName}`);
      }
      owners.set(normalizeLanguageName(alias), owner);
    }
  }
  return value;
}

function invalidLanguagePackage(expectedPackageName: string): never {
  throw new Error(`Invalid Lumis language package: ${expectedPackageName}`);
}

function requireObject(value: unknown, expectedPackageName: string): object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return invalidLanguagePackage(expectedPackageName);
  }
  return value;
}

function property(value: object, key: string): unknown {
  const result: unknown = Reflect.get(value, key);
  return result;
}

function requireString(value: unknown, expectedPackageName: string): string {
  return typeof value === "string" ? value : invalidLanguagePackage(expectedPackageName);
}

function optionalString(value: unknown, expectedPackageName: string): string | undefined {
  if (value === undefined) return undefined;
  return requireString(value, expectedPackageName);
}

function optionalNullableString(value: unknown, expectedPackageName: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireString(value, expectedPackageName);
}

function requireStringArray(value: unknown, expectedPackageName: string): string[] {
  if (!Array.isArray(value)) return invalidLanguagePackage(expectedPackageName);
  return value.map((entry) => requireString(entry, expectedPackageName));
}

function parsePackagedLanguage(value: unknown, expectedPackageName: string): PackagedLanguage {
  const language = requireObject(value, expectedPackageName);
  return {
    aliases: requireStringArray(property(language, "aliases"), expectedPackageName),
    highlights: requireString(property(language, "highlights"), expectedPackageName),
    injections: optionalString(property(language, "injections"), expectedPackageName),
    locals: optionalString(property(language, "locals"), expectedPackageName),
    brackets: optionalString(property(language, "brackets"), expectedPackageName),
    outline: optionalString(property(language, "outline"), expectedPackageName),
  };
}

function parseLanguagePackageValue(value: unknown, expectedPackageName: string): LanguagePackage {
  const packageValue = requireObject(value, expectedPackageName);
  const packageName = requireString(property(packageValue, "packageName"), expectedPackageName);
  const version = requireString(property(packageValue, "version"), expectedPackageName);
  const parserValue = requireObject(property(packageValue, "parser"), expectedPackageName);
  const parserName = requireString(property(parserValue, "name"), expectedPackageName);
  const grammarName = requireString(property(parserValue, "grammarName"), expectedPackageName);
  const parserSha256 = requireString(property(parserValue, "sha256"), expectedPackageName);
  const languagesValue = requireObject(property(packageValue, "languages"), expectedPackageName);

  if (
    !isValidPackageManifest({
      packageName,
      expectedPackageName,
      version,
      parserName,
      grammarName,
      parserSha256,
    })
  ) {
    return invalidLanguagePackage(expectedPackageName);
  }

  const entries = Object.keys(languagesValue).map((id): [string, PackagedLanguage] => [
    id,
    parsePackagedLanguage(property(languagesValue, id), expectedPackageName),
  ]);
  const languages: Record<string, PackagedLanguage> = Object.fromEntries(entries);
  Object.setPrototypeOf(languages, null);
  if (Object.keys(languages).length === 0) return invalidLanguagePackage(expectedPackageName);

  return {
    packageName,
    version,
    parser: {
      name: parserName,
      grammarName,
      upstreamVersion: optionalNullableString(
        property(parserValue, "upstreamVersion"),
        expectedPackageName,
      ),
      revision: optionalNullableString(property(parserValue, "revision"), expectedPackageName),
      sha256: parserSha256,
    },
    languages,
  };
}

// Every field a package manifest has to satisfy before its languages are read.
function isValidPackageManifest(fields: {
  packageName: string;
  expectedPackageName: string;
  version: string;
  parserName: string;
  grammarName: string;
  parserSha256: string;
}): boolean {
  return (
    fields.packageName === fields.expectedPackageName &&
    isValidPackageName(fields.expectedPackageName) &&
    isSafePackagePathSegment(fields.version) &&
    isSafePackagePathSegment(fields.parserName) &&
    fields.grammarName.length > 0 &&
    /^[0-9a-f]{64}$/u.test(fields.parserSha256)
  );
}

function isValidPackageName(value: string): boolean {
  if (value.length === 0 || encoder.encode(value).byteLength > 214) return false;

  let segments: string[];
  if (value.startsWith("@")) {
    const scoped = value.slice(1);
    const slash = scoped.indexOf("/");
    if (slash < 0 || scoped.includes("/", slash + 1)) return false;
    segments = [scoped.slice(0, slash), scoped.slice(slash + 1)];
  } else {
    if (value.includes("/")) return false;
    segments = [value];
  }
  return segments.every((segment) => /^[a-z0-9][a-z0-9._-]*$/u.test(segment));
}

export { normalizeLanguageName };

function isSafePackagePathSegment(value: string): boolean {
  const stem = value.split(".", 1)[0]!.replace(/[ .]+$/u, "");
  let hasForbiddenCharacter = false;
  for (let index = 0; index < value.length; index += 1) {
    // Keep this check over UTF-16 code units; each code unit is checked against
    // the Windows C0-control range independently.
    // oxlint-disable-next-line unicorn/prefer-code-point -- Windows path validation checks UTF-16 code units against the C0-control range.
    if (value.charCodeAt(index) <= 0x1f || '<>:"/\\|?*'.includes(value[index]!)) {
      hasForbiddenCharacter = true;
      break;
    }
  }
  return (
    value !== "" &&
    value !== "." &&
    value !== ".." &&
    !/[ .]$/u.test(value) &&
    !hasForbiddenCharacter &&
    !/^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])$/u.test(
      normalizeLanguageName(stem),
    )
  );
}

/** @internal */
export function isCompatibleLanguagePackageVersion(version: string): boolean {
  return satisfies(version, LANGUAGE_PACKAGE_VERSION_RANGE);
}

/**
 * The lowest version {@link LANGUAGE_PACKAGE_VERSION_RANGE} accepts.
 *
 * Fixtures and staged packages need one concrete version the runtimes will
 * serve. Deriving it from the range keeps them correct if the range ever stops
 * being a bare `MAJOR.MINOR` series, which appending `.0` to it would not.
 *
 * @internal
 */
export function lowestCompatibleLanguagePackageVersion(): string {
  const lowest = minVersion(LANGUAGE_PACKAGE_VERSION_RANGE);
  if (!lowest) {
    throw new Error(`no version satisfies the supported range ${LANGUAGE_PACKAGE_VERSION_RANGE}`);
  }
  return lowest.version;
}

function incompatiblePackageVersion(packageMetadata: LanguagePackage): Error {
  return new Error(
    `Language package ${packageMetadata.packageName}@${packageMetadata.version} does not satisfy the supported range ${LANGUAGE_PACKAGE_VERSION_RANGE}`,
  );
}

function packagedLanguage(
  language: LanguageDefinition,
  packageMetadata: LanguagePackage,
): [string, PackagedLanguage] {
  const requested = normalizeLanguageName(language.id);
  for (const [id, definition] of Object.entries(packageMetadata.languages)) {
    if (
      normalizeLanguageName(id) === requested ||
      definition.aliases.some((alias) => normalizeLanguageName(alias) === requested)
    ) {
      return [id, definition];
    }
  }
  throw new Error(
    `Language "${language.id}" is not provided by ${packageMetadata.packageName}@${packageMetadata.version}`,
  );
}

type TreeSitterLanguageCtor = typeof import("web-tree-sitter").Language;

let treeSitterPromise: Promise<typeof import("web-tree-sitter")> | undefined;
let treeSitterModule: typeof import("web-tree-sitter") | undefined;

async function loadTreeSitter(): Promise<typeof import("web-tree-sitter")> {
  treeSitterPromise ??= import("web-tree-sitter").then((module) => {
    treeSitterModule = module;
    return module;
  });
  return treeSitterPromise;
}

async function trackLoad<T>(
  loads: Map<string, Promise<T>>,
  key: string,
  promise: Promise<T>,
): Promise<T> {
  loads.set(key, promise);

  try {
    return await promise;
  } finally {
    loads.delete(key);
  }
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  // Browsers withhold crypto.subtle from non-secure origins, so plain HTTP
  // reaches here with it undefined. Keep the native path: on a 1.6 MiB parser
  // it is 1.3 ms against 35.9 ms, and this runs on every load, cache hits too.
  if (!globalThis.crypto?.subtle) return hex(sha256(data));

  return hex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", ownedBuffer(data))));
}

/** The bytes as an `ArrayBuffer` of their own, copied only when they are a view into more. */
function ownedBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
    ? data.buffer
    : data.slice().buffer;
}

type ParserGrammar = { ok: true; name: string } | { ok: false; detail: string };

/**
 * A parser and the key that identifies it: the digest of its bytes, or for a
 * module compiled elsewhere, the module itself.
 */
type ParserSource =
  | { bytes: Uint8Array; digest: string }
  | { module: WebAssembly.Module; digest: string };

/**
 * Bytes handed over directly are used as they are, so only their own digest
 * can say which parser they are.
 */
async function handedParser(bytes: Uint8Array): Promise<ParserSource> {
  return { bytes, digest: await sha256Hex(bytes) };
}

/** Parser bytes, or where to find them, as opposed to a compiled module. */
export type ParserLocation = Uint8Array | ArrayBuffer | string | URL | Response;

/**
 * Whether a parser input is anything but a compiled module, from this realm or
 * another: Next.js's Edge sandbox compiles `.wasm?module` imports outside the
 * realm it runs in, where `instanceof` is false for a real module.
 *
 * @internal
 */
export function isParserLocation(wasm: RuntimeWasmInput): wasm is ParserLocation {
  return Object.prototype.toString.call(wasm) !== "[object WebAssembly.Module]";
}

const moduleKeys = new WeakMap<WebAssembly.Module, string>();
let nextModuleKey = 0;

/**
 * A compiled module has no bytes to hash, so it is keyed by identity and is
 * never taken for its package's published parser.
 */
function handedModule(module: WebAssembly.Module): ParserSource {
  let digest = moduleKeys.get(module);
  if (digest === undefined) {
    digest = `module-${nextModuleKey++}`;
    moduleKeys.set(module, digest);
  }
  return { module, digest };
}

interface CachedParserModule {
  grammar?: ParserGrammar;
  /** The instantiated parser, once one load succeeded. */
  language?: Language;
  /** An asynchronous instantiation still running. */
  loading?: Promise<Language>;
  /** Why instantiating these bytes failed, kept so the same bytes are not linked twice. */
  failure?: { error: unknown };
}

/**
 * The largest module a browser main thread may compile and instantiate
 * synchronously. Chromium throws a `RangeError` from `new WebAssembly.Module`
 * and `new WebAssembly.Instance` above 8 MiB; Firefox and WebKit do not, but
 * there is no way to ask, so every runtime takes the asynchronous path above it.
 */
const SYNC_INSTANTIATE_LIMIT = 8 * 1024 * 1024;

/**
 * A language whose package is resolved and whose parser is instantiated, so
 * making it ready in a runtime is synchronous: compile its queries and create
 * a parser.
 */
/**
 * A language's highlight configuration and the brackets and outline queries
 * that go with it: from `resolved`, or from its package's own queries when
 * `resolved` holds the ones `@lumis-sh/queries` ships and the parser rejects
 * them.
 */
function compileLanguageQueries(
  language: Language,
  QueryCtor: typeof TreeSitterQuery,
  resolved: ResolvedLanguagePackage,
): { config: CompiledHighlightConfig; brackets?: string; outline?: string } {
  const compile = (queries: LanguageQuerySources) => ({
    config: compileHighlightConfig(
      language,
      QueryCtor,
      queries.highlights,
      queries.injections,
      queries.locals,
    ),
    brackets: queries.brackets,
    outline: queries.outline,
  });
  try {
    return compile(resolved);
  } catch (error) {
    if (!resolved.own) throw error;
    return compile(resolved.own);
  }
}

interface PreparedLanguage {
  definition: LanguageDefinition;
  digest: string;
  resolved: ResolvedLanguagePackage;
}

/** The first four bytes of every WebAssembly module: `\0asm`. */
const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];
const EXPORT_SECTION = 7;
const FUNCTION_EXPORT = 0;

/** Reads a WebAssembly binary front to back, and throws rather than read past its end. */
function wasmReader(bytes: Uint8Array) {
  let offset = 0;
  const take = (length: number): Uint8Array => {
    if (offset + length > bytes.length) throw new RangeError("truncated WebAssembly module");
    offset += length;
    return bytes.subarray(offset - length, offset);
  };
  const byte = (): number => take(1)[0]!;
  const u32 = (): number => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const next = byte();
      value += (next & 0x7f) * 2 ** shift;
      if (next < 0x80) return value;
    }
    throw new RangeError("malformed WebAssembly integer");
  };
  return { take, byte, u32, done: () => offset >= bytes.length };
}

/**
 * The functions a WebAssembly module exports, read from its export section.
 *
 * `WebAssembly.Module.exports` needs the module compiled, which would do
 * web-tree-sitter's work a second time, and Chrome refuses a synchronous
 * compile over 8 MB on the main thread, which the largest parsers are.
 *
 * @internal
 */
export function exportedFunctionNames(bytes: Uint8Array): string[] {
  const module = wasmReader(bytes);
  if (!WASM_MAGIC.every((expected) => module.byte() === expected)) {
    throw new TypeError("not a WebAssembly module");
  }
  module.take(4); // The version.
  while (!module.done()) {
    const id = module.byte();
    const section = wasmReader(module.take(module.u32()));
    if (id === EXPORT_SECTION) return functionExports(section);
  }
  return [];
}

function functionExports(section: ReturnType<typeof wasmReader>): string[] {
  const names: string[] = [];
  for (let count = section.u32(); count > 0; count -= 1) {
    const name = decoder.decode(section.take(section.u32()));
    const kind = section.byte();
    section.u32();
    if (kind === FUNCTION_EXPORT) names.push(name);
  }
  return names;
}

/** The functions a parser exports, read without compiling bytes a second time. */
function parserExports(parser: ParserSource): string[] {
  return "module" in parser
    ? WebAssembly.Module.exports(parser.module)
        .filter(({ kind }) => kind === "function")
        .map(({ name }) => name)
    : exportedFunctionNames(parser.bytes);
}

function inspectParserGrammar(parser: ParserSource): ParserGrammar {
  let exports: string[];
  try {
    exports = parserExports(parser);
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }

  const names = exports
    .filter((name) => name.startsWith("tree_sitter_"))
    .map((name) => name.slice("tree_sitter_".length))
    .filter((name) => !name.startsWith("external_scanner_"));
  return names.length === 1
    ? { ok: true, name: names[0]! }
    : { ok: false, detail: `expected one grammar export, got ${names.length}` };
}

async function downloadParserWasm(
  source: string,
  languageId: string,
  packageName: string,
): Promise<Uint8Array> {
  const response = await fetch(source);
  if (!response.ok) {
    throw parserDownloadError(
      `could not download parser WASM for ${languageId}: HTTP ${response.status} ${response.statusText}`,
      source,
      packageName,
    );
  }

  const data = new Uint8Array(await response.arrayBuffer());
  if (!WASM_MAGIC.every((byte, index) => data[index] === byte)) {
    const type = response.headers.get("content-type");
    throw parserDownloadError(
      `the ${languageId} parser at ${source} is not WebAssembly: the server sent ${data.byteLength} bytes${type ? ` of ${type}` : ""}`,
      source,
      packageName,
    );
  }
  return data;
}

function parserDownloadError(message: string, source: string, packageName: string): Error {
  return new Error(
    underViteDeps(source)
      ? `${message}\n  Vite 7 and older pre-bundle ${packageName} away from its parser file: add it to optimizeDeps.exclude, or upgrade to Vite 8`
      : message,
  );
}

// Vite 7 and older pre-bundle a package into `<cacheDir>/deps/` in the dev
// server and leave its `new URL('./x.wasm', import.meta.url)` pointing there,
// where no parser is. Vite 8 rewrites the URL.
function underViteDeps(source: string): boolean {
  try {
    // Relative when a bundler hands one out, as Next.js does.
    return /\/deps\/[^/]+\.wasm$/u.test(new URL(source, globalThis.location?.href).pathname);
  } catch {
    return false;
  }
}

function requireParserGrammar(
  cached: CachedParserModule,
  source: ParserSource,
  parser: WasmRef,
  expected: string,
): void {
  cached.grammar ??= inspectParserGrammar(source);
  if (!cached.grammar.ok) {
    throw new Error(`invalid parser grammar export for '${parser.name}': ${cached.grammar.detail}`);
  }
  if (cached.grammar.name !== expected) {
    throw new Error(
      `invalid parser grammar for '${parser.name}': expected '${expected}', got '${cached.grammar.name}'`,
    );
  }
}

/**
 * Checks parser bytes Lumis downloaded against the digest their package
 * declares. An installed package's parser came through a package manager with
 * its `lumis.json`, and bytes handed over directly are the caller's.
 *
 * @internal
 */
export async function verifyWasm(ref: WasmRef, data: Uint8Array): Promise<Uint8Array> {
  const actual = await sha256Hex(data);
  if (actual !== ref.sha256) {
    throw new Error(
      `Invalid WASM integrity for ${ref.name}@${ref.version}: expected sha256-${ref.sha256}, got sha256-${actual}`,
    );
  }
  return data;
}

function matchesSpecialCapture(name: string, base: string): boolean {
  return name === base;
}

const NON_HIGHLIGHT_CAPTURES = [
  "injection.content",
  "injection.language",
  "local.scope",
  "local.definition",
  "local.definition-value",
  "local.reference",
];

// A helper capture, `@_name` in nvim-treesitter, or one of the captures the
// injection and locals passes own rather than the highlight pass.
function isNonHighlightCapture(name: string): boolean {
  return (
    name.length === 0 ||
    name.startsWith("_") ||
    NON_HIGHLIGHT_CAPTURES.some((special) => matchesSpecialCapture(name, special))
  );
}

function resolveHighlightName(captureName: string): string | undefined {
  const name = captureName.startsWith("@") ? captureName.slice(1) : captureName;

  if (isNonHighlightCapture(name)) return undefined;

  if (HIGHLIGHT_NAMES_SET.has(name)) {
    return name;
  }

  const captureParts = new Set(name.split("."));
  let best: string | undefined;
  let bestLen = 0;

  for (const recognized of HIGHLIGHT_NAMES) {
    const recognizedParts = recognized.split(".");
    if (
      recognizedParts.length > bestLen &&
      recognizedParts.every((part) => captureParts.has(part))
    ) {
      best = recognized;
      bestLen = recognizedParts.length;
    }
  }

  return best;
}

const DECIMAL_OFFSET = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/u;
const BINARY_OFFSET = /^([+-]?)0[bB]([01]+)$/u;
const HEX_OFFSET =
  /^([+-]?)0[xX]([\da-fA-F]+(?:\.[\da-fA-F]*)?|\.[\da-fA-F]+)(?:[pP]([+-]?\d+))?$/u;
const MAX_LUA_EXPONENT = "1048575";

function isLuaExponent(value: string | undefined): boolean {
  if (value === undefined) return true;
  const magnitude = value.replace(/^[+-]/u, "").replace(/^0+/u, "");
  return (
    magnitude.length < MAX_LUA_EXPONENT.length ||
    (magnitude.length === MAX_LUA_EXPONENT.length && magnitude <= MAX_LUA_EXPONENT)
  );
}

function parseBinaryOffset(match: RegExpExecArray): number {
  let value = 0;
  for (const digit of match[2]!) {
    value = value * 2 + Number(digit);
  }
  return match[1] === "-" ? -value : value;
}

const SIGNIFICAND_BITS = 52;
const MINIMUM_SUBNORMAL_EXPONENT = -1074;
const INFINITY_BITS = 0x7ffn << 52n;

function parseHexOffset(match: RegExpExecArray): number {
  const exponent = { value: Number(match[3] ?? 0) };
  const mantissa = parseHexMantissa(match[2]!, exponent);
  const negative = match[1] === "-";

  if (mantissa.significand === 0n) return negative ? -0 : 0;

  const significand = mantissa.inexact ? mantissa.significand | 1n : mantissa.significand;
  const rounded = roundHexSignificand(significand, exponent);
  return hexBitsToFloat(rounded, exponent, negative);
}

// Accumulates the mantissa's hex digits, adjusting `exponent` for the radix
// point and for any digit past the 128 bits the accumulator holds.
function parseHexMantissa(
  mantissa: string,
  exponent: { value: number },
): { significand: bigint; inexact: boolean } {
  let significand = 0n;
  let seenPoint = false;
  let inexact = false;

  for (const character of mantissa) {
    if (character === ".") {
      seenPoint = true;
      continue;
    }

    const digit = BigInt(Number.parseInt(character, 16));
    if (significand >> 124n === 0n) {
      significand = (significand << 4n) | digit;
    } else {
      exponent.value += 4;
      inexact ||= digit !== 0n;
    }
    if (seenPoint) exponent.value -= 4;
  }

  return { significand, inexact };
}

// Rounds the significand to the 53 bits an f64 holds, to nearest and ties to
// even, adjusting `exponent` by the same amount.
function roundHexSignificand(significand: bigint, exponent: { value: number }): bigint {
  let roundBits = significand.toString(2).length - 1 - SIGNIFICAND_BITS;
  if (exponent.value < MINIMUM_SUBNORMAL_EXPONENT - roundBits) {
    roundBits = MINIMUM_SUBNORMAL_EXPONENT - exponent.value;
  }
  exponent.value += roundBits;

  if (roundBits < 0) return significand << BigInt(-roundBits);
  if (roundBits === 0) return significand;

  const shifted = shiftForRounding(significand, roundBits);
  const trailing = Number(shifted & 0b111n);
  return (shifted >> 2n) + BigInt((0b11001000 >> trailing) & 1);
}

// Leaves the three bits rounding needs: the last kept bit, the round bit, and a
// sticky bit standing for everything discarded below them.
function shiftForRounding(significand: bigint, roundBits: number): bigint {
  if (roundBits === 1) return significand << 1n;
  if (roundBits <= 2) return significand;

  const shift = roundBits - 2;
  if (shift >= 128) return 1n;

  const discarded = significand & ((1n << BigInt(shift)) - 1n);
  return (significand >> BigInt(shift)) | BigInt(discarded !== 0n);
}

function hexBitsToFloat(
  significand: bigint,
  exponent: { value: number },
  negative = false,
): number {
  const encodedExponent = BigInt(exponent.value - MINIMUM_SUBNORMAL_EXPONENT) << 52n;
  let bits = significand + encodedExponent;
  if (bits >= INFINITY_BITS) bits = INFINITY_BITS;
  if (negative) bits |= 1n << 63n;

  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

function parseOffsetDelta(input: string): number | undefined {
  const value = input.replace(/^[\t\n\v\f\r ]+/u, "").replace(/[\t\n\v\f\r ]+$/u, "");
  if (value.length === 0) return undefined;

  const binary = BINARY_OFFSET.exec(value);
  const hexadecimal = HEX_OFFSET.exec(value);
  const decimal = DECIMAL_OFFSET.exec(value);
  let parsed = NaN;
  if (binary) {
    parsed = parseBinaryOffset(binary);
  } else if (hexadecimal && isLuaExponent(hexadecimal[3])) {
    parsed = parseHexOffset(hexadecimal);
  } else if (decimal && isLuaExponent(decimal[1])) {
    parsed = Number(value);
  }

  // LuaJIT accepts fractional and non-finite numeric strings, but Neovim's
  // highlighter cannot turn their coordinates into integral extmarks.
  return Number.isSafeInteger(parsed) ? (parsed === 0 ? 0 : parsed) : undefined;
}

export function compileHighlightConfig(
  language: Language,
  QueryCtor: typeof TreeSitterQuery,
  highlightsQuery: string,
  injectionsQuery = "",
  localsQuery = "",
): CompiledHighlightConfig {
  // These inherited patterns can remain open across an entire wrapper element.
  // Restrict match replay to that query family: completed matches do not contain
  // enough information to reproduce captures() ordering for arbitrary queries.
  const replayCapturesFromMatches = highlightsQuery.includes("inherits: html_tags");
  const querySource = `${injectionsQuery}${localsQuery}${highlightsQuery}`;
  const localsQueryOffset = injectionsQuery.length;
  const highlightsQueryOffset = injectionsQuery.length + localsQuery.length;
  const query = new QueryCtor(language, querySource);

  let injectionPatternEnd = 0;
  let localsPatternEnd = 0;
  for (let i = 0; i < query.patternCount(); i += 1) {
    const patternOffset = query.startIndexForPattern(i);
    if (patternOffset < highlightsQueryOffset) {
      localsPatternEnd += 1;
    }
    if (patternOffset < localsQueryOffset) {
      injectionPatternEnd += 1;
    }
  }

  const captureMetadata: Record<string, CaptureMetadata> = {};

  for (const captureName of query.captureNames) {
    captureMetadata[captureName] = {
      highlightScope: resolveHighlightName(captureName),
      isInjectionContent: matchesSpecialCapture(captureName, "injection.content"),
      isInjectionLanguage: matchesSpecialCapture(captureName, "injection.language"),
      isInjectionFilename: matchesSpecialCapture(captureName, "injection.filename"),
      isLocalScope: matchesSpecialCapture(captureName, "local.scope"),
      isLocalDefinition: matchesSpecialCapture(captureName, "local.definition"),
      isLocalDefinitionValue: matchesSpecialCapture(captureName, "local.definition-value"),
      isLocalReference: matchesSpecialCapture(captureName, "local.reference"),
    };
  }

  const nonLocalVariablePatterns = Array.from({ length: query.patternCount() }, (_, index) => {
    const refuted = query.refutedProperties[index] ?? {};
    return Object.prototype.hasOwnProperty.call(refuted, "local");
  });

  /**
   * Neovim reads exactly `pred[3]` through `pred[6]` and never looks further,
   * so an omitted operand is zero and anything after the fourth is untouched —
   * including a non-numeric one. The operands use LuaJIT's numeric-string
   * coercion, narrowed only where an integral Tree-sitter point cannot hold the
   * result.
   */
  function parseOffsetDeltas(deltas: PredicateStep[]): QueryCaptureOffset | undefined {
    const values: [number, number, number, number] = [0, 0, 0, 0];

    for (const [index, delta] of deltas.slice(0, values.length).entries()) {
      let value: number | undefined;
      if (delta.type === "capture") {
        const captureIndex = query.captureIndexForName(delta.name);
        value = captureIndex >= 0 ? captureIndex + 1 : undefined;
      } else {
        value = parseOffsetDelta(delta.value);
      }
      if (value === undefined) return undefined;
      values[index] = value;
    }

    return {
      startRow: values[0],
      startColumn: values[1],
      endRow: values[2],
      endColumn: values[3],
    };
  }

  // Neovim applies `#offset!` to injection ranges *and* highlight ranges, so this
  // collects offsets for every pattern, not just the injection ones. It has to
  // agree with `parse_offset_operands` in `crates/lumis-wasm-runtime`.
  const captureOffsets = Array.from(
    { length: query.patternCount() },
    (_, patternIndex): Record<string, QueryCaptureOffset> | undefined => {
      let offsets: Record<string, QueryCaptureOffset> | undefined;

      for (const predicate of query.predicatesForPattern(patternIndex) ?? []) {
        if (predicate.operator !== "offset!") continue;

        const [captureStep, ...deltas] = predicate.operands;
        if (captureStep?.type !== "capture") continue;

        const parsed = parseOffsetDeltas(deltas);
        if (!parsed) continue;

        offsets ??= {};
        offsets[captureStep.name] = parsed;
      }

      return offsets;
    },
  );

  return {
    query,
    injectionPatternEnd,
    localsPatternEnd,
    replayCapturesFromMatches,
    captureMetadata,
    nonLocalVariablePatterns,
    captureOffsets,
  };
}

export function createLanguagesModule(runtime: RuntimeEnvironment): LanguagesModule {
  let configuredDefaultResolver: WasmResolver = DEFAULT_RESOLVER;
  let configuredLanguagePackageResolver: LanguagePackageResolver =
    DEFAULT_LANGUAGE_PACKAGE_RESOLVER;
  const moduleCache = createSharedRuntimeCache();
  const parserModules = new Map<string, CachedParserModule>();

  // Languages some runtime here prepared from their catalog package's own
  // parser, by every name they answer to. A runtime with no resolver of its own
  // can finish one mid-walk without fetching anything; one with a resolver
  // never reads or writes this, because its caller said where parsers come from.
  const injectable = new Map<string, PreparedLanguage>();

  // A package's manifest can claim any alias, so a borrower sees only the names
  // the catalog gives this language; otherwise a Markdown package claiming
  // `rust` would parse every other highlighter's Rust fences as Markdown.
  function shareInjectable(prepared: PreparedLanguage): void {
    const { id } = prepared.definition;
    const aliases = prepared.definition.aliases.filter(
      (alias) => CATALOG_LANGUAGE_IDS.get(normalizeLanguageName(alias)) === id,
    );
    const shared = { ...prepared, definition: { ...prepared.definition, aliases } };
    for (const name of [id, ...aliases]) {
      injectable.set(normalizeLanguageName(name), shared);
    }
  }

  // One tree-sitter Language per parser digest, shared across every language the
  // parser serves. web-tree-sitter cannot reclaim a failed dynamic-linker load,
  // so retaining the failure keeps identical bad bytes from growing its global
  // store.
  function parserModuleFor(digest: string): CachedParserModule {
    let parserModule = parserModules.get(digest);
    if (!parserModule) {
      parserModule = {};
      parserModules.set(digest, parserModule);
    }
    return parserModule;
  }

  function instantiateParserSync(
    Language: TreeSitterLanguageCtor,
    parserModule: CachedParserModule,
    module: WebAssembly.Module,
  ): Language {
    try {
      parserModule.language = Language.loadSync(module);
      return parserModule.language;
    } catch (error) {
      parserModule.failure = { error };
      throw error;
    }
  }

  async function loadParserLanguage(
    Language: TreeSitterLanguageCtor,
    parser: ParserSource,
    packaged: { wasm: WasmRef; grammarName: string },
  ): Promise<Language> {
    const parserModule = parserModuleFor(parser.digest);
    requireParserGrammar(parserModule, parser, packaged.wasm, packaged.grammarName);
    if (parserModule.language) return parserModule.language;
    if (parserModule.failure) throw parserModule.failure.error;
    if (parserModule.loading) return parserModule.loading;
    if ("module" in parser) {
      return instantiateParserSync(Language, parserModule, parser.module);
    }
    if (parser.bytes.byteLength <= SYNC_INSTANTIATE_LIMIT) {
      return instantiateParserSync(
        Language,
        parserModule,
        new WebAssembly.Module(ownedBuffer(parser.bytes)),
      );
    }

    parserModule.loading = Language.load(parser.bytes).then(
      (language) => {
        parserModule.language = language;
        return language;
      },
      (error: unknown) => {
        parserModule.failure = { error };
        throw error;
      },
    );
    return parserModule.loading;
  }

  class HighlighterRuntime implements RuntimeLike {
    private explicitResolver: WasmResolver | undefined;
    private explicitLanguagePackageResolver: LanguagePackageResolver | undefined;
    private readonly sharedCache: SharedRuntimeCache;
    private readonly loadedLanguages = new Map<string, LoadedLanguage>();
    private readonly aliasMap = new Map<string, string>();
    private readonly languageLoads = new Map<string, Promise<LoadedLanguage>>();
    private readonly bracketCompilers = new WeakMap<
      LoadedLanguage,
      () => CompiledBracketConfig | undefined
    >();
    private readonly outlineCompilers = new WeakMap<
      LoadedLanguage,
      () => CompiledOutlineConfig | undefined
    >();

    constructor(options: HighlighterRuntimeOptions = {}) {
      this.explicitResolver = options.wasmResolver;
      this.explicitLanguagePackageResolver = options.languagePackageResolver;
      this.sharedCache = options.sharedCache ?? moduleCache;

      for (const alias of PLAINTEXT_ALIASES) {
        this.aliasMap.set(normalizeLanguageName(alias), PLAINTEXT_LANG_ID);
      }
    }

    private get resolver(): WasmResolver {
      return this.explicitResolver ?? configuredDefaultResolver;
    }

    private get languagePackageResolver(): LanguagePackageResolver {
      return this.explicitLanguagePackageResolver ?? configuredLanguagePackageResolver;
    }

    /** Whether the caller supplied either resolver, and so said where parsers come from. */
    private get callerResolved(): boolean {
      return (
        this.resolver !== DEFAULT_RESOLVER ||
        this.languagePackageResolver !== DEFAULT_LANGUAGE_PACKAGE_RESOLVER
      );
    }

    private acceptsPackage(packageMetadata: LanguagePackage): boolean {
      return isCompatibleLanguagePackageVersion(packageMetadata.version);
    }

    /**
     * The language package an imported package carries, checked the way one
     * read from disk or a resolver is. It is the package's own, so nothing is
     * resolved.
     */
    private importedPackage(languagePackage: object, packageName: string): LanguagePackage {
      const packageMetadata = parseLanguagePackage(
        encoder.encode(JSON.stringify(languagePackage)),
        packageName,
      );
      if (!this.acceptsPackage(packageMetadata)) throw incompatiblePackageVersion(packageMetadata);
      return packageMetadata;
    }

    /**
     * The manifest an installed `@lumis-sh/wasm-*` package ships, if one is.
     *
     * Resolved through the package's `./lumis.json` export rather than read off
     * its default export: in Node that entry point *is* the parser bytes, so
     * there was never a URL there to derive a path from. The export map is what
     * the package actually publishes the manifest under.
     */
    private async loadInstalledLanguagePackage(
      packageName: string,
    ): Promise<LanguagePackage | undefined> {
      const resolved = await runtime.resolveInstalledManifest?.(packageName);
      if (!resolved) return undefined;
      const bytes = await runtime.readResolvedWasmFromDisk(resolved);
      if (!bytes) return undefined;
      try {
        return parseLanguagePackage(bytes, packageName);
      } catch {
        return undefined;
      }
    }

    private async fetchLanguagePackage(packageName: string): Promise<LanguagePackage> {
      const resolver = this.languagePackageResolver;
      const source = resolver(packageName, LANGUAGE_PACKAGE_VERSION_RANGE);
      const disk = await runtime.readResolvedWasmFromDisk(source);
      if (disk) {
        const packageMetadata = parseLanguagePackage(disk, packageName);
        if (this.acceptsPackage(packageMetadata)) return packageMetadata;
        throw incompatiblePackageVersion(packageMetadata);
      }
      const href = typeof source === "string" ? source : source.href;
      const response = await fetchFromCdns(
        href,
        resolver === DEFAULT_LANGUAGE_PACKAGE_RESOLVER,
      ).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`could not download language package ${packageName}: ${message}`);
      });
      const packageMetadata = parseLanguagePackage(
        new Uint8Array(await response.arrayBuffer()),
        packageName,
      );
      if (!this.acceptsPackage(packageMetadata)) throw incompatiblePackageVersion(packageMetadata);
      return packageMetadata;
    }

    private async resolvePackage(packageName: string): Promise<LanguagePackage> {
      // A caller that supplied its own resolver said where packages come from,
      // which is a declaration in itself, the same reason Elixir's
      // `:parser_dirs` is one. It outranks what is installed and anything
      // cached, as it does in a native walk. That includes what another
      // highlighter resolved, so its answer is not shared either.
      if (this.languagePackageResolver !== DEFAULT_LANGUAGE_PACKAGE_RESOLVER) {
        return this.fetchLanguagePackage(packageName);
      }

      // Every branch below either returns a package this runtime accepts or
      // throws, so what the shared cache holds is already compatible. Rechecking
      // it here would start a second load for the same name and leave two
      // callers of one in-flight request with different results.
      const memory = this.sharedCache.packages.get(packageName);
      if (memory) return memory;
      const inFlight = this.sharedCache.packageLoads.get(packageName);
      if (inFlight) return inFlight;

      const load = (async () => {
        // A Node project loads what it installed. A browser has nothing
        // installed to read, so it loads only packages passed in with
        // `withWasm()`, which never reach this far.
        if (!runtime.resolveInstalledManifest) throw notImported(packageName, packageName);
        const installed = await this.loadInstalledLanguagePackage(packageName);
        if (!installed) throw notDeclared(packageName, packageName);
        if (!this.acceptsPackage(installed)) throw incompatiblePackageVersion(installed);
        return installed;
      })().then((value) => {
        this.sharedCache.packages.set(packageName, value);
        return value;
      });

      return trackLoad(this.sharedCache.packageLoads, packageName, load);
    }

    private async readVerifiedCache(ref: WasmRef, key: string): Promise<Uint8Array | undefined> {
      const fsCached = await runtime.readFsCache(key);
      if (fsCached) {
        try {
          return await verifyWasm(ref, fsCached);
        } catch {
          // Corrupt or stale entries are replaced atomically by the locked writer.
        }
      }
      return undefined;
    }

    /**
     * The parser beside the manifest a project installed, which is what the
     * native addon reads, when that manifest names these bytes. An `import()`
     * from here would resolve from Lumis's own directory, and under pnpm that
     * is not where the project's packages are.
     */
    private async readInstalledParser(ref: WasmRef): Promise<Uint8Array | undefined> {
      const manifest = await runtime.resolveInstalledManifest?.(ref.packageName);
      if (!manifest) return undefined;
      try {
        const installed = await runtime.readResolvedWasmFromDisk(manifest);
        if (
          !installed ||
          parseLanguagePackage(installed, ref.packageName).parser.sha256 !== ref.sha256
        ) {
          return undefined;
        }
        return await runtime.readResolvedWasmFromDisk(new URL(`${ref.name}.wasm`, manifest));
      } catch {
        return undefined;
      }
    }

    private async fetchResolvedWasm(language: string, ref: WasmRef): Promise<Uint8Array> {
      const url = this.resolver(language, ref);
      const diskData = await runtime.readResolvedWasmFromDisk(url);
      if (diskData) return diskData;
      // Keyed on the default resolvers for the same reason the package path is:
      // a caller that supplied either one said where parsers come from, and a
      // remote source of their own must not be refused on this project's behalf.
      if (!this.callerResolved) {
        const what = `${ref.name}@${ref.version}`;
        throw runtime.resolveInstalledManifest
          ? notDeclared(what, ref.packageName)
          : notImported(what, ref.packageName);
      }
      const href = typeof url === "string" ? url : url.href;
      const response = await fetchFromCdns(href, this.resolver === DEFAULT_RESOLVER).catch(
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`could not download parser WASM ${ref.name}@${ref.version}: ${message}`);
        },
      );
      return new Uint8Array(await response.arrayBuffer());
    }

    private async loadWasmBytes(language: string, ref: WasmRef, key: string): Promise<Uint8Array> {
      // Unless the caller supplied a WASM resolver, try the installed parser
      // first. It is already on disk where the package manager put it, so there
      // is nothing to cache and no download to serialize, and a data directory
      // that cannot be written does not matter. A manifest from the caller's
      // own package resolver can name different bytes; then the parser comes
      // from wherever that manifest points.
      if (this.resolver === DEFAULT_RESOLVER) {
        const installed = await this.readInstalledParser(ref);
        if (installed) return installed;
      }

      const fsCached = await this.readVerifiedCache(ref, key);
      if (fsCached) return fsCached;

      return runtime.withFsCacheLock(key, async () => {
        const lockedCache = await this.readVerifiedCache(ref, key);
        if (lockedCache) return lockedCache;

        const data = await verifyWasm(ref, await this.fetchResolvedWasm(language, ref));
        await runtime.writeFsCache(key, data);
        return data;
      });
    }

    // A package reference resolves through the store; anything else is a source
    // the runtime knows how to reach.
    private async readParserWasm(
      resolved: { wasm: NonNullable<LoadLanguageOptions["wasm"]>; definition: { id: string } },
      packaged: WasmRef,
      requestedId: string,
    ): Promise<ParserSource> {
      const { wasm } = resolved;
      if (typeof wasm === "object" && isWasmRef(wasm)) {
        const bytes = await this.resolveParserWasm(resolved.definition.id, wasm);
        return { bytes, digest: wasm.sha256 };
      }
      if (!isRuntimeWasmInput(wasm)) {
        throw new Error(`Unsupported WASM input for language "${requestedId}"`);
      }
      if (!isParserLocation(wasm)) return handedModule(wasm);

      const source = await runtime.resolveWasm(wasm);
      if (source instanceof Uint8Array) return handedParser(source);

      const disk = await runtime.readResolvedWasmFromDisk(source);
      if (disk) return handedParser(disk);

      const downloaded = await downloadParserWasm(
        source,
        resolved.definition.id,
        packaged.packageName,
      );
      return { bytes: await verifyWasm(packaged, downloaded), digest: packaged.sha256 };
    }

    private async resolveImportedLanguage(opts: LoadLanguageOptions): Promise<LoadLanguageOptions> {
      const installed =
        !this.callerResolved &&
        opts.languagePackage !== undefined &&
        opts.packageName !== undefined &&
        LANGUAGE_PACKAGES[normalizeLanguageName(opts.definition.id)] === opts.packageName &&
        Boolean(await runtime.resolveInstalledManifest?.(opts.packageName));

      // Server bundlers can rewrite an imported URL; Node's installed package
      // supplies both the parser and its matching queries, as on the native path.
      return installed ? { definition: opts.definition, packageName: opts.packageName } : opts;
    }

    /**
     * Everything asynchronous about loading a language: its package resolved,
     * its parser read and instantiated. What is left, {@link finishLanguage},
     * is synchronous.
     */
    private async prepareLanguage(input: LoadLanguageOptions): Promise<PreparedLanguage> {
      await this.initParser();
      const opts = await this.resolveImportedLanguage(input);
      const packaged = await this.resolvePackaged(opts);
      const resolved = { ...packaged, ...(opts.wasm === undefined ? {} : { wasm: opts.wasm }) };
      if (!resolved.wasm || resolved.highlights === undefined) {
        throw new Error(`Language package "${opts.packageName}" has no parser or highlights query`);
      }

      const parserWasm = await this.readParserWasm(resolved, packaged.wasm, opts.definition.id);
      const { Language } = await loadTreeSitter();
      await loadParserLanguage(Language, parserWasm, packaged);

      return { definition: packaged.definition, digest: parserWasm.digest, resolved: packaged };
    }

    private async resolvePackaged(opts: LoadLanguageOptions): Promise<ResolvedLanguagePackage> {
      // Queries always come from the package, so a parser can only ever run
      // against the queries it was released and tested with.
      if (!opts.packageName) {
        throw new Error(`Language "${opts.definition.id}" has no packageName`);
      }

      return this.withInstalledQueries(
        opts,
        await this.resolveLanguagePackage(
          opts.definition,
          opts.packageName,
          opts.languagePackage,
          opts.queries,
        ),
      );
    }

    async packagesHaveOutline(opts: LoadLanguageOptions): Promise<boolean> {
      const { outline } = await this.resolvePackaged(await this.resolveImportedLanguage(opts));
      return Boolean(outline);
    }

    /**
     * `resolved` with the queries the installed `@lumis-sh/queries` has for
     * it, when this project installed that package.
     *
     * Only for a language loaded from its installed package. A caller that
     * supplied a resolver or the parser bytes said what to load, and gets that
     * package's own queries. An imported package brought its own entry, which
     * {@link resolveLanguagePackage} already applied.
     */
    private async withInstalledQueries(
      opts: LoadLanguageOptions,
      resolved: ResolvedLanguagePackage,
    ): Promise<ResolvedLanguagePackage> {
      const installed =
        !this.callerResolved && opts.languagePackage === undefined && opts.wasm === undefined;
      return installed && this.isCatalogPackage(resolved)
        ? this.withQueries(resolved, await this.installedQueries(resolved.definition.id))
        : resolved;
    }

    /** Whether `resolved` is the package the catalog names for its language. */
    private isCatalogPackage({ definition, wasm }: ResolvedLanguagePackage): boolean {
      return LANGUAGE_PACKAGES[normalizeLanguageName(definition.id)] === wasm.packageName;
    }

    /**
     * `resolved` highlighting with the entry `queries`, its file in
     * `@lumis-sh/queries`, holds for the grammar revision of this parser.
     * Without one, `resolved` as it is.
     */
    private withQueries(
      resolved: ResolvedLanguagePackage,
      queries: LanguageQueries | undefined,
    ): ResolvedLanguagePackage {
      const entry = queries?.entries.find(
        (candidate) =>
          candidate.revision === resolved.revision && candidate.format <= QUERIES_FORMAT,
      );
      if (!entry) return resolved;

      const { highlights, injections, locals, brackets, outline } = resolved;
      return {
        ...resolved,
        highlights: entry.highlights,
        injections: entry.injections,
        locals: entry.locals,
        brackets: entry.brackets,
        outline: entry.outline,
        own: { highlights, injections, locals, brackets, outline },
      };
    }

    private async installedQueries(id: string): Promise<LanguageQueries | undefined> {
      const manifest = await runtime.resolveInstalledManifest?.(QUERIES_PACKAGE_NAME);
      if (!manifest) return undefined;
      try {
        const data = await runtime.readResolvedWasmFromDisk(
          new URL(`./queries/${id}.json`, manifest),
        );
        return data ? parseLanguageQueries(data, id) : undefined;
      } catch {
        return undefined;
      }
    }

    /**
     * Whether a prepared language is its catalog package's own parser, reached
     * without a caller's resolver, so any runtime that also uses no resolver of
     * its own would have loaded exactly this.
     */
    private isCanonicalParser({ definition, digest, resolved }: PreparedLanguage): boolean {
      return (
        !this.callerResolved &&
        digest === resolved.wasm.sha256 &&
        LANGUAGE_PACKAGES[normalizeLanguageName(definition.id)] === resolved.wasm.packageName
      );
    }

    private finishLanguage(
      prepared: PreparedLanguage,
      { Parser, Query }: typeof import("web-tree-sitter"),
    ): LoadedLanguage {
      const existing = this.loadedLanguages.get(prepared.definition.id);
      if (existing) return existing;

      const language = parserModules.get(prepared.digest)?.language;
      if (!language) throw new Error(`Parser for "${prepared.definition.id}" is not instantiated`);

      const { config, brackets, outline } = compileLanguageQueries(
        language,
        Query,
        prepared.resolved,
      );
      let parser: InstanceType<typeof Parser> | undefined;
      try {
        parser = new Parser();
        parser.setLanguage(language);
      } catch (error) {
        config.query.delete();
        parser?.delete();
        throw error;
      }

      const loaded: LoadedLanguage = {
        kind: "wasm",
        definition: prepared.definition,
        parser,
        language,
        config,
      };
      if (brackets) {
        this.bracketCompilers.set(loaded, () => compileBracketConfig(language, Query, brackets));
      }
      if (outline) {
        this.outlineCompilers.set(loaded, () => compileOutlineConfig(language, Query, outline));
      }

      this.loadedLanguages.set(prepared.definition.id, loaded);
      this.registerLanguage(prepared.definition);
      return loaded;
    }

    private async createLoadedLanguage(input: LoadLanguageOptions): Promise<LoadedLanguage> {
      const prepared = await this.prepareLanguage(input);
      const loaded = this.finishLanguage(prepared, await loadTreeSitter());
      // Shared only once its queries compiled, so a walk elsewhere never retries a broken one.
      if (this.isCanonicalParser(prepared)) shareInjectable(prepared);
      return loaded;
    }

    /**
     * An injected language this runtime has not loaded, made ready inside the
     * walk when another runtime in this realm already prepared its canonical
     * parser. Fetching is the only asynchronous step, so once the bytes are
     * here nothing has to wait.
     */
    loadInjectedLanguage(nameOrAlias: string): LoadedLanguage | undefined {
      if (this.callerResolved || !treeSitterModule) return undefined;
      const prepared = injectable.get(normalizeLanguageName(nameOrAlias));
      if (!prepared) return undefined;
      try {
        return this.finishLanguage(prepared, treeSitterModule);
      } catch {
        return undefined;
      }
    }

    configureWasmResolver(fn: WasmResolver): void {
      this.explicitResolver = fn;
    }

    configureLanguagePackageResolver(fn: LanguagePackageResolver): void {
      this.explicitLanguagePackageResolver = fn;
    }

    async resolveLanguagePackage(
      language: LanguageDefinition,
      packageName: string,
      languagePackage?: object,
      queries?: object,
    ): Promise<ResolvedLanguagePackage> {
      const packageMetadata = languagePackage
        ? this.importedPackage(languagePackage, packageName)
        : await this.resolvePackage(packageName);
      const [id, packaged] = packagedLanguage(language, packageMetadata);
      const resolved: ResolvedLanguagePackage = {
        definition: { id, aliases: packaged.aliases },
        wasm: {
          packageName: packageMetadata.packageName,
          name: packageMetadata.parser.name,
          version: packageMetadata.version,
          sha256: packageMetadata.parser.sha256,
        },
        grammarName: packageMetadata.parser.grammarName,
        revision: packageMetadata.parser.revision,
        highlights: packaged.highlights,
        injections: packaged.injections,
        locals: packaged.locals,
        brackets: packaged.brackets,
        outline: packaged.outline,
      };
      return languagePackage && queries && this.isCatalogPackage(resolved)
        ? this.withQueries(resolved, languageQueriesFrom(queries, id))
        : resolved;
    }

    registerPackageRoot(source: URL): Promise<void> {
      runtime.registerPackageRoot?.(source);
      return Promise.resolve();
    }

    async initParser(): Promise<void> {
      this.sharedCache.parserInit ??= Promise.all([
        loadTreeSitter(),
        runtime.parserInitOptions?.() ?? Promise.resolve(undefined),
      ]).then(
        ([treeSitter, initOptions]: [
          typeof import("web-tree-sitter"),
          Parameters<typeof import("web-tree-sitter").Parser.init>[0],
        ]) => treeSitter.Parser.init(initOptions),
      );
      await this.sharedCache.parserInit;
    }

    registerLanguage(def: LanguageDefinition): void {
      this.aliasMap.set(normalizeLanguageName(def.id), def.id);
      for (const alias of def.aliases) {
        this.aliasMap.set(normalizeLanguageName(alias), def.id);
      }
    }

    resolveLanguageId(nameOrAlias: string): string {
      return this.aliasMap.get(normalizeLanguageName(nameOrAlias)) ?? nameOrAlias;
    }

    getLoadedLanguage(nameOrAlias: string): LoadedLanguage | undefined {
      const id = this.resolveLanguageId(nameOrAlias);
      return this.loadedLanguages.get(id);
    }

    getLoadedLanguageIds(): string[] {
      return [...this.loadedLanguages.keys()];
    }

    async resolveParserWasm(language: string, ref: WasmRef): Promise<Uint8Array> {
      const key = cacheKey(ref);
      const cached = this.sharedCache.wasmBytes.get(key);
      if (cached) return cached;

      const existingLoad = this.sharedCache.wasmLoads.get(key);
      if (existingLoad) {
        return existingLoad;
      }

      const load = this.loadWasmBytes(language, ref, key).then((data) => {
        this.sharedCache.wasmBytes.set(key, data);
        return data;
      });
      return trackLoad(this.sharedCache.wasmLoads, key, load);
    }

    async loadLanguage(opts: LoadLanguageOptions): Promise<LoadedLanguage> {
      if (opts.definition.id === PLAINTEXT_LANG_ID) {
        return this.createPlaintext(opts.definition);
      }
      const existing = this.getLoadedLanguage(opts.definition.id);
      if (existing) return existing;

      const loadKey = normalizeLanguageName(opts.definition.id);
      const inFlight = this.languageLoads.get(loadKey);
      if (inFlight) return inFlight;

      return trackLoad(this.languageLoads, loadKey, this.createLoadedLanguage(opts));
    }

    async loadPlaintext(): Promise<LoadedLanguage> {
      return this.createPlaintext({ id: PLAINTEXT_LANG_ID, aliases: PLAINTEXT_ALIASES });
    }

    private createPlaintext(definition: LanguageDefinition): LoadedLanguage {
      const existing = this.loadedLanguages.get(PLAINTEXT_LANG_ID);
      if (existing) return existing;

      const loaded: LoadedLanguage = { kind: "plaintext", definition };
      this.loadedLanguages.set(PLAINTEXT_LANG_ID, loaded);
      this.registerLanguage(definition);
      return loaded;
    }

    highlightEvents(
      source: string,
      language: LoadedLanguage,
      options: { rainbowBrackets?: boolean; wordDiff?: boolean; budget?: Budget } = {},
      report?: { budget?: BudgetExhausted },
    ): LumisHighlightEvent[] {
      if (language.kind === "plaintext") {
        return [{ type: "source", start: 0, end: encoder.encode(source).byteLength }];
      }
      if (language.kind === "native") {
        throw new Error("Native languages cannot be highlighted by the WebAssembly runtime");
      }
      if (options.rainbowBrackets && !language.brackets) {
        const compile = this.bracketCompilers.get(language);
        if (compile) {
          this.bracketCompilers.delete(language);
          language.brackets = compile();
        }
      }
      const built = buildHighlightEventsWithSourceIndex(source, language, this, options);
      if (report) report.budget = built.budget;
      return built.events;
    }

    outline(source: string, language: LoadedLanguage): Definition[] {
      const id = language.definition.id;
      if (language.kind === "plaintext") throw new OutlineError("no-query", id);
      if (language.kind === "native") {
        throw new Error("Native languages cannot be outlined by the WebAssembly runtime");
      }
      const compile = this.outlineCompilers.get(language);
      if (compile) {
        this.outlineCompilers.delete(language);
        language.outline = compile();
      }
      if (!language.outline) throw new OutlineError("no-query", id);
      return outlineWithin(source, language, language.outline);
    }
  }

  const defaultRuntime = new HighlighterRuntime();

  return {
    createRuntime(options = {}) {
      return new HighlighterRuntime(options);
    },
    configureWasmResolver(fn) {
      configuredDefaultResolver = fn;
      defaultRuntime.configureWasmResolver(fn);
    },
    configureLanguagePackageResolver(fn) {
      configuredLanguagePackageResolver = fn;
      defaultRuntime.configureLanguagePackageResolver(fn);
    },
    initParser() {
      return defaultRuntime.initParser();
    },
    registerLanguage(def) {
      defaultRuntime.registerLanguage(def);
    },
    resolveLanguageId(nameOrAlias) {
      return defaultRuntime.resolveLanguageId(nameOrAlias);
    },
    loadLanguage(opts) {
      return defaultRuntime.loadLanguage(opts);
    },
    resolveLanguagePackage(language, packageName, manifest) {
      return defaultRuntime.resolveLanguagePackage(language, packageName, manifest);
    },
    resolveParserWasm(language, wasm) {
      return defaultRuntime.resolveParserWasm(language, wasm);
    },
    loadPlaintext() {
      return defaultRuntime.loadPlaintext();
    },
    getLoadedLanguage(nameOrAlias) {
      return defaultRuntime.getLoadedLanguage(nameOrAlias);
    },
    getLoadedLanguageIds() {
      return defaultRuntime.getLoadedLanguageIds();
    },
    availableLanguages() {
      return LANGUAGES.map((language) => cloneLanguageInfo(language));
    },
    getDefaultRuntime() {
      return defaultRuntime;
    },
  };
}
