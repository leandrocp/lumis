## [0.10.17](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.16...npm-lumis/v0.10.17) (2027-01-02)

### Features

- **rust:** Add outline() for TypeScript, TSX and JavaScript in [\#2380](https://github.com/leandrocp/lumis/pull/2380)
- **javascript:** Add outline() in [\#2381](https://github.com/leandrocp/lumis/pull/2381)
- **queries:** Outline Python, Go, Rust, Java and Elixir in [\#2383](https://github.com/leandrocp/lumis/pull/2383)
- Add containers, comment lines and ExUnit tests to outline() in [\#2384](https://github.com/leandrocp/lumis/pull/2384)
- **rust:** Highlight only the lines you name in [\#2387](https://github.com/leandrocp/lumis/pull/2387)
- Say whether a language has an outline query in [\#2396](https://github.com/leandrocp/lumis/pull/2396)
- **javascript:** Highlight only the lines you name in [\#2389](https://github.com/leandrocp/lumis/pull/2389)
- **elixir:** List the definitions in a source with outline/2 in [\#2397](https://github.com/leandrocp/lumis/pull/2397)
- **queries:** Name functions in outline() by what they are assigned to in [\#2402](https://github.com/leandrocp/lumis/pull/2402)
- **elixir:** Highlight only the lines you name in [\#2392](https://github.com/leandrocp/lumis/pull/2392)
- Add guess_file to detect a language from a file in [\#2406](https://github.com/leandrocp/lumis/pull/2406)

### Bug Fixes

- **rust:** Keep the colors of every injected hunk in a diff in [\#2385](https://github.com/leandrocp/lumis/pull/2385)
- **js:** Color every line of a repeated capture in web-tree-sitter in [\#2401](https://github.com/leandrocp/lumis/pull/2401)
- **js:** Check the formatter option test for type errors in [\#2400](https://github.com/leandrocp/lumis/pull/2400)
- **js:** Keep web-tree-sitter linear in the number of injected layers in [\#2403](https://github.com/leandrocp/lumis/pull/2403)

### Performance

- **rust:** Query only the lines a highlight is limited to in [\#2388](https://github.com/leandrocp/lumis/pull/2388)
- **rust:** Highlight scattered lines no slower than the whole file in [\#2390](https://github.com/leandrocp/lumis/pull/2390)

### Documentation

- Add the agent skill to package READMEs in [\#2371](https://github.com/leandrocp/lumis/pull/2371)

### Testing

- Check the highlight options of every runtime against one manifest in [\#2391](https://github.com/leandrocp/lumis/pull/2391)

## [0.10.16](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.15...npm-lumis/v0.10.16) (2026-12-31)

### Features

- Update lang nim in [\#2358](https://github.com/leandrocp/lumis/pull/2358)

### Bug Fixes

- **cli:** Warn when --force cannot update a language's queries in [\#2349](https://github.com/leandrocp/lumis/pull/2349)
- **formatters:** Write the light color before each light-dark() color in [\#2354](https://github.com/leandrocp/lumis/pull/2354)
- Download parsers larger than 10 MB in [\#2362](https://github.com/leandrocp/lumis/pull/2362)

## [0.10.15](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.14...npm-lumis/v0.10.15) (2026-12-30)

### Bug Fixes

- Apply new language queries beside any comment parser in [\#2330](https://github.com/leandrocp/lumis/pull/2330)

## [0.10.14](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.13...npm-lumis/v0.10.14) (2026-12-30)

### Features

- Add a common language bundle in [\#2289](https://github.com/leandrocp/lumis/pull/2289)
- **themes:** Update themes in [\#2283](https://github.com/leandrocp/lumis/pull/2283)
- Read queries from a queries package in [\#2301](https://github.com/leandrocp/lumis/pull/2301)
- Import queries in npm parser packages in [\#2303](https://github.com/leandrocp/lumis/pull/2303)
- **cli:** Download queries with parsers in [\#2304](https://github.com/leandrocp/lumis/pull/2304)
- **languages:** Add Blood in [\#2317](https://github.com/leandrocp/lumis/pull/2317)

### Bug Fixes

- Highlight each file in a diff as its own language in [\#2310](https://github.com/leandrocp/lumis/pull/2310)

### Documentation

- Say what Lumis does in page titles, descriptions and package metadata in [\#2275](https://github.com/leandrocp/lumis/pull/2275)
- **javascript:** Show working import maps in [\#2313](https://github.com/leandrocp/lumis/pull/2313)

## [0.10.13](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.12...npm-lumis/v0.10.13) (2026-12-23)

### Features

- **themes:** Update themes in [\#2226](https://github.com/leandrocp/lumis/pull/2226)
- **themes:** Update themes in [\#2250](https://github.com/leandrocp/lumis/pull/2250)
- Update default queries and lang csharp in [\#2249](https://github.com/leandrocp/lumis/pull/2249)

### Code Refactoring

- **javascript:** Stop publishing the @lumis-sh/lumis-native selector in [\#2220](https://github.com/leandrocp/lumis/pull/2220)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.3 in [\#2222](https://github.com/leandrocp/lumis/pull/2222)

## [0.10.12](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.11...npm-lumis/v0.10.12) (2026-12-13)

### Features

- **languages:** Add rendered man page support by @lanej in [\#2199](https://github.com/leandrocp/lumis/pull/2199)
- List the CSS variables a multi-theme formatter writes in [\#2212](https://github.com/leandrocp/lumis/pull/2212)

### Bug Fixes

- Register boolean.true and boolean.false highlight scopes in [\#2191](https://github.com/leandrocp/lumis/pull/2191)

## [0.10.11](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.10...npm-lumis/v0.10.11) (2026-12-03)

### Features

- **themes:** Update themes in [\#2140](https://github.com/leandrocp/lumis/pull/2140)
- **core:** Parse code fence meta in lumis-core in [\#2072](https://github.com/leandrocp/lumis/pull/2072)

### Bug Fixes

- **rust:** Compile lumis for wasm32-wasip1-threads in [\#2123](https://github.com/leandrocp/lumis/pull/2123)

## [0.10.10](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.9...npm-lumis/v0.10.10) (2026-11-23)

### Features

- **themes:** Update themes in [\#2110](https://github.com/leandrocp/lumis/pull/2110)

## [0.10.9](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.8...npm-lumis/v0.10.9) (2026-11-21)

### Features

- **themes:** Update themes in [\#2075](https://github.com/leandrocp/lumis/pull/2075)
- **languages:** Add Carve support by @paradox460 in [\#2087](https://github.com/leandrocp/lumis/pull/2087)

## [0.10.8](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.7...npm-lumis/v0.10.8) (2026-11-13)

### Features

- **themes:** Update themes in [\#2038](https://github.com/leandrocp/lumis/pull/2038)
- Update lang perl in [\#2040](https://github.com/leandrocp/lumis/pull/2040)
- Update lang matlab in [\#2039](https://github.com/leandrocp/lumis/pull/2039)
- Update lang scala in [\#2037](https://github.com/leandrocp/lumis/pull/2037)
- **bundles:** Add eight parsers back to wasm-bundle-full in [\#2055](https://github.com/leandrocp/lumis/pull/2055)
- **sql:** Update the parser to tree-sitter-sequel 0.3.13 in [\#2065](https://github.com/leandrocp/lumis/pull/2065)

### Bug Fixes

- **javascript:** Load a catalog language by alias before its id in [\#2053](https://github.com/leandrocp/lumis/pull/2053)
- **haskell:** Build from the tree-sitter-haskell 0.24.1 crate in [\#2062](https://github.com/leandrocp/lumis/pull/2062)

### Code Refactoring

- **protobuf:** Build from the tree-sitter-proto 0.6.0 crate in [\#2063](https://github.com/leandrocp/lumis/pull/2063)
- **perl:** Build from the ts-parser-perl 2.0.4 crate in [\#2064](https://github.com/leandrocp/lumis/pull/2064)

### Dependencies

- **kdl:** Build from the tree-sitter-kdl 2.0.0 crate in [\#2066](https://github.com/leandrocp/lumis/pull/2066)

## [0.10.7](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.6...npm-lumis/v0.10.7) (2026-11-08)

### Features

- Update lang swift in [\#1689](https://github.com/leandrocp/lumis/pull/1689)

## [0.10.6](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.5...npm-lumis/v0.10.6) (2026-11-07)

### Dependencies

- Upgrade Tree-sitter runtimes to 0.27.2 in [\#2022](https://github.com/leandrocp/lumis/pull/2022)

## [0.10.5](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.4...npm-lumis/v0.10.5) (2026-11-07)

### Bug Fixes

- **rust:** Support Jinja 0.13.1 grammar in [\#2010](https://github.com/leandrocp/lumis/pull/2010)

### Code Refactoring

- **rust:** Share the highlight inspection between dump and tools in [\#2014](https://github.com/leandrocp/lumis/pull/2014)

## [0.10.4](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.3...npm-lumis/v0.10.4) (2026-11-05)

### Documentation

- Promote Edge / Workers to the eighth runtime in [\#1989](https://github.com/leandrocp/lumis/pull/1989)

## [0.10.3](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.2...npm-lumis/v0.10.3) (2026-11-05)

### Features

- **themes:** Add a JSON Schema for theme files
- Update lang clojure in [\#1957](https://github.com/leandrocp/lumis/pull/1957)
- Update lang cmake in [\#1958](https://github.com/leandrocp/lumis/pull/1958)
- Update lang powershell in [\#1959](https://github.com/leandrocp/lumis/pull/1959)
- Update lang perl in [\#1960](https://github.com/leandrocp/lumis/pull/1960)
- Update lang scala in [\#1961](https://github.com/leandrocp/lumis/pull/1961)
- **bundles:** Cap wasm-bundle-full at 64 MB of Wasm store memory in [\#1968](https://github.com/leandrocp/lumis/pull/1968)
- **languages:** Add Bend support in [\#1965](https://github.com/leandrocp/lumis/pull/1965)
- **javascript:** Run on Cloudflare Workers and Vercel Edge in [\#1966](https://github.com/leandrocp/lumis/pull/1966)
- **themes:** Version the theme schema and document theme files
- **languages:** Add Lean support in [\#1978](https://github.com/leandrocp/lumis/pull/1978)
- **themes:** Update themes in [\#1984](https://github.com/leandrocp/lumis/pull/1984)

### Bug Fixes

- **rust:** Compile vendored parsers as UTF-8 on MSVC in [\#1975](https://github.com/leandrocp/lumis/pull/1975)
- **javascript:** Publish $schema in theme packages and enforce it

### Performance

- **javascript:** Decode runtime Wasm lazily in [\#1964](https://github.com/leandrocp/lumis/pull/1964)

### Testing

- **javascript:** Type the published-themes check with the lumis Theme

## [0.10.2](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.1...npm-lumis/v0.10.2) (2026-10-31)

### Features

- **integrations:** Highlight inline code behind an inlineCode option in [\#1940](https://github.com/leandrocp/lumis/pull/1940)

### Bug Fixes

- **runtime:** Nest spans that cross an injected layer's span in [\#1951](https://github.com/leandrocp/lumis/pull/1951)

## [0.10.1](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.10.0...npm-lumis/v0.10.1) (2026-10-28)

### Features

- **formatters:** Drop italic arguments from Rust HTML helpers in [\#1909](https://github.com/leandrocp/lumis/pull/1909)
- **cli:** Load custom theme files and document generation in [\#1912](https://github.com/leandrocp/lumis/pull/1912)
- **themes:** Add MIT Nord and Nordern colorschemes in [\#1911](https://github.com/leandrocp/lumis/pull/1911)

## [0.10.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.5...npm-lumis/v0.10.0) (2026-10-28)

### Features

- **languages:** Add Slim and Django templates in [\#1860](https://github.com/leandrocp/lumis/pull/1860)
- **rust:** **Breaking:** Add Theme.license in [\#1880](https://github.com/leandrocp/lumis/pull/1880)
- Update lang markdown in [\#1884](https://github.com/leandrocp/lumis/pull/1884)
- **languages:** Add TLA+ and PlusCal support in [\#1888](https://github.com/leandrocp/lumis/pull/1888)
- **themes:** Transform styles across Rust, Elixir and JavaScript
- **themes:** Transform styles across Rust, Elixir and JavaScript in [\#1890](https://github.com/leandrocp/lumis/pull/1890)

### Bug Fixes

- **themes:** Remove copyleft and unlicensed themes in [\#1874](https://github.com/leandrocp/lumis/pull/1874)
- **themes:** Record each theme's license at extraction in [\#1879](https://github.com/leandrocp/lumis/pull/1879)
- **themes:** Name each theme's license in CSS and listings in [\#1881](https://github.com/leandrocp/lumis/pull/1881)
- **themes:** Ship the theme notice and license files in every package in [\#1882](https://github.com/leandrocp/lumis/pull/1882)
- **build:** Build themes before checking package interoperability
- **formatters:** Respect theme italics and deprecate rendering switches in [\#1891](https://github.com/leandrocp/lumis/pull/1891)
- Address theme italic review follow-ups in [\#1892](https://github.com/leandrocp/lumis/pull/1892)

## [0.9.5](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.4...npm-lumis/v0.9.5) (2026-10-23)

### Features

- **themes:** Expose closest across Rust, JavaScript, and Elixir in [\#1750](https://github.com/leandrocp/lumis/pull/1750)
- **api:** Align public language and theme modules in [\#1752](https://github.com/leandrocp/lumis/pull/1752)
- **themes:** Update themes in [\#1767](https://github.com/leandrocp/lumis/pull/1767)
- Update lang php in [\#1768](https://github.com/leandrocp/lumis/pull/1768)
- Update lang erlang in [\#1766](https://github.com/leandrocp/lumis/pull/1766)
- Update lang graphql in [\#1765](https://github.com/leandrocp/lumis/pull/1765)
- Update lang dart in [\#1799](https://github.com/leandrocp/lumis/pull/1799)
- Update lang hurl in [\#1800](https://github.com/leandrocp/lumis/pull/1800)
- **themes:** Update themes in [\#1802](https://github.com/leandrocp/lumis/pull/1802)
- Update lang scala in [\#1801](https://github.com/leandrocp/lumis/pull/1801)
- Update lang scheme in [\#1803](https://github.com/leandrocp/lumis/pull/1803)
- Decode Elixir options in lumis-core for every NIF
- Expose parser identities in language metadata in [\#1811](https://github.com/leandrocp/lumis/pull/1811)
- Word-level diff highlighting in [\#1807](https://github.com/leandrocp/lumis/pull/1807)
- **themes:** Style changed diff words in theme stylesheets in [\#1808](https://github.com/leandrocp/lumis/pull/1808)
- **themes:** Extract diff word colors into theme JSON in [\#1837](https://github.com/leandrocp/lumis/pull/1837)
- **javascript:** Instantiate browser parsers synchronously and run staged parsers in WebKit in [\#1845](https://github.com/leandrocp/lumis/pull/1845)
- **themes:** Record each theme's source licence and ship a NOTICE in [\#1844](https://github.com/leandrocp/lumis/pull/1844)

### Bug Fixes

- Use theme names for multi-theme HTML classes in [\#1748](https://github.com/leandrocp/lumis/pull/1748)
- Restore groovy and hurl in [\#1788](https://github.com/leandrocp/lumis/pull/1788)
- Add missing queries  in [\#1786](https://github.com/leandrocp/lumis/pull/1786)
- **sql:** Update lang sql in [\#1804](https://github.com/leandrocp/lumis/pull/1804)
- Inherit enclosing styles in token and terminal output by @ampagent
- **javascript:** Clarify unknown language errors in [\#1810](https://github.com/leandrocp/lumis/pull/1810)
- **bundles:** Require the parser series mise.toml pins in [\#1828](https://github.com/leandrocp/lumis/pull/1828)
- **javascript:** Update standalone examples for installed parsers in [\#1813](https://github.com/leandrocp/lumis/pull/1813)

### Performance

- **terminal:** Inherit enclosing styles in token and terminal output in [\#1806](https://github.com/leandrocp/lumis/pull/1806)
- **core:** Cache opening span tags and stop cloning events per line in [\#1843](https://github.com/leandrocp/lumis/pull/1843)
- **runtime:** Compile languages' queries in parallel and once per grammar in [\#1842](https://github.com/leandrocp/lumis/pull/1842)

### Code Refactoring

- Preserve Lumis wire conversion and bound raw option errors

### Documentation

- Clean up API documentation in [\#1763](https://github.com/leandrocp/lumis/pull/1763)
- Link the crate docs to the languages reference in [\#1789](https://github.com/leandrocp/lumis/pull/1789)
- **languages:** List the languages each language can inject in [\#1841](https://github.com/leandrocp/lumis/pull/1841)

### Testing

- **rust:** Keep shared fixtures outside packaged unit tests by @ampagent
- Compare the decoy's parent as a Path
- **javascript:** Load staged parser packages through Vite 8 in Chromium in [\#1817](https://github.com/leandrocp/lumis/pull/1817)
- **conformance:** Pin when a render returns at its time limit in [\#1814](https://github.com/leandrocp/lumis/pull/1814)

## [0.9.4](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.3...npm-lumis/v0.9.4) (2026-10-10)

### Features

- **languages:** Add flutter and golang aliases in [\#1724](https://github.com/leandrocp/lumis/pull/1724)

### Bug Fixes

- **cli:** Choose readable themes from terminal colors in [\#1733](https://github.com/leandrocp/lumis/pull/1733)

### Dependencies

- Upgrade Tree-sitter to 0.27.1 in [\#1739](https://github.com/leandrocp/lumis/pull/1739)

## [0.9.3](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.2...npm-lumis/v0.9.3) (2026-10-06)

### Features

- Update lang haskell in [\#1688](https://github.com/leandrocp/lumis/pull/1688)

### Bug Fixes

- **ci:** Check queries only against parsers built from languages.toml in [\#1690](https://github.com/leandrocp/lumis/pull/1690)
- Treat a zero time_limit budget in Rust as no limit in [\#1694](https://github.com/leandrocp/lumis/pull/1694)
- Return plain events when a Rust render runs out of time in [\#1696](https://github.com/leandrocp/lumis/pull/1696)
- **javascript:** Stop Wasm query work once the time limit passes in [\#1697](https://github.com/leandrocp/lumis/pull/1697)
- **elixir:** Match defmodule do highlighting in [\#1707](https://github.com/leandrocp/lumis/pull/1707)
- **ci:** Update every committed lockfile from Dependabot in [\#1703](https://github.com/leandrocp/lumis/pull/1703)
- **javascript:** Discover parsers from imported packages in [\#1716](https://github.com/leandrocp/lumis/pull/1716)
- **elixir:** Highlight escaped sigils in linear time in [\#1718](https://github.com/leandrocp/lumis/pull/1718)

### Testing

- Pin time and match limits in the shared conformance fixtures in [\#1698](https://github.com/leandrocp/lumis/pull/1698)

### Dependencies

- Bump tree-sitter 0.27, wasmtime 48, and raise the MSRV to 1.95 in [\#1702](https://github.com/leandrocp/lumis/pull/1702)

## [0.9.2](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.1...npm-lumis/v0.9.2) (2026-10-04)

### Bug Fixes

- **wasm:** Limit bundle dependencies to declared parsers in [\#1668](https://github.com/leandrocp/lumis/pull/1668)
- **javascript:** Correct native injection warning advice in [\#1670](https://github.com/leandrocp/lumis/pull/1670)
- **javascript:** Prevent esm.sh browser initialization failures in [\#1669](https://github.com/leandrocp/lumis/pull/1669)
- **php:** Prevent Wasm heredoc crashes and report parse failures in [\#1672](https://github.com/leandrocp/lumis/pull/1672)
- **javascript:** Load installed parsers in Node's Wasm fallback in [\#1677](https://github.com/leandrocp/lumis/pull/1677)
- Slow Elixir highlighting of long operator chains and nested calls by @ericmj in [\#1679](https://github.com/leandrocp/lumis/pull/1679)
- **wasm:** Check every parser before publishing it in [\#1680](https://github.com/leandrocp/lumis/pull/1680)
- Cancel combined injection queries in [\#1681](https://github.com/leandrocp/lumis/pull/1681)

## [0.9.1](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.9.0...npm-lumis/v0.9.1) (2026-10-02)

### Bug Fixes

- **languages:** Skip env -S and --split-string in shebang detection by @DYNOSuprovo in [\#1639](https://github.com/leandrocp/lumis/pull/1639)
- **javascript:** Drop web-tree-sitter from runtime dependencies in [\#1649](https://github.com/leandrocp/lumis/pull/1649)
- **release:** Separate new changelog entries from history in [\#1661](https://github.com/leandrocp/lumis/pull/1661)

## [0.9.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.8.0...npm-lumis/v0.9.0) (2026-09-29)


### Bug Fixes

- sync detection heuristics with difftastic upstream - [#1539](https://github.com/leandrocp/lumis/pull/1539)
- ship declarations that typecheck with skipLibCheck: false - [#1556](https://github.com/leandrocp/lumis/pull/1556)
- BREAKING: render HTML lines as inline spans with overridable layout CSS - [#1559](https://github.com/leandrocp/lumis/pull/1559)
- keep rainbow brackets in sources with injections - [#1567](https://github.com/leandrocp/lumis/pull/1567)
- parse the whole document in parse_tree after a highlight - [#1572](https://github.com/leandrocp/lumis/pull/1572)
- avoid reopening layers that end at a newline - [#1579](https://github.com/leandrocp/lumis/pull/1579)
- compose annotations in highlight events - [#1578](https://github.com/leandrocp/lumis/pull/1578)
- detect Emacs mode headers without a trailing semicolon - [#1602](https://github.com/leandrocp/lumis/pull/1602)
- detect content after a byte order mark or tab-separated shebang - [#1603](https://github.com/leandrocp/lumis/pull/1603)
- keep web-tree-sitter types out of shipped declarations - [#1604](https://github.com/leandrocp/lumis/pull/1604)
- clearer parser error on Vite 7 dev servers - [#1626](https://github.com/leandrocp/lumis/pull/1626)
- name an outdated parser package passed as a language - [#1630](https://github.com/leandrocp/lumis/pull/1630)


### Code Refactoring

- BREAKING: check parser bytes only where Lumis downloads them - [#1627](https://github.com/leandrocp/lumis/pull/1627)


### Documentation

- show each parser size and memory - [#1532](https://github.com/leandrocp/lumis/pull/1532)
- clarify light-dark color scheme inheritance - [#1571](https://github.com/leandrocp/lumis/pull/1571)
- stop suggesting a bundle for browser injected languages - [#1599](https://github.com/leandrocp/lumis/pull/1599)
- retire the WASM and CDN page - [#1609](https://github.com/leandrocp/lumis/pull/1609)
- preload in a build step with the runtime's own load - [#1611](https://github.com/leandrocp/lumis/pull/1611)


### Features

- recognize 16 more code fence labels - [#1553](https://github.com/leandrocp/lumis/pull/1553)
- allow generating CSS without line layout - [#1566](https://github.com/leandrocp/lumis/pull/1566)
- add an inline structure to the HTML formatters - [#1568](https://github.com/leandrocp/lumis/pull/1568)
- update generated themes - [#1608](https://github.com/leandrocp/lumis/pull/1608)
- update lang gleam - [#1607](https://github.com/leandrocp/lumis/pull/1607)
- BREAKING: import each language from its parser package, and load nothing undeclared - [#1605](https://github.com/leandrocp/lumis/pull/1605)


### Testing

- pin top-level API parity across runtimes with a manifest - [#1547](https://github.com/leandrocp/lumis/pull/1547)
- cover CRLF endings split across highlight events - [#1580](https://github.com/leandrocp/lumis/pull/1580)
- make Rust CI pass on Rust 1.91 and Windows - [#1631](https://github.com/leandrocp/lumis/pull/1631)

## [0.8.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.7.1...npm-lumis/v0.8.0) (2026-09-24)


### Bug Fixes

- escape attribute values in the Rust formatters - [#1385](https://github.com/leandrocp/lumis/pull/1385)
- reject a hex colour that is only partly hex - [#1394](https://github.com/leandrocp/lumis/pull/1394)
- BREAKING: make public error enums non-exhaustive - [#1395](https://github.com/leandrocp/lumis/pull/1395)
- BREAKING: preserve source line endings across runtimes - [#1410](https://github.com/leandrocp/lumis/pull/1410)
- preserve code block attributes in plugins - [#1433](https://github.com/leandrocp/lumis/pull/1433)
- bound the query match limit so capture iteration stays linear, and make it configurable - [#1425](https://github.com/leandrocp/lumis/pull/1425) by @ericmj
- slow HTML highlighting and missing colors inside nested elements - [#1435](https://github.com/leandrocp/lumis/pull/1435)
- keep light-dark() to the colors it can express - [#1444](https://github.com/leandrocp/lumis/pull/1444)
- vendor the parser from a fork that stops its runaway scanner - [#1461](https://github.com/leandrocp/lumis/pull/1461)
- BREAKING: return an exception from Lumis.highlight/2 instead of a string - [#1499](https://github.com/leandrocp/lumis/pull/1499)
- BREAKING: report a full Wasm store as its own parser failure - [#1507](https://github.com/leandrocp/lumis/pull/1507)
- drop systemverilog from bundle-full so the bundle can be loaded - [#1509](https://github.com/leandrocp/lumis/pull/1509)


### Code Refactoring

- BREAKING: re-export lumis-core's formatters from lumis - [#1387](https://github.com/leandrocp/lumis/pull/1387)
- BREAKING: inline annotation event fields - [#1441](https://github.com/leandrocp/lumis/pull/1441)
- BREAKING: nest the render limits under one budget option - [#1526](https://github.com/leandrocp/lumis/pull/1526)


### Documentation

- migrate documentation to Fumadocs - [#1445](https://github.com/leandrocp/lumis/pull/1445)
- make TypeScript support explicit across Lumis - [#1453](https://github.com/leandrocp/lumis/pull/1453)


### Features

- update generated themes - [#1358](https://github.com/leandrocp/lumis/pull/1358)
- update lang perl - [#1357](https://github.com/leandrocp/lumis/pull/1357)
- add Token themes - [#1365](https://github.com/leandrocp/lumis/pull/1365)
- update lang protobuf - [#1356](https://github.com/leandrocp/lumis/pull/1356)
- BREAKING: introduce annotations - [#1100](https://github.com/leandrocp/lumis/pull/1100)
- HTML formatter helpers - [#1377](https://github.com/leandrocp/lumis/pull/1377)
- ANSI formatter helpers - [#1388](https://github.com/leandrocp/lumis/pull/1388)
- export the same helpers across runtimes - [#1396](https://github.com/leandrocp/lumis/pull/1396)
- BREAKING: render line highlighting as built-in decoration events - [#1398](https://github.com/leandrocp/lumis/pull/1398)
- update lang ocaml - [#1416](https://github.com/leandrocp/lumis/pull/1416)
- update lang cmake - [#1414](https://github.com/leandrocp/lumis/pull/1414)
- update lang fsharp - [#1412](https://github.com/leandrocp/lumis/pull/1412)
- update lang kdl - [#1415](https://github.com/leandrocp/lumis/pull/1415)
- BREAKING: render line numbers from the line decoration - [#1411](https://github.com/leandrocp/lumis/pull/1411)
- theme line number gutters - [#1431](https://github.com/leandrocp/lumis/pull/1431)
- support HTML tag attributes - [#1436](https://github.com/leandrocp/lumis/pull/1436)
- expose rainbow brackets as decorations - [#1439](https://github.com/leandrocp/lumis/pull/1439)
- update lang systemverilog - [#1457](https://github.com/leandrocp/lumis/pull/1457)
- add lumis-lock.toml to pin parser versions - [#1477](https://github.com/leandrocp/lumis/pull/1477)
- manage and enforce lumis-lock.toml with mix lumis.* - [#1479](https://github.com/leandrocp/lumis/pull/1479)
- bound a render with a time limit - [#1478](https://github.com/leandrocp/lumis/pull/1478)
- BREAKING: close the CDN fallback - [#1480](https://github.com/leandrocp/lumis/pull/1480)
- rename the cache verb to download - [#1481](https://github.com/leandrocp/lumis/pull/1481)
- BREAKING: parsers from Hex deps - [#1486](https://github.com/leandrocp/lumis/pull/1486)
- BREAKING: load only installed parsers - [#1489](https://github.com/leandrocp/lumis/pull/1489)
- BREAKING: remove the runtime parser download from the Elixir and Node libraries - [#1510](https://github.com/leandrocp/lumis/pull/1510)
- BREAKING: generate the wasm bundle packages instead of committing them - [#1513](https://github.com/leandrocp/lumis/pull/1513)


### Performance

- coalesce same-scope highlight spans - [#1459](https://github.com/leandrocp/lumis/pull/1459)


### Testing

- stress testing across runtimes - [#1446](https://github.com/leandrocp/lumis/pull/1446)

## [0.7.1](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.7.0...npm-lumis/v0.7.1) (2026-09-03)


### Code Refactoring

- keep one copy of each test parser - [#1288](https://github.com/leandrocp/lumis/pull/1288)


### Features

- highlight code inside diff hunks - [#1284](https://github.com/leandrocp/lumis/pull/1284)
- update lang diff - [#1290](https://github.com/leandrocp/lumis/pull/1290)
- update generated themes - [#1293](https://github.com/leandrocp/lumis/pull/1293)
- update lang graphql - [#1292](https://github.com/leandrocp/lumis/pull/1292)
- name the highlight options in every runtime - [#1289](https://github.com/leandrocp/lumis/pull/1289)
- update lang racket - [#1306](https://github.com/leandrocp/lumis/pull/1306)
- update generated themes - [#1307](https://github.com/leandrocp/lumis/pull/1307)
- update lang tcl - [#1294](https://github.com/leandrocp/lumis/pull/1294)
- opt into rainbow brackets from the flat token iterator - [#1333](https://github.com/leandrocp/lumis/pull/1333)
- update lang protobuf - [#1345](https://github.com/leandrocp/lumis/pull/1345)
- update lang matlab - [#1344](https://github.com/leandrocp/lumis/pull/1344)
- update generated themes - [#1343](https://github.com/leandrocp/lumis/pull/1343)
- update lang graphql - [#1342](https://github.com/leandrocp/lumis/pull/1342)

## [0.7.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.6.1...npm-lumis/v0.7.0) (2026-08-13)

### Bug Fixes

- vendor strict-aliasing-unsafe parsers - [#1117](https://github.com/leandrocp/lumis/pull/1117)
- BREAKING: align the default theme on none across runtimes - [#1142](https://github.com/leandrocp/lumis/pull/1142)
- pin lumis crate requirements to the workspace version - [#1140](https://github.com/leandrocp/lumis/pull/1140)
- resolve the theme asset paths the docs document - [#1143](https://github.com/leandrocp/lumis/pull/1143)
- render attribute-less spans consistently - [#1259](https://github.com/leandrocp/lumis/pull/1259)
- highlight lines in light-dark() mode - [#1260](https://github.com/leandrocp/lumis/pull/1260)
- validate boundary data - [#1262](https://github.com/leandrocp/lumis/pull/1262)
- resolve compatible WASM package versions - [#1263](https://github.com/leandrocp/lumis/pull/1263)
- resolve one data directory across every runtime - [#1264](https://github.com/leandrocp/lumis/pull/1264)
- align the public API across Rust, the CLI, Elixir and JavaScript - [#1266](https://github.com/leandrocp/lumis/pull/1266)

### Documentation

- add release migration steps - [#1272](https://github.com/leandrocp/lumis/pull/1272)

### Features

- update lang fsharp - [#1101](https://github.com/leandrocp/lumis/pull/1101)
- update lang erlang - [#1105](https://github.com/leandrocp/lumis/pull/1105)
- update generated themes - [#1122](https://github.com/leandrocp/lumis/pull/1122)
- unify dynamic WASM language loading - [#1099](https://github.com/leandrocp/lumis/pull/1099)
- update lang wat - [#1125](https://github.com/leandrocp/lumis/pull/1125)
- update lang terraform - [#1124](https://github.com/leandrocp/lumis/pull/1124)
- update lang fsharp - [#1121](https://github.com/leandrocp/lumis/pull/1121)
- update lang csv - [#1120](https://github.com/leandrocp/lumis/pull/1120)
- update lang jinja_inline - [#1119](https://github.com/leandrocp/lumis/pull/1119)
- update lang scala - [#1221](https://github.com/leandrocp/lumis/pull/1221)
- prebuild the addon for musl and Windows arm64 - [#1265](https://github.com/leandrocp/lumis/pull/1265)
- BREAKING: one vocabulary for the language and theme catalog, in every runtime - [#1269](https://github.com/leandrocp/lumis/pull/1269)
- warm-up parsers - [#1273](https://github.com/leandrocp/lumis/pull/1273)

### Performance

- prepare large parser bundles concurrently - [#1271](https://github.com/leandrocp/lumis/pull/1271)

### Breaking changes

**Parser warm-up**

1. Replace `npx lumis-languages-cache ...` with `loadLanguages()`.
2. Use `cacheLanguages()` or `lumis languages cache` to download parsers when needed.

**Invalid formatter options now fail**

1. Give `htmlMultiThemes()` at least one theme.
2. `light-dark()` requires `light` and `dark`.

## [0.6.1](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.6.0...npm-lumis/v0.6.1) (2026-07-23)


### Bug Fixes

- make native runtime opt-in (#1097)

## [0.6.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.5.2...npm-lumis/v0.6.0) (2026-07-23)


### Bug Fixes

- prevent query capture list pool overflow on large inputs - [#1028](https://github.com/leandrocp/lumis/pull/1028) by @ericmj
- haskell heap corruption on aarch64-linux - [#1086](https://github.com/leandrocp/lumis/pull/1086) by @ericmj


### Features

- add mdx language reusing the markdown parser - [#1012](https://github.com/leandrocp/lumis/pull/1012) by @benswift
- upgrade lang qmljs - [#1008](https://github.com/leandrocp/lumis/pull/1008)
- upgrade lang perl - [#1006](https://github.com/leandrocp/lumis/pull/1006)
- upgrade lang elm - [#1005](https://github.com/leandrocp/lumis/pull/1005)
- upgrade lang latex - [#1004](https://github.com/leandrocp/lumis/pull/1004)
- upgrade lang dart - [#1003](https://github.com/leandrocp/lumis/pull/1003)
- add mdx to web-extra - [#1025](https://github.com/leandrocp/lumis/pull/1025)
- upgrade lang cmake - [#1002](https://github.com/leandrocp/lumis/pull/1002)
- update lang systemverilog - [#1082](https://github.com/leandrocp/lumis/pull/1082)
- update lang clojure - [#1080](https://github.com/leandrocp/lumis/pull/1080)
- Lumis JavaScript native (Rust bindings) - [#1083](https://github.com/leandrocp/lumis/pull/1083)

## [0.5.2](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.5.1...npm-lumis/v0.5.2) (2026-07-08)


### Features

- update jinja and r langs - [#993](https://github.com/leandrocp/lumis/pull/993)

## [0.5.1](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.5.0...npm-lumis/v0.5.1) (2026-07-03)


### Bug Fixes

- preserve curly braces - [#982](https://github.com/leandrocp/lumis/pull/982)

## [0.5.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.4.0...npm-lumis/v0.5.0) (2026-06-16)

### ⚠ BREAKING CHANGES

- adopt the `l-` prefix on token class [#952](https://github.com/leandrocp/lumis/pull/952)

### Features

- add toon language - [#734](https://github.com/leandrocp/lumis/pull/734)
- rainbow brackets - [#949](https://github.com/leandrocp/lumis/pull/949)
- css stylesheet builder - [#951](https://github.com/leandrocp/lumis/pull/951)

## [0.4.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.3.0...npm-lumis/v0.4.0) (2026-04-22)

### Bug Fixes

- remove gleam bit_string_segment_option node name - [#718](https://github.com/leandrocp/lumis/pull/718) by @stefanobaghino

### Code Refactoring

- BREAKING: deprecate ANSI iterator helpers in favor of `paint` - [#706](https://github.com/leandrocp/lumis/pull/706)

### Documentation

- move runnable examples into package dirs - [#709](https://github.com/leandrocp/lumis/pull/709)

### Features

- split client and server - [#719](https://github.com/leandrocp/lumis/pull/719)


## [0.3.0](https://github.com/leandrocp/lumis/compare/npm-lumis/v0.2.0...npm-lumis/v0.3.0) (2026-04-09)


### Code Refactoring

- BREAKING: mirror Rust Formatter API ([#703](https://github.com/leandrocp/lumis/pull/703))


### Documentation

- clarify runtime support and rename usage routes

## [0.2.0](https://github.com/leandrocp/lumis/compare/javascript@v0.1.0...javascript@v0.2.0) (2026-04-05)


### ⚠ BREAKING CHANGES

* improve formatter internals ([#570](https://github.com/leandrocp/lumis/issues/570))

### Features

* language bundles ([#556](https://github.com/leandrocp/lumis/issues/556)) ([6e98734](https://github.com/leandrocp/lumis/commit/6e98734c20d8a86384f3e8b8e2b694c40bbb0f12))


### Bug Fixes

* add api-extractor to js package builds ([889bc9c](https://github.com/leandrocp/lumis/commit/889bc9cd082aeaad67a50baa3a389eabb5a6161d))


### Code Refactoring

* improve formatter internals ([#570](https://github.com/leandrocp/lumis/issues/570)) ([c811832](https://github.com/leandrocp/lumis/commit/c811832c808c50f0ab6603c70d5403813e06476d))

## [0.1.0](https://github.com/leandrocp/lumis/compare/javascript@v0.0.2...javascript@v0.1.0) (2026-04-02)


### ⚠ BREAKING CHANGES

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521))

### Bug Fixes

* wasm bundle codegen ([#519](https://github.com/leandrocp/lumis/issues/519)) ([a784f04](https://github.com/leandrocp/lumis/commit/a784f04638b7561906df7b232edf67b1052aefdc))


### Miscellaneous Chores

* bump tree-sitter 0.26 ([#521](https://github.com/leandrocp/lumis/issues/521)) ([ad9a567](https://github.com/leandrocp/lumis/commit/ad9a5679e94032e153eb7d997f2c1577479ec812))

## [0.0.2](https://github.com/leandrocp/lumis/compare/javascript@v0.0.1...javascript@v0.0.2) (2026-03-31)


### Features

* add 135 themes ([#483](https://github.com/leandrocp/lumis/issues/483)) ([26b9d84](https://github.com/leandrocp/lumis/commit/26b9d84f096e5d9dd5064cf816f794fd578f5adf))
* add 42 new languages ([#467](https://github.com/leandrocp/lumis/issues/467)) ([9bacc46](https://github.com/leandrocp/lumis/commit/9bacc46552597f0b7ee5c3b8adde3bfc321a2097))
* add bbcode_scoped formatter to Elixir and Javascript ([#478](https://github.com/leandrocp/lumis/issues/478)) ([1a34357](https://github.com/leandrocp/lumis/commit/1a343574b0239b5100d6b170124b586b0aabecfe))
* add zsh and llvm languages ([#510](https://github.com/leandrocp/lumis/issues/510)) ([fe8bb2c](https://github.com/leandrocp/lumis/commit/fe8bb2ce76634b75ac5624166216112aba56915a))
* introduce lang bundles ([#484](https://github.com/leandrocp/lumis/issues/484)) ([5a30160](https://github.com/leandrocp/lumis/commit/5a30160531fb2509d705fa14af7b10a9343de2c0))
* **javascript:** add withWasm to configure langs ([#481](https://github.com/leandrocp/lumis/issues/481)) ([7e0250c](https://github.com/leandrocp/lumis/commit/7e0250c89bdc257852eaa1f243c48a098b41fd22))
* **javascript:** introduce markdown-it-lumis and rehype-lumis and align lumis api ([#473](https://github.com/leandrocp/lumis/issues/473)) ([9a23b57](https://github.com/leandrocp/lumis/commit/9a23b57141323b7679c8920e4f66ccb4e4351a01))


### Bug Fixes

* add jinja_inline and remove disabled wasm parsers ([#508](https://github.com/leandrocp/lumis/issues/508)) ([4cb4527](https://github.com/leandrocp/lumis/commit/4cb45279783fd0eba25016c219a3a1feb8b09ac1))
* markdown inline injections ([#454](https://github.com/leandrocp/lumis/issues/454)) ([0ec8563](https://github.com/leandrocp/lumis/commit/0ec856302aa7a41dbf78b81eabdd6220db953fba))

## 0.0.1 - 2024-03-23

- Initial release
