## [0.3.0](https://github.com/leandrocp/lumis/compare/maven-lumis/v0.2.2...maven-lumis/v0.3.0) (2027-01-02)

### Features

- Update lang nim in [\#2358](https://github.com/leandrocp/lumis/pull/2358)
- **rust:** Add outline() for TypeScript, TSX and JavaScript in [\#2380](https://github.com/leandrocp/lumis/pull/2380)
- **javascript:** Add outline() in [\#2381](https://github.com/leandrocp/lumis/pull/2381)
- **queries:** Outline Python, Go, Rust, Java and Elixir in [\#2383](https://github.com/leandrocp/lumis/pull/2383)
- Add containers, comment lines and ExUnit tests to outline() in [\#2384](https://github.com/leandrocp/lumis/pull/2384)
- **rust:** Highlight only the lines you name in [\#2387](https://github.com/leandrocp/lumis/pull/2387)
- Say whether a language has an outline query in [\#2396](https://github.com/leandrocp/lumis/pull/2396)
- **javascript:** Highlight only the lines you name in [\#2389](https://github.com/leandrocp/lumis/pull/2389)
- **elixir:** List the definitions in a source with outline/2 in [\#2397](https://github.com/leandrocp/lumis/pull/2397)
- **queries:** Name functions in outline() by what they are assigned to in [\#2402](https://github.com/leandrocp/lumis/pull/2402)
- **java:** List the definitions in a source with outline in [\#2398](https://github.com/leandrocp/lumis/pull/2398)
- **elixir:** Highlight only the lines you name in [\#2392](https://github.com/leandrocp/lumis/pull/2392)
- Add guess_file to detect a language from a file in [\#2406](https://github.com/leandrocp/lumis/pull/2406)

### Bug Fixes

- **Breaking:** Apply new language queries beside any comment parser in [\#2330](https://github.com/leandrocp/lumis/pull/2330)
- **wasm:** Stop the LLVM and Zsh parsers crashing Node 24 and 25 in [\#2336](https://github.com/leandrocp/lumis/pull/2336)
- **cli:** Warn when --force cannot update a language's queries in [\#2349](https://github.com/leandrocp/lumis/pull/2349)
- **formatters:** Write the light color before each light-dark() color in [\#2354](https://github.com/leandrocp/lumis/pull/2354)
- Download parsers larger than 10 MB in [\#2362](https://github.com/leandrocp/lumis/pull/2362)
- **rust:** Keep the colors of every injected hunk in a diff in [\#2385](https://github.com/leandrocp/lumis/pull/2385)
- **languages:** Detect the interpreters GitHub Linguist lists in [\#2405](https://github.com/leandrocp/lumis/pull/2405)

### Performance

- **wasm:** Shrink the SQL parser's memory by two thirds in [\#2359](https://github.com/leandrocp/lumis/pull/2359)
- **wasm:** Halve the Swift parser's memory in [\#2368](https://github.com/leandrocp/lumis/pull/2368)
- **wasm:** Cut the Kotlin parser's memory by 45% in [\#2369](https://github.com/leandrocp/lumis/pull/2369)
- **wasm:** Cut the C# parser's memory by 31% in [\#2370](https://github.com/leandrocp/lumis/pull/2370)
- **rust:** Query only the lines a highlight is limited to in [\#2388](https://github.com/leandrocp/lumis/pull/2388)
- **rust:** Highlight scattered lines no slower than the whole file in [\#2390](https://github.com/leandrocp/lumis/pull/2390)

### Documentation

- Add the agent skill to package READMEs in [\#2371](https://github.com/leandrocp/lumis/pull/2371)
- **languages:** Refresh the Swift, Kotlin and C# parser sizes in [\#2372](https://github.com/leandrocp/lumis/pull/2372)

### Testing

- Check the highlight options of every runtime against one manifest in [\#2391](https://github.com/leandrocp/lumis/pull/2391)

## [0.2.2](https://github.com/leandrocp/lumis/compare/maven-lumis/v0.2.1...maven-lumis/v0.2.2) (2026-12-30)

### Features

- Add a common language bundle in [\#2289](https://github.com/leandrocp/lumis/pull/2289)
- **themes:** Update themes in [\#2283](https://github.com/leandrocp/lumis/pull/2283)
- Update lang csharp in [\#2281](https://github.com/leandrocp/lumis/pull/2281)
- Update lang carve in [\#2282](https://github.com/leandrocp/lumis/pull/2282)
- Update lang lean in [\#2284](https://github.com/leandrocp/lumis/pull/2284)
- Update lang matlab in [\#2285](https://github.com/leandrocp/lumis/pull/2285)
- Update lang swift in [\#2286](https://github.com/leandrocp/lumis/pull/2286)
- Update lang php in [\#2298](https://github.com/leandrocp/lumis/pull/2298)
- Read queries from a queries package in [\#2301](https://github.com/leandrocp/lumis/pull/2301)
- **cli:** Download queries with parsers in [\#2304](https://github.com/leandrocp/lumis/pull/2304)
- **languages:** Add Blood in [\#2317](https://github.com/leandrocp/lumis/pull/2317)
- Update lang julia in [\#2319](https://github.com/leandrocp/lumis/pull/2319)
- Update lang scss in [\#2320](https://github.com/leandrocp/lumis/pull/2320)
- Update lang vim in [\#2321](https://github.com/leandrocp/lumis/pull/2321)
- Update lang comment in [\#2322](https://github.com/leandrocp/lumis/pull/2322)
- Update default queries in [\#2324](https://github.com/leandrocp/lumis/pull/2324)
- Highlight the code in diff -u output in [\#2311](https://github.com/leandrocp/lumis/pull/2311)

### Bug Fixes

- **swift:** Move the Wasm parser to 0.7.6 and color names correctly in [\#2296](https://github.com/leandrocp/lumis/pull/2296)
- Highlight each file in a diff as its own language in [\#2310](https://github.com/leandrocp/lumis/pull/2310)

### Documentation

- Correct install versions, missing-parser behavior and dead links in [\#2268](https://github.com/leandrocp/lumis/pull/2268)
- Say what Lumis does in page titles, descriptions and package metadata in [\#2275](https://github.com/leandrocp/lumis/pull/2275)

## [0.2.1](https://github.com/leandrocp/lumis/compare/maven-lumis/v0.2.0...maven-lumis/v0.2.1) (2026-12-23)

### Features

- Update lang nushell in [\#2228](https://github.com/leandrocp/lumis/pull/2228)
- Update lang carve in [\#2224](https://github.com/leandrocp/lumis/pull/2224)
- Update lang erlang in [\#2223](https://github.com/leandrocp/lumis/pull/2223)
- Update lang scala in [\#2227](https://github.com/leandrocp/lumis/pull/2227)
- Update lang perl in [\#2229](https://github.com/leandrocp/lumis/pull/2229)
- **themes:** Update themes in [\#2226](https://github.com/leandrocp/lumis/pull/2226)
- Update default queries in [\#2225](https://github.com/leandrocp/lumis/pull/2225)
- Update lang matlab in [\#2253](https://github.com/leandrocp/lumis/pull/2253)
- Update lang perl in [\#2252](https://github.com/leandrocp/lumis/pull/2252)
- **themes:** Update themes in [\#2250](https://github.com/leandrocp/lumis/pull/2250)
- Update lang carve in [\#2248](https://github.com/leandrocp/lumis/pull/2248)
- Update lang sql in [\#2251](https://github.com/leandrocp/lumis/pull/2251)
- Update default queries and lang csharp in [\#2249](https://github.com/leandrocp/lumis/pull/2249)

## [0.2.0](https://github.com/leandrocp/lumis/compare/maven-lumis/v0.1.0...maven-lumis/v0.2.0) (2026-12-13)

### Features

- Update lang lean in [\#2202](https://github.com/leandrocp/lumis/pull/2202)
- Update lang carve in [\#2200](https://github.com/leandrocp/lumis/pull/2200)
- **languages:** Add rendered man page support by @lanej in [\#2199](https://github.com/leandrocp/lumis/pull/2199)
- Update default queries in [\#2201](https://github.com/leandrocp/lumis/pull/2201)
- List the CSS variables a multi-theme formatter writes in [\#2212](https://github.com/leandrocp/lumis/pull/2212)

### Bug Fixes

- Register boolean.true and boolean.false highlight scopes in [\#2191](https://github.com/leandrocp/lumis/pull/2191)
- **java:** Report unknown themes, formatters and invalid UTF-8 as failures in [\#2192](https://github.com/leandrocp/lumis/pull/2192)
- **java:** **Breaking:** Detect the language from the source when withLang is not called in [\#2190](https://github.com/leandrocp/lumis/pull/2190)
- **heex:** Inject JavaScript and CSS into script and style tags by @iruoy in [\#2204](https://github.com/leandrocp/lumis/pull/2204)

### Documentation

- Drop leftover lumis4j references by @andreaTP in [\#2203](https://github.com/leandrocp/lumis/pull/2203)

### Testing

- **java:** Check fixtures/api.json in both directions in [\#2189](https://github.com/leandrocp/lumis/pull/2189)

## [0.1.0](https://github.com/leandrocp/lumis/tree/maven-lumis/v0.1.0) (2026-12-03)

### Features

- **java:** Release sh.lumis:lumis through release pull requests in [\#2154](https://github.com/leandrocp/lumis/pull/2154)

### Bug Fixes

- **java:** Keep lumis4j's Lang constant names as deprecated aliases in [\#2157](https://github.com/leandrocp/lumis/pull/2157)
- **java:** Keep compiled classes out of the sources jar in [\#2166](https://github.com/leandrocp/lumis/pull/2166)
