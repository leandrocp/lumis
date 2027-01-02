## [0.7.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.7.1...cargo-lumis-wasm-runtime/v0.7.2) (2027-01-02)

### Features

- **rust:** Add outline() for TypeScript, TSX and JavaScript in [\#2380](https://github.com/leandrocp/lumis/pull/2380)
- **javascript:** Add outline() in [\#2381](https://github.com/leandrocp/lumis/pull/2381)
- **queries:** Outline Python, Go, Rust, Java and Elixir in [\#2383](https://github.com/leandrocp/lumis/pull/2383)
- Add containers, comment lines and ExUnit tests to outline() in [\#2384](https://github.com/leandrocp/lumis/pull/2384)
- **rust:** Highlight only the lines you name in [\#2387](https://github.com/leandrocp/lumis/pull/2387)
- **javascript:** Highlight only the lines you name in [\#2389](https://github.com/leandrocp/lumis/pull/2389)
- **elixir:** List the definitions in a source with outline/2 in [\#2397](https://github.com/leandrocp/lumis/pull/2397)
- **queries:** Name functions in outline() by what they are assigned to in [\#2402](https://github.com/leandrocp/lumis/pull/2402)

### Bug Fixes

- **rust:** Keep the colors of every injected hunk in a diff in [\#2385](https://github.com/leandrocp/lumis/pull/2385)

### Performance

- **rust:** Query only the lines a highlight is limited to in [\#2388](https://github.com/leandrocp/lumis/pull/2388)
- **rust:** Highlight scattered lines no slower than the whole file in [\#2390](https://github.com/leandrocp/lumis/pull/2390)

## [0.7.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.7.0...cargo-lumis-wasm-runtime/v0.7.1) (2026-12-31)

### Bug Fixes

- **cli:** Warn when --force cannot update a language's queries in [\#2349](https://github.com/leandrocp/lumis/pull/2349)
- Download parsers larger than 10 MB in [\#2362](https://github.com/leandrocp/lumis/pull/2362)

## [0.7.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.10...cargo-lumis-wasm-runtime/v0.7.0) (2026-12-30)

### Bug Fixes

- **Breaking:** Apply new language queries beside any comment parser in [\#2330](https://github.com/leandrocp/lumis/pull/2330)

## [0.6.10](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.9...cargo-lumis-wasm-runtime/v0.6.10) (2026-12-30)

### Features

- Add a common language bundle in [\#2289](https://github.com/leandrocp/lumis/pull/2289)
- Read queries from a queries package in [\#2301](https://github.com/leandrocp/lumis/pull/2301)
- **cli:** Download queries with parsers in [\#2304](https://github.com/leandrocp/lumis/pull/2304)
- **languages:** Add Blood in [\#2317](https://github.com/leandrocp/lumis/pull/2317)

### Bug Fixes

- Highlight each file in a diff as its own language in [\#2310](https://github.com/leandrocp/lumis/pull/2310)

## [0.6.9](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.8...cargo-lumis-wasm-runtime/v0.6.9) (2026-12-23)

### Features

- Update default queries and lang csharp in [\#2249](https://github.com/leandrocp/lumis/pull/2249)

## [0.6.8](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.7...cargo-lumis-wasm-runtime/v0.6.8) (2026-12-13)

### Features

- **languages:** Add rendered man page support by @lanej in [\#2199](https://github.com/leandrocp/lumis/pull/2199)

### Bug Fixes

- Register boolean.true and boolean.false highlight scopes in [\#2191](https://github.com/leandrocp/lumis/pull/2191)

## [0.6.7](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.6...cargo-lumis-wasm-runtime/v0.6.7) (2026-12-03)

### Bug Fixes

- **rust:** Compile lumis for wasm32-wasip1-threads in [\#2123](https://github.com/leandrocp/lumis/pull/2123)

## [0.6.6](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.5...cargo-lumis-wasm-runtime/v0.6.6) (2026-11-21)

### Features

- **languages:** Add Carve support by @paradox460 in [\#2087](https://github.com/leandrocp/lumis/pull/2087)

## [0.6.5](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.4...cargo-lumis-wasm-runtime/v0.6.5) (2026-11-13)

### Features

- **bundles:** Add eight parsers back to wasm-bundle-full in [\#2055](https://github.com/leandrocp/lumis/pull/2055)

## [0.6.4](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.3...cargo-lumis-wasm-runtime/v0.6.4) (2026-11-07)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.2 in [\#2022](https://github.com/leandrocp/lumis/pull/2022)

## [0.6.3](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.2...cargo-lumis-wasm-runtime/v0.6.3) (2026-11-07)

### Code Refactoring

- **rust:** Share the highlight inspection between dump and tools in [\#2014](https://github.com/leandrocp/lumis/pull/2014)

## [0.6.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.1...cargo-lumis-wasm-runtime/v0.6.2) (2026-11-05)

### Features

- **bundles:** Cap wasm-bundle-full at 64 MB of Wasm store memory in [\#1968](https://github.com/leandrocp/lumis/pull/1968)
- **languages:** Add Bend support in [\#1965](https://github.com/leandrocp/lumis/pull/1965)
- **languages:** Add Lean support in [\#1978](https://github.com/leandrocp/lumis/pull/1978)

## [0.6.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.6.0...cargo-lumis-wasm-runtime/v0.6.1) (2026-10-31)

### Bug Fixes

- **runtime:** Nest spans that cross an injected layer's span in [\#1951](https://github.com/leandrocp/lumis/pull/1951)

## [0.6.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.5.3...cargo-lumis-wasm-runtime/v0.6.0) (2026-10-28)

### Dependencies

- **Breaking:** Update public event and decoration types to lumis-core 6.0.0.

## [0.5.3](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.5.2...cargo-lumis-wasm-runtime/v0.5.3) (2026-10-28)

### Features

- **languages:** Add Slim and Django templates in [\#1860](https://github.com/leandrocp/lumis/pull/1860)
- **languages:** Add TLA+ and PlusCal support in [\#1888](https://github.com/leandrocp/lumis/pull/1888)

## [0.5.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.5.1...cargo-lumis-wasm-runtime/v0.5.2) (2026-10-23)

### Features

- Word-level diff highlighting in [\#1807](https://github.com/leandrocp/lumis/pull/1807)

### Bug Fixes

- Restore groovy and hurl in [\#1788](https://github.com/leandrocp/lumis/pull/1788)

### Performance

- **runtime:** Compile languages' queries in parallel and once per grammar in [\#1842](https://github.com/leandrocp/lumis/pull/1842)

### Testing

- Compare the decoy's parent as a Path

## [0.5.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.5.0...cargo-lumis-wasm-runtime/v0.5.1) (2026-10-10)

### Features

- **languages:** Add flutter and golang aliases in [\#1724](https://github.com/leandrocp/lumis/pull/1724)

## [0.5.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.4.1...cargo-lumis-wasm-runtime/v0.5.0) (2026-10-06)

### chore

- **Breaking:** Bump tree-sitter 0.27, wasmtime 48, and raise the MSRV to 1.95 in [\#1702](https://github.com/leandrocp/lumis/pull/1702)

## [0.4.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.4.0...cargo-lumis-wasm-runtime/v0.4.1) (2026-10-04)

### Bug Fixes

- **php:** Prevent Wasm heredoc crashes and report parse failures in [\#1672](https://github.com/leandrocp/lumis/pull/1672)
- Cancel combined injection queries in [\#1681](https://github.com/leandrocp/lumis/pull/1681)

## [0.4.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.3.0...cargo-lumis-wasm-runtime/v0.4.0) (2026-09-29)


### Bug Fixes

- keep rainbow brackets in sources with injections - [#1567](https://github.com/leandrocp/lumis/pull/1567)
- parse the whole document in parse_tree after a highlight - [#1572](https://github.com/leandrocp/lumis/pull/1572)


### Code Refactoring

- BREAKING: check parser bytes only where Lumis downloads them - [#1627](https://github.com/leandrocp/lumis/pull/1627)


### Documentation

- show each parser size and memory - [#1532](https://github.com/leandrocp/lumis/pull/1532)


### Features

- recognize 16 more code fence labels - [#1553](https://github.com/leandrocp/lumis/pull/1553)
- BREAKING: import each language from its parser package, and load nothing undeclared - [#1605](https://github.com/leandrocp/lumis/pull/1605)

## [0.3.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.2.1...cargo-lumis-wasm-runtime/v0.3.0) (2026-09-24)


### Bug Fixes

- BREAKING: make public error enums non-exhaustive - [#1395](https://github.com/leandrocp/lumis/pull/1395)
- bound the query match limit so capture iteration stays linear, and make it configurable - [#1425](https://github.com/leandrocp/lumis/pull/1425) by @ericmj
- slow HTML highlighting and missing colors inside nested elements - [#1435](https://github.com/leandrocp/lumis/pull/1435)
- BREAKING: return an exception from Lumis.highlight/2 instead of a string - [#1499](https://github.com/leandrocp/lumis/pull/1499)
- BREAKING: report a full Wasm store as its own parser failure - [#1507](https://github.com/leandrocp/lumis/pull/1507)
- drop systemverilog from bundle-full so the bundle can be loaded - [#1509](https://github.com/leandrocp/lumis/pull/1509)


### Features

- BREAKING: introduce annotations - [#1100](https://github.com/leandrocp/lumis/pull/1100)
- expose rainbow brackets as decorations - [#1439](https://github.com/leandrocp/lumis/pull/1439)
- add lumis-lock.toml to pin parser versions - [#1477](https://github.com/leandrocp/lumis/pull/1477)
- manage and enforce lumis-lock.toml with mix lumis.* - [#1479](https://github.com/leandrocp/lumis/pull/1479)
- bound a render with a time limit - [#1478](https://github.com/leandrocp/lumis/pull/1478)
- rename the cache verb to download - [#1481](https://github.com/leandrocp/lumis/pull/1481)
- BREAKING: parsers from Hex deps - [#1486](https://github.com/leandrocp/lumis/pull/1486)
- BREAKING: remove the runtime parser download from the Elixir and Node libraries - [#1510](https://github.com/leandrocp/lumis/pull/1510)


### Performance

- coalesce same-scope highlight spans - [#1459](https://github.com/leandrocp/lumis/pull/1459)

## [0.2.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.2.0...cargo-lumis-wasm-runtime/v0.2.1) (2026-09-03)


### Code Refactoring

- keep one copy of each test parser - [#1288](https://github.com/leandrocp/lumis/pull/1288)


### Features

- highlight code inside diff hunks - [#1284](https://github.com/leandrocp/lumis/pull/1284)

## [0.2.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-wasm-runtime/v0.1.0...cargo-lumis-wasm-runtime/v0.2.0) (2026-08-13)

### Bug Fixes

- pin lumis crate requirements to the workspace version - [#1140](https://github.com/leandrocp/lumis/pull/1140)
- resolve compatible WASM package versions - [#1263](https://github.com/leandrocp/lumis/pull/1263)
- resolve one data directory across every runtime - [#1264](https://github.com/leandrocp/lumis/pull/1264)
- align the public API across Rust, the CLI, Elixir and JavaScript - [#1266](https://github.com/leandrocp/lumis/pull/1266)

### Features

- unify dynamic WASM language loading - [#1099](https://github.com/leandrocp/lumis/pull/1099)
- update lang scala - [#1221](https://github.com/leandrocp/lumis/pull/1221)
- BREAKING: one vocabulary for the language and theme catalog, in every runtime - [#1269](https://github.com/leandrocp/lumis/pull/1269)
- warm-up parsers - [#1273](https://github.com/leandrocp/lumis/pull/1273)

### Performance

- prepare large parser bundles concurrently - [#1271](https://github.com/leandrocp/lumis/pull/1271)

## [0.1.0](https://github.com/leandrocp/lumis/tree/cargo-lumis-wasm-runtime/v0.1.0) (2026-07-23)


### Features

- Lumis JavaScript native (Rust bindings) - [#1083](https://github.com/leandrocp/lumis/pull/1083)

<!-- Releases are prepended by `mise run release-prepare`. -->
