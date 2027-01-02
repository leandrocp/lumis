## [0.8.17](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.16...cargo-lumis-cli/v0.8.17) (2027-01-02)

### Features

- **rust:** Add outline() for TypeScript, TSX and JavaScript in [\#2380](https://github.com/leandrocp/lumis/pull/2380)
- **javascript:** Add outline() in [\#2381](https://github.com/leandrocp/lumis/pull/2381)
- **queries:** Outline Python, Go, Rust, Java and Elixir in [\#2383](https://github.com/leandrocp/lumis/pull/2383)
- Add containers, comment lines and ExUnit tests to outline() in [\#2384](https://github.com/leandrocp/lumis/pull/2384)
- **rust:** Highlight only the lines you name in [\#2387](https://github.com/leandrocp/lumis/pull/2387)
- **javascript:** Highlight only the lines you name in [\#2389](https://github.com/leandrocp/lumis/pull/2389)
- **elixir:** List the definitions in a source with outline/2 in [\#2397](https://github.com/leandrocp/lumis/pull/2397)
- **queries:** Name functions in outline() by what they are assigned to in [\#2402](https://github.com/leandrocp/lumis/pull/2402)
- Add guess_file to detect a language from a file in [\#2406](https://github.com/leandrocp/lumis/pull/2406)
- **cli:** Highlight only the lines you name in [\#2393](https://github.com/leandrocp/lumis/pull/2393)

### Bug Fixes

- **rust:** Keep the colors of every injected hunk in a diff in [\#2385](https://github.com/leandrocp/lumis/pull/2385)

### Performance

- **rust:** Query only the lines a highlight is limited to in [\#2388](https://github.com/leandrocp/lumis/pull/2388)
- **rust:** Highlight scattered lines no slower than the whole file in [\#2390](https://github.com/leandrocp/lumis/pull/2390)

### Documentation

- Add the agent skill to package READMEs in [\#2371](https://github.com/leandrocp/lumis/pull/2371)

### Testing

- Check the highlight options of every runtime against one manifest in [\#2391](https://github.com/leandrocp/lumis/pull/2391)

## [0.8.16](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.15...cargo-lumis-cli/v0.8.16) (2026-12-31)

### Bug Fixes

- **cli:** Warn when --force cannot update a language's queries in [\#2349](https://github.com/leandrocp/lumis/pull/2349)
- Download parsers larger than 10 MB in [\#2362](https://github.com/leandrocp/lumis/pull/2362)

## [0.8.15](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.14...cargo-lumis-cli/v0.8.15) (2026-12-30)

### Bug Fixes

- Apply new language queries beside any comment parser in [\#2330](https://github.com/leandrocp/lumis/pull/2330)

## [0.8.14](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.13...cargo-lumis-cli/v0.8.14) (2026-12-30)

### Features

- Add a common language bundle in [\#2289](https://github.com/leandrocp/lumis/pull/2289)
- Read queries from a queries package in [\#2301](https://github.com/leandrocp/lumis/pull/2301)
- **cli:** Download queries with parsers in [\#2304](https://github.com/leandrocp/lumis/pull/2304)
- **languages:** Add Blood in [\#2317](https://github.com/leandrocp/lumis/pull/2317)

### Bug Fixes

- Highlight each file in a diff as its own language in [\#2310](https://github.com/leandrocp/lumis/pull/2310)

### Documentation

- Correct install versions, missing-parser behavior and dead links in [\#2268](https://github.com/leandrocp/lumis/pull/2268)
- Say what Lumis does in page titles, descriptions and package metadata in [\#2275](https://github.com/leandrocp/lumis/pull/2275)

## [0.8.13](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.12...cargo-lumis-cli/v0.8.13) (2026-12-23)

### Features

- Update default queries and lang csharp in [\#2249](https://github.com/leandrocp/lumis/pull/2249)

## [0.8.12](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.11...cargo-lumis-cli/v0.8.12) (2026-12-13)

### Features

- **languages:** Add rendered man page support by @lanej in [\#2199](https://github.com/leandrocp/lumis/pull/2199)
- List the CSS variables a multi-theme formatter writes in [\#2212](https://github.com/leandrocp/lumis/pull/2212)

### Bug Fixes

- Register boolean.true and boolean.false highlight scopes in [\#2191](https://github.com/leandrocp/lumis/pull/2191)

## [0.8.11](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.10...cargo-lumis-cli/v0.8.11) (2026-12-03)

### Features

- **core:** Parse code fence meta in lumis-core in [\#2072](https://github.com/leandrocp/lumis/pull/2072)

### Bug Fixes

- **rust:** Compile lumis for wasm32-wasip1-threads in [\#2123](https://github.com/leandrocp/lumis/pull/2123)

## [0.8.10](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.9...cargo-lumis-cli/v0.8.10) (2026-11-21)

### Features

- **languages:** Add Carve support by @paradox460 in [\#2087](https://github.com/leandrocp/lumis/pull/2087)

## [0.8.9](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.8...cargo-lumis-cli/v0.8.9) (2026-11-13)

### Features

- **bundles:** Add eight parsers back to wasm-bundle-full in [\#2055](https://github.com/leandrocp/lumis/pull/2055)

## [0.8.8](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.7...cargo-lumis-cli/v0.8.8) (2026-11-07)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.2 in [\#2022](https://github.com/leandrocp/lumis/pull/2022)

## [0.8.7](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.6...cargo-lumis-cli/v0.8.7) (2026-11-07)

### Bug Fixes

- **cli:** Sync crate copy of extract_theme.lua in [\#2002](https://github.com/leandrocp/lumis/pull/2002)

### Code Refactoring

- **rust:** Share the highlight inspection between dump and tools in [\#2014](https://github.com/leandrocp/lumis/pull/2014)

## [0.8.6](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.5...cargo-lumis-cli/v0.8.6) (2026-11-05)

### Features

- **themes:** Add a JSON Schema for theme files
- **bundles:** Cap wasm-bundle-full at 64 MB of Wasm store memory in [\#1968](https://github.com/leandrocp/lumis/pull/1968)
- **languages:** Add Bend support in [\#1965](https://github.com/leandrocp/lumis/pull/1965)
- **themes:** Version the theme schema and document theme files
- **languages:** Add Lean support in [\#1978](https://github.com/leandrocp/lumis/pull/1978)

## [0.8.5](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.4...cargo-lumis-cli/v0.8.5) (2026-10-31)

### Bug Fixes

- **runtime:** Nest spans that cross an injected layer's span in [\#1951](https://github.com/leandrocp/lumis/pull/1951)

### Testing

- **cli:** Stop dropping output in the pseudoterminal harness in [\#1948](https://github.com/leandrocp/lumis/pull/1948)

## [0.8.4](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.3...cargo-lumis-cli/v0.8.4) (2026-10-28)

### Features

- **cli:** Load custom theme files and document generation in [\#1912](https://github.com/leandrocp/lumis/pull/1912)

## [0.8.3](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.2...cargo-lumis-cli/v0.8.3) (2026-10-28)

### Features

- **languages:** Add Slim and Django templates in [\#1860](https://github.com/leandrocp/lumis/pull/1860)
- **languages:** Add TLA+ and PlusCal support in [\#1888](https://github.com/leandrocp/lumis/pull/1888)

### Bug Fixes

- **themes:** Remove copyleft and unlicensed themes in [\#1874](https://github.com/leandrocp/lumis/pull/1874)
- **themes:** Record each theme's license at extraction in [\#1879](https://github.com/leandrocp/lumis/pull/1879)
- **themes:** Name each theme's license in CSS and listings in [\#1881](https://github.com/leandrocp/lumis/pull/1881)
- **themes:** Ship the theme notice and license files in every package in [\#1882](https://github.com/leandrocp/lumis/pull/1882)
- **formatters:** Respect theme italics and deprecate rendering switches in [\#1891](https://github.com/leandrocp/lumis/pull/1891)

## [0.8.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.1...cargo-lumis-cli/v0.8.2) (2026-10-23)

### Features

- **themes:** Expose closest across Rust, JavaScript, and Elixir in [\#1750](https://github.com/leandrocp/lumis/pull/1750)
- Word-level diff highlighting in [\#1807](https://github.com/leandrocp/lumis/pull/1807)
- **themes:** Extract diff word colors into theme JSON in [\#1837](https://github.com/leandrocp/lumis/pull/1837)
- **themes:** Record each theme's source licence and ship a NOTICE in [\#1844](https://github.com/leandrocp/lumis/pull/1844)

### Bug Fixes

- Restore groovy and hurl in [\#1788](https://github.com/leandrocp/lumis/pull/1788)
- **javascript:** Update standalone examples for installed parsers in [\#1813](https://github.com/leandrocp/lumis/pull/1813)

### Performance

- **runtime:** Compile languages' queries in parallel and once per grammar in [\#1842](https://github.com/leandrocp/lumis/pull/1842)

### Documentation

- **languages:** List the languages each language can inject in [\#1841](https://github.com/leandrocp/lumis/pull/1841)

### Testing

- Compare the decoy's parent as a Path
- **conformance:** Pin when a render returns at its time limit in [\#1814](https://github.com/leandrocp/lumis/pull/1814)

## [0.8.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.8.0...cargo-lumis-cli/v0.8.1) (2026-10-10)

### Features

- **languages:** Add flutter and golang aliases in [\#1724](https://github.com/leandrocp/lumis/pull/1724)

### Bug Fixes

- **cli:** Choose readable themes from terminal colors in [\#1733](https://github.com/leandrocp/lumis/pull/1733)

### Dependencies

- Upgrade Tree-sitter to 0.27.1 in [\#1739](https://github.com/leandrocp/lumis/pull/1739)

## [0.8.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.7.2...cargo-lumis-cli/v0.8.0) (2026-10-06)

### Testing

- Pin time and match limits in the shared conformance fixtures in [\#1698](https://github.com/leandrocp/lumis/pull/1698)

### chore

- **Breaking:** Bump tree-sitter 0.27, wasmtime 48, and raise the MSRV to 1.95 in [\#1702](https://github.com/leandrocp/lumis/pull/1702)

## [0.7.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.7.1...cargo-lumis-cli/v0.7.2) (2026-10-04)

### Bug Fixes

- **release:** Separate new changelog entries from history in [\#1661](https://github.com/leandrocp/lumis/pull/1661)
- **php:** Prevent Wasm heredoc crashes and report parse failures in [\#1672](https://github.com/leandrocp/lumis/pull/1672)
- Cancel combined injection queries in [\#1681](https://github.com/leandrocp/lumis/pull/1681)

## [0.7.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.7.0...cargo-lumis-cli/v0.7.1) (2026-10-02)

### Bug Fixes

- Make source archives extractable with MSYS2 in [\#1655](https://github.com/leandrocp/lumis/pull/1655)

## [0.7.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.6.0...cargo-lumis-cli/v0.7.0) (2026-09-29)


### Bug Fixes

- BREAKING: render HTML lines as inline spans with overridable layout CSS - [#1559](https://github.com/leandrocp/lumis/pull/1559)
- keep rainbow brackets in sources with injections - [#1567](https://github.com/leandrocp/lumis/pull/1567)
- parse the whole document in parse_tree after a highlight - [#1572](https://github.com/leandrocp/lumis/pull/1572)


### Code Refactoring

- BREAKING: check parser bytes only where Lumis downloads them - [#1627](https://github.com/leandrocp/lumis/pull/1627)


### Documentation

- show each parser size and memory - [#1532](https://github.com/leandrocp/lumis/pull/1532)


### Features

- recognize 16 more code fence labels - [#1553](https://github.com/leandrocp/lumis/pull/1553)
- allow generating CSS without line layout - [#1566](https://github.com/leandrocp/lumis/pull/1566)
- add an inline structure to the HTML formatters - [#1568](https://github.com/leandrocp/lumis/pull/1568)
- BREAKING: import each language from its parser package, and load nothing undeclared - [#1605](https://github.com/leandrocp/lumis/pull/1605)

## [0.6.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.5.1...cargo-lumis-cli/v0.6.0) (2026-09-24)


### Bug Fixes

- reject a hex colour that is only partly hex - [#1394](https://github.com/leandrocp/lumis/pull/1394)
- BREAKING: make public error enums non-exhaustive - [#1395](https://github.com/leandrocp/lumis/pull/1395)
- bound the query match limit so capture iteration stays linear, and make it configurable - [#1425](https://github.com/leandrocp/lumis/pull/1425) by @ericmj
- slow HTML highlighting and missing colors inside nested elements - [#1435](https://github.com/leandrocp/lumis/pull/1435)
- BREAKING: return an exception from Lumis.highlight/2 instead of a string - [#1499](https://github.com/leandrocp/lumis/pull/1499)
- BREAKING: report a full Wasm store as its own parser failure - [#1507](https://github.com/leandrocp/lumis/pull/1507)
- drop systemverilog from bundle-full so the bundle can be loaded - [#1509](https://github.com/leandrocp/lumis/pull/1509)


### Code Refactoring

- BREAKING: nest the render limits under one budget option - [#1526](https://github.com/leandrocp/lumis/pull/1526)


### Documentation

- migrate documentation to Fumadocs - [#1445](https://github.com/leandrocp/lumis/pull/1445)


### Features

- BREAKING: introduce annotations - [#1100](https://github.com/leandrocp/lumis/pull/1100)
- BREAKING: render line highlighting as built-in decoration events - [#1398](https://github.com/leandrocp/lumis/pull/1398)
- BREAKING: render line numbers from the line decoration - [#1411](https://github.com/leandrocp/lumis/pull/1411)
- theme line number gutters - [#1431](https://github.com/leandrocp/lumis/pull/1431)
- support HTML tag attributes - [#1436](https://github.com/leandrocp/lumis/pull/1436)
- expose rainbow brackets as decorations - [#1439](https://github.com/leandrocp/lumis/pull/1439)
- add binary installers - [#1473](https://github.com/leandrocp/lumis/pull/1473)
- add lumis-lock.toml to pin parser versions - [#1477](https://github.com/leandrocp/lumis/pull/1477)
- manage and enforce lumis-lock.toml with mix lumis.* - [#1479](https://github.com/leandrocp/lumis/pull/1479)
- bound a render with a time limit - [#1478](https://github.com/leandrocp/lumis/pull/1478)
- rename the cache verb to download - [#1481](https://github.com/leandrocp/lumis/pull/1481)
- BREAKING: parsers from Hex deps - [#1486](https://github.com/leandrocp/lumis/pull/1486)
- BREAKING: remove the runtime parser download from the Elixir and Node libraries - [#1510](https://github.com/leandrocp/lumis/pull/1510)


### Performance

- coalesce same-scope highlight spans - [#1459](https://github.com/leandrocp/lumis/pull/1459)

## [0.5.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.5.0...cargo-lumis-cli/v0.5.1) (2026-09-03)


### Code Refactoring

- keep one copy of each test parser - [#1288](https://github.com/leandrocp/lumis/pull/1288)


### Features

- highlight code inside diff hunks - [#1284](https://github.com/leandrocp/lumis/pull/1284)

## [0.5.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.4.2...cargo-lumis-cli/v0.5.0) (2026-08-13)

### Bug Fixes

- pin lumis crate requirements to the workspace version - [#1140](https://github.com/leandrocp/lumis/pull/1140)
- highlight lines in light-dark() mode - [#1260](https://github.com/leandrocp/lumis/pull/1260)
- resolve compatible WASM package versions - [#1263](https://github.com/leandrocp/lumis/pull/1263)
- resolve one data directory across every runtime - [#1264](https://github.com/leandrocp/lumis/pull/1264)
- align the public API across Rust, the CLI, Elixir and JavaScript - [#1266](https://github.com/leandrocp/lumis/pull/1266)

### Features

- unify dynamic WASM language loading - [#1099](https://github.com/leandrocp/lumis/pull/1099)
- update lang scala - [#1221](https://github.com/leandrocp/lumis/pull/1221)
- BREAKING: scope highlight options to the formatters that accept them - [#1267](https://github.com/leandrocp/lumis/pull/1267)
- BREAKING: one vocabulary for the language and theme catalog, in every runtime - [#1269](https://github.com/leandrocp/lumis/pull/1269)
- warm-up parsers - [#1273](https://github.com/leandrocp/lumis/pull/1273)

### Performance

- prepare large parser bundles concurrently - [#1271](https://github.com/leandrocp/lumis/pull/1271)

### Breaking changes

1. Replace `lumis parsers fetch <names>` with `lumis languages cache <names>`.
2. Replace `lumis parsers update <names>` with `lumis languages cache --force <names>`.
3. Use `-H` for highlighted lines and `-h` for help.
4. Use `-V` for version and `-v` for verbose output.
5. Remove flags rejected by `lumis formatters show <name>`.

## [0.4.2](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.4.1...cargo-lumis-cli/v0.4.2) (2026-07-23)


### Bug Fixes

- prevent query capture list pool overflow on large inputs - [#1028](https://github.com/leandrocp/lumis/pull/1028) by @ericmj


### Features

- add mdx language reusing the markdown parser - [#1012](https://github.com/leandrocp/lumis/pull/1012) by @benswift
- add dump commands - [#1087](https://github.com/leandrocp/lumis/pull/1087)
- Lumis JavaScript native (Rust bindings) - [#1083](https://github.com/leandrocp/lumis/pull/1083)

## [0.4.1](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.4.0...cargo-lumis-cli/v0.4.1) (2026-07-11)

### Features

- config file [#998](https://github.com/leandrocp/lumis/pull/998)
- auto theme [#998](https://github.com/leandrocp/lumis/pull/998)

## [0.4.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.3.0...cargo-lumis-cli/v0.4.0) (2026-06-12)

### ⚠ BREAKING CHANGES

- adopt the `l-` prefix on token class [#952](https://github.com/leandrocp/lumis/pull/952)

### Features

- add toon language - [#734](https://github.com/leandrocp/lumis/pull/734)
- rainbow brackets - [#949](https://github.com/leandrocp/lumis/pull/949)

## [0.3.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.2.0...cargo-lumis-cli/v0.3.0) (2026-04-22)

### Bug Fixes

- remove stale gleam query node name causing `QueryError` - [#718](https://github.com/leandrocp/lumis/pull/718) by @stefanobaghino

### Features

- terminal: add bg color and width options - [#713](https://github.com/leandrocp/lumis/pull/713) by @Gazler
- terminal: add background theme option - [#723](https://github.com/leandrocp/lumis/pull/723)

## [0.2.0](https://github.com/leandrocp/lumis/compare/cargo-lumis-cli/v0.1.4...cargo-lumis-cli/v0.2.0) (2026-04-09)

### Features

- add -V as short for --verbose (#704)

### Bug Fixes

- BREAKING: restore -v version (#704)
- bundle theme extractor to fix `themes generate` (#704)

## [0.1.4](https://github.com/leandrocp/lumis/compare/rust-cli@v0.1.3...rust-cli@v0.1.4) (2026-04-06)

### Features

* align `lang` -&gt; `language` ([#591](https://github.com/leandrocp/lumis/issues/591)) ([ec9614d](https://github.com/leandrocp/lumis/commit/ec9614d7e6631ec9c5146e758a4b6e849446e876))

## [0.1.3](https://github.com/leandrocp/lumis/compare/rust-cli@v0.1.2...rust-cli@v0.1.3) (2026-04-04)

### Bug Fixes

* stop pinning lumis-core workspace deps ([ef2f002](https://github.com/leandrocp/lumis/commit/ef2f002eb60cd408872c5ce5f4dd7792bb00c557))

## [0.1.2](https://github.com/leandrocp/lumis/compare/rust-cli@v0.1.1...rust-cli@v0.1.2) (2026-04-03)

### Bug Fixes

* loosen lumis-core dep ([61a0e45](https://github.com/leandrocp/lumis/commit/61a0e45bc877f3a2f4652660e8c38a282b4d4552))
* query overrides and injections ([#551](https://github.com/leandrocp/lumis/issues/551)) ([2a356fb](https://github.com/leandrocp/lumis/commit/2a356fbd8f0841c7e0fdb5835330f98621c199ce))


## [0.1.1](https://github.com/leandrocp/lumis/compare/rust-cli@v0.1.0...rust-cli@v0.1.1) (2026-04-02)

### Bug Fixes

* cli seg fault ([#544](https://github.com/leandrocp/lumis/issues/544)) ([7948c64](https://github.com/leandrocp/lumis/commit/7948c64295580e5e9c8be9e041716a837da71e43))

## [0.1.0](https://github.com/leandrocp/lumis/compare/rust-cli@v0.0.3...rust-cli@v0.1.0) (2026-04-02)

### ⚠ BREAKING CHANGES

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521))

### Miscellaneous Chores

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521)) ([ad9a567](https://github.com/leandrocp/lumis/commit/ad9a5679e94032e153eb7d997f2c1577479ec812))

## [0.0.3](https://github.com/leandrocp/lumis/compare/rust-cli@v0.0.2...rust-cli@v0.0.3) (2026-03-31)

### Features

* add BBCode formatter ([@andrea](https://github.com/andrea)TP) ([#471](https://github.com/leandrocp/lumis/issues/471)) ([8fdce4d](https://github.com/leandrocp/lumis/commit/8fdce4dbff7fcd6cd943d049c9f46588a77e1aa5))
* add BBCode formatter ([@andrea](https://github.com/andrea)TP) ([#471](https://github.com/leandrocp/lumis/issues/471)) ([8fdce4d](https://github.com/leandrocp/lumis/commit/8fdce4dbff7fcd6cd943d049c9f46588a77e1aa5))
* add bbcode_scoped formatter to Elixir and Javascript ([#478](https://github.com/leandrocp/lumis/issues/478)) ([1a34357](https://github.com/leandrocp/lumis/commit/1a343574b0239b5100d6b170124b586b0aabecfe))

## [0.0.2](https://github.com/leandrocp/lumis/compare/rust-cli@v0.0.1...rust-cli@v0.0.2) (2026-03-24)

### Bug Fixes

* **cli:** gen themes lua execution ([#452](https://github.com/leandrocp/lumis/issues/452)) ([d55d7a1](https://github.com/leandrocp/lumis/commit/d55d7a141e500411b88c5d4cf12ac9d17ce33f2d))
* include unnamed children in range ([#430](https://github.com/leandrocp/lumis/issues/430)) ([782bfaa](https://github.com/leandrocp/lumis/commit/782bfaaf4ac86fd287541fcd1307157060846ffc))
* markdown inline injections ([#454](https://github.com/leandrocp/lumis/issues/454)) ([0ec8563](https://github.com/leandrocp/lumis/commit/0ec856302aa7a41dbf78b81eabdd6220db953fba))

## 0.0.1 - 2026-03-23

Initial release.
