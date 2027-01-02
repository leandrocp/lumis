# Architecture

<!-- markdownlint-disable MD013 -->

```text
+------------------+ +---------------+ +------------------+
| languages.toml   | | themes/*.json | | queries/**/*.scm |
| parser metadata  | | theme data    | | highlight rules  |
+--------+---------+ +-------+-------+ +---------+--------+
         |                   |                   |
         v                   v                   v
+--------------------------------------------------------------+
| mise.toml + benchmarks/mise.toml + crates/dev                |
| setup / lint / test / docs / codegen / packaging / benchmark |
+-------+-------------------+-------------------+--------------+
        |                   |                   |
        v                   v                   v
+--------------------+ +--------------+ +--------------------+
| processed queries  | | css/*.css    | | tree-sitter-*.wasm |
| generated queries  | | linked HTML  | | parser binaries    |
+---------+----------+ +------+-------+ +----------+---------+
          |                   |                    |
          |                   |                    |
          v                   |                    v
+-------------------------+   |     +---------------------------+
| generated runtime data  |   |     | language packages         |
| JS language handles +   |   |     | parser + queries +        |
| shared Rust catalog     |   |     | integrity metadata        |
+------------+------------+   |     +---------------------------+
+------------+------------+   |                    |
             |                |                    |
             +----------------+--------------------+
                                  |
                                  v
+--------------------------------------------------------------+
| lumis-core (Rust crate)                                      |
| language detection + theme/style logic + formatter behavior  |
+-----------------------------+--------------------------------+
                              |
                              v
+--------------------------+   +---------------------------------------------------+
| lumis (Rust crate)       |   | lumis-wasm-runtime                                |
| native parser features   |   | resolve + verify + cache + one-pass highlighting  |
+--------------------------+   +----+-------------------+----------------------+---+
                                    |                   |                      |
                                    v                   v                      v
                            +--------------+   +----------------+   +--------------------+
                            | lumis-cli    |   | elixir/lumis   |   | lumis-js-native    |
                            | Rust binary  |   | Rustler NIF    |   | Node napi addon    |
                            +------+-------+   +--------+-------+   +---------+----------+
                                   |                    |                     |
                                   |                    |                     v
                                   |                    |          +------------------------+
                                   |                    |          | javascript/lumis (npm) |
                                   |                    |          | addon on Node,         |
                                   |                    |          | web-tree-sitter in the |
                                   |                    |          | browser                |
                                   |                    |          +-----------+------------+
                                   |                    |                      |
                                   +--------------------+----------------------+
                                                            |
                                                            v
                                                 +---------------------------+
                                                 | website / docs / examples|
                                                 +---------------------------+
```

## JavaScript integrations

`@lumis-sh/rehype-lumis`, `@lumis-sh/markdown-it-lumis`, `@lumis-sh/react`, and
`@lumis-sh/vite` require `@lumis-sh/lumis` as a peer dependency and keep it as a
development dependency for builds and tests. The application supplies the Lumis
installation its integrations use. Built-in formatter identity lives in a
module-local registry; a second copy cannot recognize the application's
formatters when rehype or markdown-it adds code-block attributes. Vite uses
rehype for that step.

`@lumis-sh/diffs` takes the same peer dependency. It is private and unreleased:
it has no row in `mise run release-packages` and no CI job, so
`pnpm --filter @lumis-sh/diffs run check` is its only gate.

The runnable examples remain standalone npm projects, outside the pnpm
workspace. They declare their parser packages explicitly. `test-examples`
uses npm to install isolated copies against packed workspace libraries and the
local native addon, then builds or renders each project. Example npm lockfiles
are untracked; CI checks fresh resolutions, not a separate pnpm installation path.
The same runner creates or refreshes the checked-in HTML through `examples-regen`.
Npm release preparation updates example dependency ranges to the released version.

## HTML line contract

HTML formatters render content-only `span.l-line` elements, separated by LF text
nodes. A final source newline terminates its line instead of creating an extra
line element. The per-line HTML helpers follow the same content-only contract;
custom formatters join wrapped lines explicitly. Terminal and BBCode keep their
source terminators; every formatter reads the same line-decoration event stream.

`lumis-core` owns HTML rendering and the generated theme layout. The JavaScript
port is pinned by `fixtures/formatter-helpers.json` and the conformance corpus;
Elixir uses the same helpers through its NIF. Theme CSS, inline styles and the
browser layout tests move with the markup. `fixtures/theme-css-options.json`
pins CSS builder options and output across Rust, JavaScript, Elixir, and the CLI.
Generated CSS includes layout by default; callers can disable it while prebuilt
stylesheets keep it. The layout rules are documented in
[CSS theme files](docs/content/themes/css-files.mdx#line-layout) and the line
helpers in [custom formatters](docs/content/formatters/custom.mdx).

## Automatic terminal theme choice

Automatic terminal theme choice lives in `lumis-core::themes::closest`.
The CLI gathers background, foreground and ANSI accent colors in one terminal
exchange and passes those observations to the core. The selection rule is
pinned by `fixtures/theme-choice-cases.json`; it does not depend on terminal I/O.
Elixir calls the same function through its NIF. JavaScript exposes a synchronous
`closest` through `@lumis-sh/lumis/themes`, using the normalized theme catalog
and a port checked against the same cases and monochrome exclusions. That
entry point has no native-addon dependency and works in browsers.

## Elixir options

`lumis_core::elixir`, behind the optional `rustler` feature, owns the BEAM
types shared by `lumis_nif` and `mdex_native`. Lumis keeps its existing
NimbleOptions validation, `rust_options!/1` conversion and derived NIF
decoders. Its wire format and formatter helper APIs do not change.

`ExLumisOptions::from_term` also reads options as callers write them, such as
`[formatter: {:html_inline, theme: "dracula", highlight_lines: %{lines: [2..4]}}]`.
mdex_native uses this entry point without installing `:lumis`. It accepts
keyword lists, maps, deprecated options and the encoded fields older MDEx
versions pass. Resolved themes and line-range structs decode directly; no
Elixir reverse conversion or second theme lookup is needed.

The raw decoder permits repeated keys and nil optional fields. Invalid
options raise `ArgumentError` naming the option and suggesting close matches.
Error messages summarize containers and large binaries without traversing or
copying them. mdex_native's integration fixtures compare raw and converted
options through rendering, including modified custom themes.

## Website rendering

`website/` builds static HTML for the home, comparison, and showcase pages.
Vite loads `src/entry-server.ts` during the build and inserts the existing
section renderers' output into each HTML entry. Browser entry points attach
interactions to that markup. Content changes therefore reach both plain HTTP
clients and browsers from the same source.

## Performance benchmark lane

`benchmarks/` is an intentionally non-published comparison layer over the public Rust, JavaScript, and CLI surfaces.

```text
benchmarks/fixtures + deterministic generator
                    |
                    v
       identical small and large Rust inputs
       +----------+----------+----------+
       |          |          |          |
       v          v          v          v
 Rust/Criterion JS/Mitata Elixir/Benchee CLI/Hyperfine
 Lumis/syntect  Lumis/Shiki     Lumis     Lumis/bat
       |          |          |          |
       +----------+----------+----------+
                         |
                         v
 target/benchmarks/runs/current/ raw reports + package sizes + metadata
                         |
                         v
                 benchmarks/README.md
```

The Rust benchmark package is its own Cargo workspace so syntect and Criterion do not enter normal production workspace builds. The private JavaScript benchmark package joins the pnpm workspace so it can consume locally built Lumis packages while keeping Shiki and Mitata out of published manifests.

Fixture generation, optimized artifact builds, timed execution, memory sampling, cache preparation, and reporting are separate mise tasks. `benchmarks/mise.toml` pins the benchmark toolchain, models task dependencies and incremental sources/outputs, and owns shared paths. Root `mise run bench-*` tasks delegate to that benchmark configuration. The root `mise.toml` pins only the Tree-sitter CLI series, which `dev wasm-needed` reads so the published `lumis.treeSitter` metadata and the CLI that built a parser cannot drift apart; `mise.lock` locks it for every platform CI runs on. Language runtimes stay unpinned at the root so local commands use the developer's own toolchains. Timed families execute serially. Parser assets are prepared and verified before timing so network variability never enters benchmark results.

CI uses `jdx/mise-action` with the same benchmark config. Every pull request runs one observational, non-gating stable suite covering Rust, JavaScript, CLI, Elixir, package size, and memory. It appends available benchmark tables to the GitHub Actions job summary and retains raw report artifacts for seven days.

## Dynamic language packages

`languages.toml` is the repository source of truth. Generated runtime catalogs
contain stable language IDs, aliases, and npm package names plus one
Tree-sitter-compatible npm range for the whole catalog. `crates/dev` derives
that range from the Tree-sitter series in `mise.toml` and generates the
checked-in Rust catalog data, which `lumis-wasm-runtime` expands through a
declarative macro. JavaScript generates the same range from the same source.
There is no independently maintained version per language.

Each `@lumis-sh/wasm-*` release is the independently versioned, atomic unit
containing:

- one parser WASM
- every Lumis language backed by that parser
- the matching highlight, injection, locals, and bracket queries
- parser SHA-256, grammar name, and package version

During staging, `crates/dev` serializes those inputs into `lumis.json`. The
manifest is published inside the language package and is not checked in.

What those packages cost runs the other way. `parser-sizes.json` is checked in
and measured *from* the published packages by `mise run wasm-sizes`: the
tarball, the unpacked `.wasm`, and the memory the parser reserves in the shared
Tree-sitter WASM store, read from its `dylink.0` section. The language catalog
is generated in a checkout with no network and no built WASM, so the numbers
cannot be measured where they are rendered.

Changing a parser publishes only that language package, and changing one of
its queries publishes only [the queries package](#the-queries-package). Neither
requires a JavaScript, CLI, Rust, or Elixir runtime release unless the
language-package format or supported Tree-sitter ABI series changes.

### The queries package

A query update rarely needs a new parser: the `.wasm` is byte-identical and only
the text in `lumis.json` moves. `@lumis-sh/queries` on npm and `lumis_queries`
on Hex hold that text on its own, one `<language>.json` per language, so one
package can carry a query update for every language. The npm package holds each
entry a second time as `queries/<language>.js`, the module a parser package
imports. `mise run
wasm-queries-stage` writes both from `queries/processed`. They release through
one release pull request, which collects every query change merged since the
last release. `wasm-release.yml` publishes from its tag, after checking each
changed language against the parser npm publishes for its pinned grammar
revision. A query change gives its parser package no new version: the
copy of the queries inside a parser package is the one it was published with,
and moves the next time that parser is published for another reason.

A language's file holds up to two entries, and each records the grammar
revision it was compiled against: the one `languages.toml` pins, and the last
entry the package published for the revision before it. When a runtime loads a
language it looks for the entry whose revision is `parser.revision` in the
installed parser's `lumis.json`:

```text
installed parser package          queries package file
parser.revision = R               an entry with revision = R   -> that entry's queries
parser.revision = R               entries for S and T only     -> the parser package's own
no file, or no queries package                                 -> the parser package's own
entry at R, parser rejects it                                  -> the parser package's own
entry at R, in a format the runtime does not read              -> the parser package's own
```

The second entry is for a project that updates the queries package before a
parser. A parser package's own queries date from the day it was published, and
query updates for its grammar kept arriving in the queries package after that.
With one entry per language, the update that moved the grammar would send that
project back to the parser package's older text. With two, a parser one
revision behind keeps the newest queries written for it. `dev stage-queries
--published <dir>` builds the file from the last released package: the entry
that package holds for another revision than the current one becomes the
previous entry, and anything older is dropped, so the package stays under twice
the size of one entry per language.

A parser the file has no entry for keeps the queries it was published with, and
a query that names a node its parser lacks is never the reason a language fails
to load. The brackets query is outside that check, as
it is for a parser package: it compiles when rainbow brackets are first asked
for, and one the parser rejects means no rainbow brackets for that language. The revision is compared, never the version:
a grammar can move to another repository and keep its version number.

An entry carries a `format` number, 1 when absent, and a runtime skips an entry
above the one it reads (`QUERIES_FORMAT`). Every runtime released since the
package was first published reads it, and a query can rely on highlighting
behavior only newer ones have. Such a query still compiles on the older ones,
because a predicate a runtime does not know is ignored, so the compile check
above cannot catch it. `dev stage-queries` writes the format of the runtime in
the same checkout: a change that makes queries depend on new runtime behavior
raises `QUERIES_FORMAT` in Rust and in `packages/javascript/lumis`, and older
runtimes then stay on their parser packages' own queries.

`dev stage-queries --published <dir>` fails when the directory holds no file of
a current language, which is what the package root or a wrong path looks like.
A language the released package has and `languages.toml` no longer does keeps
the file it was released with.

An entry applies whichever comment parser is loaded beside it, though
`lumis-build` derives the `#match?` filter on its `comment` injections from the
comment language's highlights query. Holding the injections back until the two
match would withhold every other injection the entry changed, from any project
whose comment parser is older or not downloaded yet. A mismatch costs less: when
the comment query colors something new, that text stays plain where only one of
the two is current. Queries packages up to 0.26.5 name the comment revision in a
`requires` field, which runtimes released before this rule changed still check.

`LanguageStore::queries` and `Runtime` implement this once for the CLI and the
Elixir NIF. The Node addon finds `@lumis-sh/queries` through JavaScript, as it
finds parsers, and applies the same `LanguageQueries::for_parser`. The
`web-tree-sitter` runtime in Node ports the rule, and
`packages/javascript/lumis/test/queries-package.test.ts` runs the same
expectations on both. A language loaded through a caller's resolver, or with
caller-supplied parser bytes and no parser package beside them, keeps its
package's own queries.

A browser reads no installed package, so a language's file has to arrive the
way the parser does, through an import. Each `@lumis-sh/wasm-*` package depends on
`@lumis-sh/queries` by range and its entry module says so:

```js
import cssQueries from "@lumis-sh/queries/css"
import { languagePackage } from './language-package.js'

export const css = { id: "css", /* ... */ languagePackage, queries: cssQueries }
```

A bundler follows that line, so a page gets the file of the
`@lumis-sh/queries` version its project resolved: a query release reaches it at
the next install or build, with the parser package untouched. A CDN that
rewrites imports follows it too, and differs in when: esm.sh keeps the `^`
range in the rewritten import, so a query release reaches the page at its next
load, while jsDelivr's `+esm` build of a parser version can keep the queries
version it resolved when it first built that parser version, and then a query
release reaches the page only when the parser version it loads changes. A page
that loads `index.js` as a plain file, with nothing rewriting imports, needs an
import map entry for `@lumis-sh/queries/`, or the module does not load. A
bundle holds the files of the parser packages it imports and no others, which
`mise run wasm-check-bundler` checks on a Vite build. The language keeps the
queries in `languagePackage` beside the file, and the loader applies the table
above to the two, so a queries package ahead of or behind the parser changes
nothing.

| Runtime | Where it reads the queries package |
| --- | --- |
| CLI | `LUMIS_DATA_DIR/queries`, downloaded beside each parser package or staged there by a build step |
| Elixir | `priv/queries` of `lumis_queries`, which Hex `lumis` depends on |
| JavaScript on Node | `queries/` of `@lumis-sh/queries` in `node_modules` |
| JavaScript in a browser, a Worker or a bundle | the entry each imported parser package imports |
| Rust `lumis` crate, Java | not read: their queries are compiled in |

Node, Elixir and browsers never ask a CDN: they read the manifest and parser
from the package a project installed or an application imported, and check it
against the compatible range. The CLI asks npm CDNs to resolve the range,
validates the exact version returned in the package metadata, then loads the
exact parser that metadata identifies. Whenever it downloads a package's
`lumis.json`, it also asks the CDN for
`@lumis-sh/queries@<range>/queries/<language>.json` for each language the
package ships and writes it to `queries/`. That is the only moment it asks: a
parser already in the store loads with the file the store holds, and
`lumis languages download --force` resolves both again. A file the CDN cannot
serve costs nothing but the request, and the language loads with its package's
own queries.

```text
stable language catalog + compatible range
         |
         v
store metadata (exact lock) -> CDN range resolution
         |
         v
store parser (verified) -> exact-version CDN parser
         |
         +-> persistent Wasmtime compiled cache
```

### Outline queries

`queries/outline/<language>/outline.scm` says which syntax nodes are named
definitions, for `outline`. Lumis writes these queries itself. The grammars'
`tags.scm`, nvim-treesitter's `locals.scm` and aerial.nvim's `aerial.scm` each
miss definitions or the class around them, so none of them is fetched. The
captures are those of `tags.scm`, `@definition.<kind>`, `@name` and `@doc`, and
`@container`. Here `@doc` marks a node by itself. Whether it is directly above a
definition depends on lines, which a query cannot compare, so the engine decides
that.

They are built as bracket queries are: `dev preprocess-queries` writes
`queries/processed/<language>/outline.scm`, and `crates/lumis/build.rs` compiles
it in. Two things differ. There is no default query, because a guessed outline
names the wrong function, and a language without a file makes `outline` fail
with `OutlineError::NoQuery`. The compiled query is also shared by every thread,
because compiling it takes longer than outlining most files.

`lumis_wasm_runtime::outline` runs the query over a tree and owns the result
types. `Runtime::outline` calls it for the runtimes that load parsers at run
time, which are the Node addon and the Elixir NIF. The `web-tree-sitter` runtime
ports it in `packages/javascript/lumis/src/outline.ts`, and
`fixtures/outline.json` pins the two together. They can still differ on a source
with syntax errors, because `web-tree-sitter` parses UTF-16 and Tree-sitter's
error recovery then builds another tree than it does from UTF-8. Java calls the
`lumis` crate's `outline` through an export of its WebAssembly module.

Those runtimes read the query from an optional `outline` field beside
`brackets` in `PackagedLanguage` and `QueriesEntry`:

- An installed project gets it by updating Lumis and the queries package, with
  no new parser, because an entry applies to any parser of its grammar revision.
- Released runtimes ignore the field, so `QUERIES_FORMAT` stays as it is.
- `definitionHash` covers the field only when it is present, so a language
  without an outline query keeps the hash it was published under.
- An entry without the field means no outline query, never an empty outline.
- A query the parser rejects counts as none.
- A capture the runtime does not know is ignored, so a runtime older than its
  queries leaves out what that capture reports and the rest is right.
- A query can name a kind the runtime does not know, because the queries package
  is released on its own. The definition is still listed, with the kind
  `unknown`, so paths stay right on a runtime older than its queries. The
  `lumis` crate compiles its queries in and refuses such a kind.

### One rule, three declarations

Every runtime has a set of languages it can use, and renders anything outside it
plain. That rule is the same everywhere; what differs is how the set is
declared, and a runtime gets exactly one of these:

| Runtime | Declares its set in | How parsers arrive |
| --- | --- | --- |
| Rust `lumis` crate | `Cargo.toml` features | linked statically: 75 crates.io parsers, 48 vendored sources |
| JavaScript on Node | `package.json` | `@lumis-sh/wasm-*` in `node_modules` |
| JavaScript in a browser | the packages it imports | `@lumis-sh/wasm-*` in the bundle, each exporting its language |
| Elixir, any future FFI binding | `mix.exs` dependencies | `lumis_wasm_*` in each dependency's `priv/parsers` |
| Java | nothing — every language is linked in | linked statically into one WebAssembly module, which the build compiles to JVM bytecode |
| The CLI | nothing — it declares no set | fetched on demand into its own store |

The Rust crate depends on `lumis-wasm-runtime` with `default-features = false`,
so it has no wasmtime and no HTTP client: a language that was not compiled in
does not exist, and there is nothing to fetch. That is the boundary talking, the
same way the NIF boundary shapes Elixir's formatter signatures. It is not a
divergence to paper over.

Elixir declares in `mix.exs` and pins in `mix.lock`, the files it already has. A
parser package is an ordinary OTP application whose `priv/parsers` holds the
manifest and the WASM it describes, so a release carries it like any
dependency's assets and nothing is fetched at runtime. `config :lumis,
:parser_dirs` names directories directly for a project that vendors them
instead.

The CLI is the one row with no declaration, and that is deliberate rather than a
gap: see below. A JavaScript caller can still fetch at run time by configuring a
resolver, which is a declaration of its own.

Nobody gets two declarations. A JavaScript project that installs its parsers
does not also write a lock; `package.json` already is one.

**The CLI is its own runtime, and declares nothing.** It is a viewer and a store
filler: `lumis highlight` and `lumis dump` resolve freely, and `lumis languages
download` fills the store. Reading a project's dependencies would make a
highlighter behave differently depending on the directory it ran in, which is
worse than one that does not.

### Highlighting loads what a document needs, in one pass

Highlighting a document resolves, downloads, verifies and loads whatever it
turns out to name. A Markdown file with a fenced Rust block highlights that
block, without Rust having been mentioned anywhere in the calling code. Nothing
is configured, nothing is enumerated.

The three runtimes used to disagree here — the CLI and JavaScript skipped an
unloaded injection while Elixir fetched it and re-highlighted — so the same
input produced different output per runtime. What removed the disagreement was
making one implementation serve all three, not making the rule stricter.

**One pass, not two.** `Runtime::highlight` hands Tree-sitter a callback for
injected languages, and that callback loads. So the walk descends into the
language it just fetched and finds whatever *that* language injects, however
deep the nesting goes. The alternatives were both worse: highlighting twice
throws away the first pass, and a separate discovery pass has to re-run the
injections query per nesting level, which measured at 32% of a full pass and
still cannot see past the layers it has already loaded.

Configured JavaScript language-package and WASM resolvers are part of that Node
path too. A language first named by an injection is resolved and loaded before
the walk descends into it. The native walk can synchronously read local paths
and `file:`, `data:`, `http:`, and `https:` URLs returned by those resolvers.
JavaScript-owned resources such as `blob:` URLs have to be resolved by
`loadLanguage` before the walk because Rust cannot access JavaScript's blob
registry.

Ordinary Node highlighters share one `Runtime`, so loading Markdown forty times
does not create forty Tree-sitter Wasm stores. A highlighter is promoted to its
own runtime only when it accepts caller-selected parser bytes, a different
package, or resolver callbacks. Definitions use a content-derived internal id,
and catalog roots or canonical installed packages loaded before promotion are
replayed into the private runtime. The Wasmtime engine and persistent caches
remain shared.

That private store is the lifetime boundary. Tree-sitter exposes no operation
that reclaims one language from a Wasm store, and loading another module advances
the store's memory allocation monotonically. Removing an id from Lumis's catalog
therefore does not free its parser. Dropping the whole private runtime does, so
caller-resolved definitions are isolated between highlighters and reclaimed when
their highlighter and any in-flight formatting task are gone.

Queries are not part of that surface. A parser package carries the queries
written against it, and [the queries package](#the-queries-package) replaces
them only for the grammar revision they were compiled against, so a caller
names a package and, at most, where its parser bytes come from. Supplying queries directly is a planned
cross-runtime capability; it existed in JavaScript alone and was removed rather
than shipped half-designed.

Parser modules are retained before query compilation. Rust keys both successful
and failed store loads by the declared grammar and the SHA-256 of the actual
bytes; `web-tree-sitter` retains the instantiated language, or the failure, by
byte digest within its JavaScript realm. An invalid query can therefore be
corrected without loading the parser again, while repeating the same parser-load
failure cannot grow Tree-sitter's store. Fetch, resolver and integrity failures
happen before this cache and remain retryable. Package-backed loads also inspect
the module's single `tree_sitter_*` function export and require it to match
`parser.grammarName`, so native and browser runtimes interpret the same package
metadata identically.

**A failure costs one block.** A thousand-line document with ten languages must
not fail because one fenced block names something unpublished. An injected
language that cannot be fetched leaves its content plain and the walk carries
on. Only the root language failing is an error the caller sees.

Preloading follows the same rule: naming a list or a bundle loads everything in
it and reports which names failed, rather than stopping at the first. One
unpublished parser must not cost the rest.

**A cold parser is expensive; a warm one is not.** It costs a download and then
a Wasmtime compile, and the compile is the larger half: seven parsers already on
disk take about 8 s to compile against 1.3 s once `compiled/` holds their
compiled forms. Registering an already-compiled parser is 3-15 ms, and about
0.3 ms after. That is why loading in the request path is fine once the store is
warm, and why `load` still exists: to move both costs off a user's first
request, not to gate anything.

Once a parser is warm, most of what remains is compiling its queries, and Tree-sitter
spends nearly all of that analysing the grammar's parse table. That work is
independent per language, so `Runtime::load_languages` and
`Runtime::load_named_languages` add parser modules to the shared store one at a
time, which a `WasmStore` requires, then compile the queries of the whole batch in
parallel outside the store's lock. Each host loads through these entry points when
it already holds a list: `createHighlighter`'s initial languages in Node, through an
async addon task off the JavaScript thread, and `Lumis.Languages.load/1` with a
list in Elixir. A language an injection names still loads by itself, during the
walk that found it.

In Elixir it is cheaper still, because loading is global to the VM. One
`Runtime` lives in the NIF, so the first process to need a language pays, and
every process after it does not.

Browsers are the exception, and only half of loading is the problem. Resolving
a package and fetching a parser are asynchronous, so a walk cannot do them.
Instantiating a parser whose bytes are already in memory is synchronous: a
`WebAssembly.Module` handed to `Language.loadSync` is ready in a few
milliseconds. So loading a `web-tree-sitter` language is split in two. The
asynchronous half resolves the package, reads the parser and instantiates it;
the synchronous half compiles the queries and creates a parser for one runtime.
A language whose first half some runtime on the page already finished, from its
catalog package's own parser and with no caller resolver involved, is
registered for the whole realm, and a walk in any other runtime without a
resolver of its own runs the second half when an injection names it. As in
Rust, that time is given back to the render's budget. A runtime with a
resolver never borrows, because its caller said where parsers come from.

That leaves one real limit: a language nothing on the page has loaded still has
to be loaded before the document mentioning it. And Chromium refuses a
synchronous compile or instantiation over 8 MiB on the main thread (Firefox and
WebKit do not, but there is no way to ask), so a parser above that size, such as
F# or SystemVerilog, always takes `Language.load`. Node runs the native
addon specifically so it inherits none of this, and falls back to
`web-tree-sitter` only where no addon is built.

The npm build bundles the browser entry separately from the Node entry.
`tsup.browser.config.ts` resolves `process` and `globalThis.process` to
`undefined`, removing Tree-sitter's Node branches before a CDN can inject a
Node-compatible process polyfill. The Node bundle keeps those branches for its
Wasm fallback. Both builds finish before the bundle patch and declaration check
run.

Cloudflare Workers and Vercel's Edge runtime refuse to compile WebAssembly at
run time; only a `.wasm` import, which their build step compiles at deploy time,
yields a module. So the browser build has two more entries, selected by export
condition: `index.workerd` for `workerd`, which imports `web-tree-sitter.wasm`,
and `index.edge` for `edge-light`, which imports it as `web-tree-sitter.wasm?module`,
Next.js's spelling. The file is copied into `dist/`, and both boot Tree-sitter
through Emscripten's `instantiateWasm` hook instead of from the embedded bytes.
Each `@lumis-sh/wasm-*` package has matching `index.workerd.js` and
`index.edge.js` entries that import its parser the same way, and a
`WebAssembly.Module` handed over as a parser is loaded with `Language.loadSync`
as it is. Such a module has no bytes to hash, so it is keyed by identity and
never shared as its package's published parser. `next start` compiles those
imports in another realm, so the bundle patch replaces web-tree-sitter's
`instanceof WebAssembly.Module` checks with a tag check, as Lumis does. Deno,
and so Supabase Edge Functions, compiles bytes like Node and needs none of
this.

The resolver itself follows the same ownership boundary. The CLI and Elixir call
`lumis-wasm-runtime::LanguageStore`, so compatible version checks, exact
manifest caching, integrity verification, and refresh semantics are one Rust
implementation. The Node addon loads only the `@lumis-sh/wasm-*` packages the
project installed: JavaScript resolves each one's `lumis.json` through Node's
module resolution, which Rust cannot follow, and the addon parses and validates
them with the same `LanguagePackage` code. Lumis checks parser bytes against the
manifest's SHA-256 only where it downloads them, through the CLI or a resolver,
and when it reads them back from its own cache; npm and Hex already verify what
they install. The browser cannot call Rust, so its small
TypeScript adapter checks an imported package's manifest against the same
generated range with npm's `semver` package. The
portable Node fallback uses that browser implementation. Cross-runtime package
fixtures pin both implementations to the same manifest contract.

Node discovers packages from imported languages and bundles, then from the
working directory. A language's file URL locates its package; a generated
bundle carries its module URL under `Symbol.for("@lumis-sh/package-url")` so
its language entries remain enumerable on their own. Discovery follows each
package's parser dependencies, including pnpm's separate dependency locations.
New roots extend the process-wide installed set and refresh the addon before
highlighting. Already discovered package versions keep their identity.

Everything a runtime persists lives under one directory, named by
`LUMIS_DATA_DIR`: `parsers/` for language packages and parser WASM, `queries/`
for queries package files, `themes/` for the CLI's custom themes,
`compiled/` for Wasmtime's module cache. Only the
CLI reads `parsers/`, whether the files were downloaded or staged there by a
build step; Elixir and Node load the parser packages a project installed, and
share `compiled/` with the CLI. Browsers keep parsers a configured resolver fetched in CacheStorage instead, having no filesystem. Parser
cache keys contain the parser name, package version, and digest, so upgrades do
not overwrite older verified assets. A compatible package already in the
directory is an exact lock and is never revalidated during highlighting; a
request therefore never waits on the network for something already on disk.
`lumis languages download --force` explicitly resolves the range again, fetches
and verifies the exact parser it names, then replaces the cached manifest. A
failed refresh therefore leaves the previous manifest and parser usable. Staging the directory makes deployments reproducible, while a new
or explicitly refreshed cache adopts new compatible language releases without a
runtime release.

The range is the Tree-sitter ABI boundary, currently `0.26`, not a Lumis release
train. npm and the CDN already implement SemVer selection, redirects, mirrors,
and package publication; Lumis supplies the range and validates the returned
manifest rather than recreating those package-manager responsibilities. Moving
to a new Tree-sitter minor series changes the range and legitimately requires a
runtime release. Publishing `@lumis-sh/wasm-rust@0.26.x` does not.

### Highlighting some lines

`lines` limits a highlight to some lines and gives them the colors they have in
the whole file. The parse is still of the whole file, and what is limited is the
query. A query limited to a byte range is not enough by itself: a reference takes
its color from the definition it resolves to, which can be anywhere above it. So
each layer runs two queries. Every pattern runs over the lines, and the patterns
of `locals.scm` that open a scope or define a name run over everything before the
end of the last line. The first query also covers the start of each node that
reaches into the lines from above, such as a multi-line string. The color of a
definition outside the lines is looked up when a reference first resolves to it.

Many small queries can cost more than one query over the whole layer, so a layer
gets the normal query when that is cheaper. It estimates this from the number of
ranges and their size before the first query, and after each one from the work the
queries report, which catches a flat file where every query visits every line.

Two things a highlights query can do give a line another color than the whole file
does. One pattern can capture two nodes, and a later pattern can take one of them,
which drops the first pattern's color from both. That is missed when the node taken
is outside the lines. An `#offset!` can also move a color out of its node and into
the lines, which is missed too. Getting both right takes a query of the whole
layer. No highlights query here has such an offset, and comparing 460,000 lines of
real diffs found no color that the first one changed. Check for them when a new
query makes `lines` and the whole file disagree.

An injected language is loaded and parsed only when its content reaches into the
lines. One joined by `injection.combined` is parsed whole, because its pieces are
one document.

`web-tree-sitter` gives the same output by another route: it queries every layer
whole and drops the scopes outside the lines as it builds the events.

All of this is decided by the queries, and no language is named in code. A new
language gets it from the `locals.scm` and `injections.scm` it already has.

### Inspecting a highlight

`lumis_wasm_runtime::inspect::Inspection` turns a highlight's kept layers and
events into one owned tree: every named node of every layer, injected layers
nested under the node that owns them, and each capture attached to the smallest
node of its language that contains it. `lumis dump tree` prints it and the
inspector draws it, so the two cannot disagree about which node a capture
belongs to. `Theme::resolve_style` reports which scope the theme's walk-up
matched, and `themes::contrast_ratio` the WCAG contrast of two colours, for
tools that explain where a colour came from.

`crates/inspect` is the window built on it: a [Rune](https://github.com/anomalyco/rune)
app, its own workspace like `crates/dev`, that highlights an editable sample
with layers kept and shows the `Inspection` beside it. Highlighting runs on a
worker thread with its own `Runtime`, because a parser seen for the first time
downloads and compiles for seconds. The editor paints each run of source the way
the terminal formatter does, the innermost capture's `scope.language` style with
`Style::inherit` filling what it leaves unset, and the pane names which capture
each property came from. The pane follows the caret rather than the pointer:
Rune maps a pointer to an element, not to a byte of text.

### Preparing the persistent store

One verb in every library runtime — **load**, which compiles a language, keeps
it in this runtime, and leaves its compiled module on disk. A second verb,
**download**, exists only on the CLI, which is the one host with no package
manager behind it: it fills a directory some other process will read.

The library runtimes used to offer downloading too, as `Lumis.Languages.download/2`
and `downloadLanguages()`. Hex and npm now own delivery — a parser is an ordinary
dependency, `mix deps.get` and `npm install` fetch it, and highlighting reads it
off the code path — so those functions described a delivery model that no longer
existed, and were the last thing in either runtime that reached the network.
Removing them is what makes "no network at boot or at render" a property rather
than a default.

Adding and removing a language is not a third verb: that is a dependency edit,
and every runtime already has tooling for it — `cargo add`, `npm install`,
`mix deps.get`. Lumis does not reimplement any of them.

That is also how a future Go or PHP binding would work without reimplementing
anything: point the store at directories holding parsers, laid out the way
`priv/parsers` is, and the declaration is whatever that ecosystem's manifest
says.

An application loads at startup without waiting for it. Elixir runs the load
under a `:temporary` child of Lumis's supervisor; JavaScript leaves the promise
unawaited. Neither can delay a boot or fail one, which matters because warm-up
is an optimization and highlighting loads on demand regardless:

```elixir
Lumis.Languages.async_load(["rust", "javascript"])
```

```javascript
import { load } from "@lumis-sh/lumis/languages"

load(["rust", "javascript"]).catch(report)
```

For a separate build or operations step, the CLI is the one command:

```sh
lumis languages download rust javascript
```

It writes a self-sufficient directory — parser bytes plus the `lumis.json` that
names them, and the compiled modules beside them — so pointing `LUMIS_DATA_DIR`
at it is all a deployment needs. It goes through `LanguageStore::cache_languages`
and `Runtime::precompile_languages`, which every other runtime then reads through
`LanguageStore`.

Downloading and loading differ in what they keep, and that is the whole reason
both exist. `Runtime::precompile_languages` validates each parser and its queries
in a disposable Tree-sitter store and then drops it, because the process that
will use the directory is not this one; retaining the compiled modules instead
would cost about 7.5 MB per language. A startup warm-up loads into the runtime
and keeps it, so no request reloads what the warm-up already paid for. Preparing
a directory and warming a VM are therefore complementary rather than
alternatives: a release fills the directory, and the application that reads it
still loads from disk into memory.

Validation writes Wasmtime's compiled module under `compiled/` and catches link
and external scanner failures that raw compilation cannot. Each worker drops its
store after validating one parser, and the compilation limit bounds simultaneous
stores to four. A full catalog therefore never accumulates in Tree-sitter's
shared 128 MiB address space, and peak memory stays bounded on high-core
builders.

**One prepared directory serves every runtime, including the compile.** Wasmtime
keys its module cache on the compiler and its version, so a release build of the
CLI, the Elixir NIF and the Node addon all read and write the same
`compiled/modules/` entries. Preparing a directory with `lumis languages download`
and pointing Elixir at it costs 128 ms to load a parser against 294 ms with
`compiled/` removed. What keeps that true is a single wasmtime version across
the three; `mise run elixir-nif-lock-check` enforces it, because the Elixir NIF
is the only one with a lockfile of its own.

Debug builds deliberately do not share. Wasmtime adds the executable's mtime to
the cache path when `debug_assertions` is on, so a rebuilt binary cannot read
entries its predecessor wrote. Measuring cache sharing with `cargo run` and
`LUMIS_BUILD=1 mix` therefore shows two namespaces and no reuse; that is the
debug profile, not a divergence between runtimes.

### Public language and theme modules

JavaScript's `/languages` and `/themes` entry points use the same short operation
names as Rust's `languages` and `themes` modules and Elixir's `Lumis.Languages`
and `Lumis.Theme`. The root keeps highlighting and deprecated compatibility
aliases. Language modules share the root runtime; importing the root does not
pull in the full theme catalog. `fixtures/api.json` records the canonical names,
runtime-specific operations, and aliases. The Java package retains its
separate enum API until it adopts these operations; the manifest records that
API as it stands, with a waiver for each operation it lacks.

`Theme::map_styles`, `Lumis.Theme.map_styles/2`, and JavaScript's `mapStyles`
transform existing theme entries before formatting. Rust defines the contract;
callbacks execute in their caller's runtime, since an Elixir or browser callback
cannot be passed to the Rust closure. `fixtures/theme-map-styles.json` pins the
same transformation in all three runtimes, including exact scope matching,
complete style replacement, and unchanged metadata. No renderer applies a second
transformation or changes its existing style-resolution rules.
