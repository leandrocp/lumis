## [0.10.17](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.16...hex-lumis/v0.10.17) (2027-01-02)

### Features

- **javascript:** Add outline() in [\#2381](https://github.com/leandrocp/lumis/pull/2381)
- **queries:** Outline Python, Go, Rust, Java and Elixir in [\#2383](https://github.com/leandrocp/lumis/pull/2383)
- **elixir:** List the definitions in a source with outline/2 in [\#2397](https://github.com/leandrocp/lumis/pull/2397)
- **elixir:** Highlight only the lines you name in [\#2392](https://github.com/leandrocp/lumis/pull/2392)
- Add guess_file to detect a language from a file in [\#2406](https://github.com/leandrocp/lumis/pull/2406)

### Documentation

- Add the agent skill to package READMEs in [\#2371](https://github.com/leandrocp/lumis/pull/2371)
- **elixir:** Link the agent skill from the Hex package page in [\#2378](https://github.com/leandrocp/lumis/pull/2378)

### Testing

- Check the highlight options of every runtime against one manifest in [\#2391](https://github.com/leandrocp/lumis/pull/2391)

## [0.10.16](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.15...hex-lumis/v0.10.16) (2026-12-31)

### Bug Fixes

- **formatters:** Write the light color before each light-dark() color in [\#2354](https://github.com/leandrocp/lumis/pull/2354)

## [0.10.15](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.14...hex-lumis/v0.10.15) (2026-12-30)

### Features

- Add a common language bundle in [\#2289](https://github.com/leandrocp/lumis/pull/2289)
- **themes:** Update themes in [\#2283](https://github.com/leandrocp/lumis/pull/2283)
- Read queries from a queries package in [\#2301](https://github.com/leandrocp/lumis/pull/2301)
- **elixir:** Depend on lumis_queries in [\#2312](https://github.com/leandrocp/lumis/pull/2312)

### Bug Fixes

- **elixir:** Stop shipping examples in the Hex package in [\#2260](https://github.com/leandrocp/lumis/pull/2260)

### Documentation

- Correct install versions, missing-parser behavior and dead links in [\#2268](https://github.com/leandrocp/lumis/pull/2268)
- **elixir:** Remove diff from the web bundle members in [\#2276](https://github.com/leandrocp/lumis/pull/2276)
- Say what Lumis does in page titles, descriptions and package metadata in [\#2275](https://github.com/leandrocp/lumis/pull/2275)

## [0.10.14](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.13...hex-lumis/v0.10.14) (2026-12-23)

### Features

- **themes:** Update themes in [\#2226](https://github.com/leandrocp/lumis/pull/2226)
- **themes:** Update themes in [\#2250](https://github.com/leandrocp/lumis/pull/2250)
- **elixir:** Read code fence meta and string attr names in [\#2254](https://github.com/leandrocp/lumis/pull/2254)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.3 in [\#2222](https://github.com/leandrocp/lumis/pull/2222)

## [0.10.13](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.12...hex-lumis/v0.10.13) (2026-12-13)

### Features

- List the CSS variables a multi-theme formatter writes in [\#2212](https://github.com/leandrocp/lumis/pull/2212)

## [0.10.12](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.11...hex-lumis/v0.10.12) (2026-12-03)

### Features

- **themes:** Update themes in [\#2140](https://github.com/leandrocp/lumis/pull/2140)

## [0.10.11](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.10...hex-lumis/v0.10.11) (2026-11-23)

### Features

- **themes:** Update themes in [\#2110](https://github.com/leandrocp/lumis/pull/2110)

### Bug Fixes

- **elixir:** Ship precompiled Linux NIFs without static TLS in [\#2115](https://github.com/leandrocp/lumis/pull/2115)

## [0.10.10](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.9...hex-lumis/v0.10.10) (2026-11-21)

### Features

- **themes:** Update themes in [\#2075](https://github.com/leandrocp/lumis/pull/2075)

## [0.10.9](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.8...hex-lumis/v0.10.9) (2026-11-13)

### Features

- **themes:** Update themes in [\#2038](https://github.com/leandrocp/lumis/pull/2038)
- **bundles:** Add eight parsers back to wasm-bundle-full in [\#2055](https://github.com/leandrocp/lumis/pull/2055)

## [0.10.8](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.7...hex-lumis/v0.10.8) (2026-11-07)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.2 in [\#2022](https://github.com/leandrocp/lumis/pull/2022)

## [0.10.7](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.6...hex-lumis/v0.10.7) (2026-11-05)

### Features

- **bundles:** Cap wasm-bundle-full at 64 MB of Wasm store memory in [\#1968](https://github.com/leandrocp/lumis/pull/1968)
- **themes:** Update themes in [\#1984](https://github.com/leandrocp/lumis/pull/1984)

## [0.10.6](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.5...hex-lumis/v0.10.6) (2026-10-28)

### Features

- **formatters:** Drop italic arguments from Rust HTML helpers in [\#1909](https://github.com/leandrocp/lumis/pull/1909)
- **cli:** Load custom theme files and document generation in [\#1912](https://github.com/leandrocp/lumis/pull/1912)
- **themes:** Add MIT Nord and Nordern colorschemes in [\#1911](https://github.com/leandrocp/lumis/pull/1911)

## [0.10.5](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.4...hex-lumis/v0.10.5) (2026-10-28)

### Features

- **elixir:** Tell custom formatters which budget bound the render in [\#1889](https://github.com/leandrocp/lumis/pull/1889)
- **themes:** Transform styles across Rust, Elixir and JavaScript
- **themes:** Transform styles across Rust, Elixir and JavaScript in [\#1890](https://github.com/leandrocp/lumis/pull/1890)

### Bug Fixes

- **themes:** Remove copyleft and unlicensed themes in [\#1874](https://github.com/leandrocp/lumis/pull/1874)
- **themes:** Name each theme's license in CSS and listings in [\#1881](https://github.com/leandrocp/lumis/pull/1881)
- **themes:** Ship the theme notice and license files in every package in [\#1882](https://github.com/leandrocp/lumis/pull/1882)
- **formatters:** Respect theme italics and deprecate rendering switches in [\#1891](https://github.com/leandrocp/lumis/pull/1891)
- Address theme italic review follow-ups in [\#1892](https://github.com/leandrocp/lumis/pull/1892)
- **elixir:** Preserve reusable multi-theme options in [\#1893](https://github.com/leandrocp/lumis/pull/1893)

## [0.10.4](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.3...hex-lumis/v0.10.4) (2026-10-23)

### Features

- **themes:** Expose closest across Rust, JavaScript, and Elixir in [\#1750](https://github.com/leandrocp/lumis/pull/1750)
- **api:** Align public language and theme modules in [\#1752](https://github.com/leandrocp/lumis/pull/1752)
- **themes:** Update themes in [\#1767](https://github.com/leandrocp/lumis/pull/1767)
- **themes:** Update themes in [\#1802](https://github.com/leandrocp/lumis/pull/1802)
- Decode Elixir options in lumis-core for every NIF
- Expose parser identities in language metadata in [\#1811](https://github.com/leandrocp/lumis/pull/1811)
- Word-level diff highlighting in [\#1807](https://github.com/leandrocp/lumis/pull/1807)
- **themes:** Style changed diff words in theme stylesheets in [\#1808](https://github.com/leandrocp/lumis/pull/1808)
- **themes:** Extract diff word colors into theme JSON in [\#1837](https://github.com/leandrocp/lumis/pull/1837)

### Bug Fixes

- Use theme names for multi-theme HTML classes in [\#1748](https://github.com/leandrocp/lumis/pull/1748)
- **elixir:** Report queries that do not compile as :invalid_queries in [\#1780](https://github.com/leandrocp/lumis/pull/1780)
- Inherit enclosing styles in token and terminal output by @ampagent
- **elixir:** Omit BEAM registration from Rust unit tests

### Performance

- **runtime:** Compile languages' queries in parallel and once per grammar in [\#1842](https://github.com/leandrocp/lumis/pull/1842)

### Code Refactoring

- Preserve Lumis wire conversion and bound raw option errors

### Documentation

- Clean up API documentation in [\#1763](https://github.com/leandrocp/lumis/pull/1763)

### Testing

- **conformance:** Pin when a render returns at its time limit in [\#1814](https://github.com/leandrocp/lumis/pull/1814)

## [0.10.3](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.2...hex-lumis/v0.10.3) (2026-10-11)

### Dependencies

- Upgrade Tree-sitter to 0.27.1 in [\#1739](https://github.com/leandrocp/lumis/pull/1739)

## [0.10.2](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.1...hex-lumis/v0.10.2) (2026-10-06)

### Bug Fixes

- **elixir:** Match defmodule do highlighting in [\#1707](https://github.com/leandrocp/lumis/pull/1707)

### Testing

- Pin time and match limits in the shared conformance fixtures in [\#1698](https://github.com/leandrocp/lumis/pull/1698)

### Dependencies

- Bump tree-sitter 0.27, wasmtime 48, and raise the MSRV to 1.95 in [\#1702](https://github.com/leandrocp/lumis/pull/1702)

## [0.10.1](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.10.0...hex-lumis/v0.10.1) (2026-10-04)

### Bug Fixes

- **php:** Prevent Wasm heredoc crashes and report parse failures in [\#1672](https://github.com/leandrocp/lumis/pull/1672)

## [0.10.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.9.1...hex-lumis/v0.10.0) (2026-09-29)


### Bug Fixes

- stop logging a warning for a missing parser - [#1546](https://github.com/leandrocp/lumis/pull/1546)
- configure the parser store on first use - [#1557](https://github.com/leandrocp/lumis/pull/1557)
- BREAKING: render HTML lines as inline spans with overridable layout CSS - [#1559](https://github.com/leandrocp/lumis/pull/1559)
- compose annotations in highlight events - [#1578](https://github.com/leandrocp/lumis/pull/1578)


### Code Refactoring

- BREAKING: check parser bytes only where Lumis downloads them - [#1627](https://github.com/leandrocp/lumis/pull/1627)


### Documentation

- update the Elixir docs and examples for Lumis 0.9 - [#1536](https://github.com/leandrocp/lumis/pull/1536)
- retire the WASM and CDN page - [#1609](https://github.com/leandrocp/lumis/pull/1609)


### Features

- add Lumis.highlight_events/3 - [#1543](https://github.com/leandrocp/lumis/pull/1543)
- recognize 16 more code fence labels - [#1553](https://github.com/leandrocp/lumis/pull/1553)
- allow generating CSS without line layout - [#1566](https://github.com/leandrocp/lumis/pull/1566)
- add an inline structure to the HTML formatters - [#1568](https://github.com/leandrocp/lumis/pull/1568)
- update generated themes - [#1608](https://github.com/leandrocp/lumis/pull/1608)


### Testing

- pin top-level API parity across runtimes with a manifest - [#1547](https://github.com/leandrocp/lumis/pull/1547)
- cover CRLF endings split across highlight events - [#1580](https://github.com/leandrocp/lumis/pull/1580)

## [0.9.1](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.9.0...hex-lumis/v0.9.1) (2026-09-25)


### Bug Fixes

- highlight plain text when a parser is not installed - [#1541](https://github.com/leandrocp/lumis/pull/1541)

## [0.9.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.8.0...hex-lumis/v0.9.0) (2026-09-24)

This release no longer auto loads the languages (parsers) used to syntax highlight code.

You need to install the languages or bundles you want otherwise you won't see any color applied.

Example:

```elixir
# mix.exs

{:lumis, "~> 0.9"},
{:lumis_wasm_javascript, "~> 0.26"},
{:lumis_wasm_bundle_backend, "~> 0.1"}
```

See https://docs.lumis.sh/reference/languages and https://docs.lumis.sh/languages for more info.

### Bug Fixes

- reject a hex colour that is only partly hex - [#1394](https://github.com/leandrocp/lumis/pull/1394)
- BREAKING: preserve source line endings across runtimes - [#1410](https://github.com/leandrocp/lumis/pull/1410)
- track patched NIF dependencies - [#1434](https://github.com/leandrocp/lumis/pull/1434)
- bound the query match limit so capture iteration stays linear, and make it configurable - [#1425](https://github.com/leandrocp/lumis/pull/1425) by @ericmj
- keep light-dark() to the colors it can express - [#1444](https://github.com/leandrocp/lumis/pull/1444)
- BREAKING: return an exception from Lumis.highlight/2 instead of a string - [#1499](https://github.com/leandrocp/lumis/pull/1499)
- BREAKING: report a full Wasm store as its own parser failure - [#1507](https://github.com/leandrocp/lumis/pull/1507)


### Code Refactoring

- BREAKING: re-export lumis-core's formatters from lumis - [#1387](https://github.com/leandrocp/lumis/pull/1387)
- BREAKING: inline annotation event fields - [#1441](https://github.com/leandrocp/lumis/pull/1441)
- BREAKING: nest the render limits under one budget option - [#1526](https://github.com/leandrocp/lumis/pull/1526)


### Documentation

- migrate documentation to Fumadocs - [#1445](https://github.com/leandrocp/lumis/pull/1445)
- say how a lock reaches a release - [#1483](https://github.com/leandrocp/lumis/pull/1483)
- say the generated Dockerfile needs no changes - [#1497](https://github.com/leandrocp/lumis/pull/1497)
- update parser package npm and hex templates - [#1498](https://github.com/leandrocp/lumis/pull/1498)


### Features

- update generated themes - [#1358](https://github.com/leandrocp/lumis/pull/1358)
- add Token themes - [#1365](https://github.com/leandrocp/lumis/pull/1365)
- BREAKING: introduce annotations - [#1100](https://github.com/leandrocp/lumis/pull/1100)
- HTML formatter helpers - [#1377](https://github.com/leandrocp/lumis/pull/1377)
- ANSI formatter helpers - [#1388](https://github.com/leandrocp/lumis/pull/1388)
- export the same helpers across runtimes - [#1396](https://github.com/leandrocp/lumis/pull/1396)
- BREAKING: render line highlighting as built-in decoration events - [#1398](https://github.com/leandrocp/lumis/pull/1398)
- BREAKING: render line numbers from the line decoration - [#1411](https://github.com/leandrocp/lumis/pull/1411)
- theme line number gutters - [#1431](https://github.com/leandrocp/lumis/pull/1431)
- support HTML tag attributes - [#1436](https://github.com/leandrocp/lumis/pull/1436)
- expose rainbow brackets as decorations - [#1439](https://github.com/leandrocp/lumis/pull/1439)
- manage and enforce lumis-lock.toml with mix lumis.* - [#1479](https://github.com/leandrocp/lumis/pull/1479)
- bound a render with a time limit - [#1478](https://github.com/leandrocp/lumis/pull/1478)
- rename the cache verb to download - [#1481](https://github.com/leandrocp/lumis/pull/1481)
- BREAKING: parsers from Hex deps - [#1486](https://github.com/leandrocp/lumis/pull/1486)
- BREAKING: load only installed parsers - [#1489](https://github.com/leandrocp/lumis/pull/1489)
- BREAKING: remove the runtime parser download from the Elixir and Node libraries - [#1510](https://github.com/leandrocp/lumis/pull/1510)


### Performance

- coalesce same-scope highlight spans - [#1459](https://github.com/leandrocp/lumis/pull/1459)


### Testing

- stress testing across runtimes - [#1446](https://github.com/leandrocp/lumis/pull/1446)

## [0.8.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.7.0...hex-lumis/v0.8.0) (2026-09-03)


### Code Refactoring

- keep one copy of each test parser - [#1288](https://github.com/leandrocp/lumis/pull/1288)


### Documentation

- showcase page - [#1141](https://github.com/leandrocp/lumis/pull/1141)
- document Nix builds - [#1314](https://github.com/leandrocp/lumis/pull/1314)


### Features

- highlight code inside diff hunks - [#1284](https://github.com/leandrocp/lumis/pull/1284)
- update generated themes - [#1293](https://github.com/leandrocp/lumis/pull/1293)
- name the highlight options in every runtime - [#1289](https://github.com/leandrocp/lumis/pull/1289)
- update generated themes - [#1307](https://github.com/leandrocp/lumis/pull/1307)
- BREAKING: require Elixir 1.15 - [#1338](https://github.com/leandrocp/lumis/pull/1338)
- update generated themes - [#1343](https://github.com/leandrocp/lumis/pull/1343)

## [0.7.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.6.3...hex-lumis/v0.7.0) (2026-08-13)

### Bug Fixes

- BREAKING: align the default theme on none across runtimes - [#1142](https://github.com/leandrocp/lumis/pull/1142)
- pin lumis crate requirements to the workspace version - [#1140](https://github.com/leandrocp/lumis/pull/1140)
- highlight lines in light-dark() mode - [#1260](https://github.com/leandrocp/lumis/pull/1260)
- resolve compatible WASM package versions - [#1263](https://github.com/leandrocp/lumis/pull/1263)
- resolve one data directory across every runtime - [#1264](https://github.com/leandrocp/lumis/pull/1264)
- align the public API across Rust, the CLI, Elixir and JavaScript - [#1266](https://github.com/leandrocp/lumis/pull/1266)

### Documentation

- add deployment guide - [#1268](https://github.com/leandrocp/lumis/pull/1268)
- add release migration steps - [#1272](https://github.com/leandrocp/lumis/pull/1272)

### Features

- update generated themes - [#1122](https://github.com/leandrocp/lumis/pull/1122)
- unify dynamic WASM language loading - [#1099](https://github.com/leandrocp/lumis/pull/1099)
- BREAKING: one vocabulary for the language and theme catalog, in every runtime - [#1269](https://github.com/leandrocp/lumis/pull/1269)
- mirror precompiled NIFs to Cloudflare R2 - [#1270](https://github.com/leandrocp/lumis/pull/1270)
- warm-up parsers - [#1273](https://github.com/leandrocp/lumis/pull/1273)

### Performance

- prepare large parser bundles concurrently - [#1271](https://github.com/leandrocp/lumis/pull/1271)

### Breaking changes

**Load languages on-demand**

No changes are required but it's recommended to warm-up parsers to avoid slow first requests.

See https://lumis.hexdocs.pm/deployment.html

**Removed default `onedark` theme**

Add `theme: "onedark"` to `:html_inline` and `:terminal` to keep old colors.

**Align Theme and Language APIs**

1. Replace `Lumis.available_languages()["elixir"]` with `Lumis.Languages.get("elixir")`.
2. Get theme names with `Enum.map(Lumis.available_themes(), & &1.name)`.

## [0.6.3](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.6.2...hex-lumis/v0.6.3) (2026-07-23)


### Bug Fixes

- prevent query capture list pool overflow on large inputs - [#1028](https://github.com/leandrocp/lumis/pull/1028) by @ericmj
- keep Elixir NIF lockfile portable - [#1029](https://github.com/leandrocp/lumis/pull/1029)
- haskell heap corruption on aarch64-linux - [#1086](https://github.com/leandrocp/lumis/pull/1086) by @ericmj

## [0.6.2](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.6.1...hex-lumis/v0.6.2) (2026-07-08)


### Features

- update generated themes - [#992](https://github.com/leandrocp/lumis/pull/992)
- update jinja and r langs - [#993](https://github.com/leandrocp/lumis/pull/993)

## [0.6.1](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.6.0...hex-lumis/v0.6.1) (2026-07-03)


### Bug Fixes

- preserve curly braces - [#982](https://github.com/leandrocp/lumis/pull/982)
- themes issues - [#977](https://github.com/leandrocp/lumis/pull/977) by @Fosox

## [0.6.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.5.0...hex-lumis/v0.6.0) (2026-06-12)

### ⚠ BREAKING CHANGES

- adopt the `l-` prefix on token class [#952](https://github.com/leandrocp/lumis/pull/952)

### Bug Fixes

- use vim.pack to update themes - [#751](https://github.com/leandrocp/lumis/pull/751)
- fix build for glimmer and fortran

### Features

- rainbow brackets - [#949](https://github.com/leandrocp/lumis/pull/949)
- css stylesheet builder - [#951](https://github.com/leandrocp/lumis/pull/951)

## [0.5.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.4.0...hex-lumis/v0.5.0) (2026-04-22)

### Bug Fixes

- remove stale gleam query node name causing `QueryError` - [#718](https://github.com/leandrocp/lumis/pull/718) by @stefanobaghino

### Features

- terminal: add bg color and width options - [#713](https://github.com/leandrocp/lumis/pull/713) by @Gazler
- terminal: add background theme option - [#723](https://github.com/leandrocp/lumis/pull/723)

## [0.4.0](https://github.com/leandrocp/lumis/compare/hex-lumis/v0.3.0...hex-lumis/v0.4.0) (2026-04-18)

### Bug Fixes

- BREAKING: rename `formatter` -> `formatters` - [#678](https://github.com/leandrocp/lumis/pull/678)

### Documentation

- elixir examples
- move runnable examples into package dirs - [#709](https://github.com/leandrocp/lumis/pull/709)

### Features

- align `lang` -> `language` names - [#591](https://github.com/leandrocp/lumis/pull/591)

## [0.3.0](https://github.com/leandrocp/lumis/compare/elixir@v0.2.0...elixir@v0.3.0) (2026-04-05)

### Features

* align formatters to accept `:language`  ([#572](https://github.com/leandrocp/lumis/issues/572)) ([0c6e569](https://github.com/leandrocp/lumis/commit/0c6e569fa4918a2962a61cea47715e6f0b762ec2))

### Code Refactoring

* improve formatter internals ([#570](https://github.com/leandrocp/lumis/issues/570)) ([c811832](https://github.com/leandrocp/lumis/commit/c811832c808c50f0ab6603c70d5403813e06476d))


### Code Refactoring

* improve formatter internals ([#570](https://github.com/leandrocp/lumis/issues/570)) ([c811832](https://github.com/leandrocp/lumis/commit/c811832c808c50f0ab6603c70d5403813e06476d))

## [0.2.0](https://github.com/leandrocp/lumis/compare/elixir@v0.1.2...elixir@v0.2.0) (2026-04-02)


### ⚠ BREAKING CHANGES

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521))

### Features

* add 135 themes ([#483](https://github.com/leandrocp/lumis/issues/483)) ([26b9d84](https://github.com/leandrocp/lumis/commit/26b9d84f096e5d9dd5064cf816f794fd578f5adf))
* add 42 new languages ([#467](https://github.com/leandrocp/lumis/issues/467)) ([9bacc46](https://github.com/leandrocp/lumis/commit/9bacc46552597f0b7ee5c3b8adde3bfc321a2097))
* add bbcode_scoped formatter to Elixir and Javascript ([#478](https://github.com/leandrocp/lumis/issues/478)) ([1a34357](https://github.com/leandrocp/lumis/commit/1a343574b0239b5100d6b170124b586b0aabecfe))


### Bug Fixes

* include unnamed children in range ([#430](https://github.com/leandrocp/lumis/issues/430)) ([782bfaa](https://github.com/leandrocp/lumis/commit/782bfaaf4ac86fd287541fcd1307157060846ffc))
* isolate elixir nif from rust release workspace ([#528](https://github.com/leandrocp/lumis/issues/528)) ([da1c6d1](https://github.com/leandrocp/lumis/commit/da1c6d127850ebc33697a502577e0b6c968e9825))


### Miscellaneous Chores

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521)) ([ad9a567](https://github.com/leandrocp/lumis/commit/ad9a5679e94032e153eb7d997f2c1577479ec812))

## 0.1.2 - 2026-03-04

### Fixed
- Use published `lumis` crate

## 0.1.1 - 2026-02-19

### Changed
- Add language nushell (started by @c4lliope)
- Rename CSS class from `athl` to `lumis` for consistency with the project name
- Rename CSS class from `athl-themes` to `lumis-themes` for multi-theme formatter
- Change default CSS variable prefix from `--athl` to `--lumis`

## 0.1.0 - 2026-01-27

First release of `lumis`, a renamed version of the `autumn` package.

### Migration from autumn

Update your `mix.exs`:

```elixir
# Before
{:autumn, "~> 0.6"}

# After
{:lumis, "~> 0.1"}
```

Update your imports:

```elixir
# Before
alias Autumn
alias Autumn.Theme

# After
alias Lumis
alias Lumis.Theme
```
