# Contributing

See `ARCHITECTURE.md` for how the crates, packages, website, and build pipeline fit together.

## Table of contents

- [Getting started](#getting-started)
- [Agent skills](#agent-skills)
- [Testing](#testing)
- [Linting](#linting)
- [Releases](#releases)
- [Benchmarks](#benchmarks)
- [Environment variables](#environment-variables)
- [Configuration files](#configuration-files)
  - [highlights.toml](#highlightstoml)
  - [languages.toml](#languagestoml)
- [Languages and parsers](#languages-and-parsers)
  - [Adding a new language](#adding-a-new-language)
  - [Updating parsers](#updating-parsers)
  - [Updating queries](#updating-queries)
  - [Inspecting a highlight](#inspecting-a-highlight)
  - [Building WASMs](#building-wasms)
  - [Running a runtime locally](#running-a-runtime-locally)
  - [Parsers in CI](#parsers-in-ci)
- [Themes](#themes)
  - [Adding a new theme](#adding-a-new-theme)
  - [Updating themes](#updating-themes)

## Getting started

This project uses [mise](https://mise.jdx.dev/) as its task runner. The root configuration intentionally does not pin tool versions; tasks use the Rust, JavaScript, Elixir, and other toolchains already available in your environment. After cloning the repo, run:

```sh
mise run setup
```

This installs the Rust, JS, and Elixir dependencies and checks the required tools.

Setup runs independent asset builds with two mise workers. It builds Lumis before
its integrations; pnpm builds Vite after rehype. The theme, Lumis and integration
builds declare their inputs, so a rerun skips any whose inputs have not changed
since its last build. `mise run --force setup-js-integrations` rebuilds Lumis and
its integrations regardless.

### Tool versions and `mise.lock`

`mise.lock` records every tool in `mise.toml`, including the ones a single task
declares in its own `tools`. After adding or changing either, refresh it and
commit both files:

```sh
mise lock
```

`benchmarks/` has its own `mise.toml` and `mise.lock`; refresh those with
`mise lock -C benchmarks`.

`mise install` fills in whatever the lockfile is missing, so an incomplete one
shows up as a change in every checkout. CI fails when that happens. Use mise
2026.11.12 or later: older versions drop fields from the lockfile when they
install, and `mise.toml` warns about them.

## Agent skills

`skills/` publishes [agent skills](https://skills.sh/) for this repository, one directory per skill:

| Skill | Use |
| --- | --- |
| `lumis` | Add Lumis to a project. The website serves it at `https://lumis.sh/.well-known/agent-skills/lumis/SKILL.md`. |
| `lumis-add-theme` | Add a built-in theme from a permissively licensed Neovim colorscheme. |
| `lumis-add-language` | Add a Tree-sitter grammar, its queries and a sample. |

Install one into a project, or run it once without installing:

```sh
npx skills add leandrocp/lumis --skill lumis-add-theme
npx skills add leandrocp/lumis --skill lumis-add-language
npx skills use leandrocp/lumis@lumis-add-theme --agent claude-code
```

Without `--agent`, `skills use` prints the skill as a prompt to pipe into an agent, as in `npx skills use leandrocp/lumis@lumis-add-theme | claude`.

`npx skills add leandrocp/lumis --list` lists them. A skill is named `lumis-<verb>`, except the usage skill, which is `lumis`. `skills/lumis/SKILL.md` is the only copy of the usage skill: the website build emits it at its `.well-known` path, and `pnpm run check:discovery` in `website/` fails when `public/.well-known/agent-skills/index.json` carries a stale digest or description for it. After an edit, run `mise run check-skill-versions --fix` to update the digest, and copy a changed description by hand.

The usage skill has complete examples with package versions, because an agent without a shell copies them into a dependency file. Run every example you change. `mise run check-skill-versions` fails when a version no longer installs the current release; [release preparation updates them](RELEASE.md#versions-in-the-agent-skill).

Keep the contributor skills in step with the sections below when a workflow changes.

## Testing

Run the standard Rust, Elixir, and JavaScript test suites with:

```sh
mise run test
```

That builds the Node addon first and runs the whole `@lumis-sh/lumis` suite twice,
once per runtime, because Node highlights through the addon by default and falls
back to `web-tree-sitter` where none is built. It also stages parsers into
`target/test-parsers` and points the dependent packages at them, so nothing in
the suite depends on what is currently published to npm.

The Java package is tested on its own, because it needs its WebAssembly module
built first:

```sh
mise run setup-java-wasm
mise run test-java
```

`setup-java-wasm` compiles the workspace `lumis` crate, with every language, for
`wasm32-wasip1` and writes `packages/java/lumis/lumis.wasm`. It needs that Rust
target installed; mise provides wizer and binaryen, and the WASI SDK is
downloaded on first use. `test-java` needs a JDK and Maven.

`mise run test-integration-packages` builds and packs the JavaScript integrations,
then installs them with Lumis in a temporary consumer outside the workspace. It
checks their published peer requirements and verifies that application-created
formatters preserve code-block attributes through each integration.

`mise run test-examples` installs every standalone JavaScript example in a
temporary directory outside the workspace with npm, overriding Lumis, themes, integrations
and the native addon with locally built tarballs. Parser packages come from npm,
as they do for someone running an example. The task checks that each example's
declared version ranges accept the workspace versions, runs its render and build
scripts, and compares rendered HTML with the checked-in `output.html` files.
JavaScript CI runs this as a separate job. Keep example npm lockfiles untracked:
the harness rejects committed lockfiles and resolves the declared ranges afresh,
so it catches upstream dependency incompatibilities too. Local npm installs can
keep their ignored lockfiles.

Create or refresh those HTML files with `mise run examples-regen`. Both tasks accept example
paths relative to `packages/javascript` to narrow a run:

```sh
mise run test-examples react/examples/react
mise run examples-regen lumis/examples/npm-wasm-node
```

Cross-runtime output compatibility and browser support have dedicated suites:

```sh
mise run test-conformance
mise run test-conformance-browser
```

`test-conformance` includes the browser suite. Run an individual conformance task to check one runtime in isolation:

```sh
mise run test-conformance-rust
mise run test-conformance-cli
mise run test-conformance-javascript-native
mise run test-conformance-javascript-wasm
mise run test-conformance-browser
mise run test-conformance-elixir
```

Node has two of them because it has two runtimes: the Wasmtime addon it uses by
default, and `web-tree-sitter` where no addon is built. Both must produce the
same bytes as Rust.

The optional `annotations` field in a conformance `fixture.json` supplies
UTF-8 byte ranges and arbitrary JSON data to the event checks. Rust, JavaScript
(native, Wasm, and browser), and Elixir compare the complete stream, including resolved
`annotationStart` ranges and data. The formatter snapshots use their own
options and do not consume these event annotations. `conformance-regen`
preserves the annotations and regenerates their expected events.

The optional `budget` field (`timeLimit` in milliseconds, `matchLimit`) applies
to the event checks and to every formatter, in every runtime. A time-limit
fixture needs a source that takes far longer than its limit on the fastest
runtime: `json-budget-time-limit` is 10,000 unclosed brackets, which take about
90 ms on a release build, against a 1 ms limit.

The optional `returnsWithin` field is how many milliseconds any one render may
take once its language is loaded. Every runner times each events check and
formatter against it, so the corpus pins when a render stops as well as what it
returns. `elixir-budget-time-limit-operator-chain` takes about 30 s unbounded and
has to return within 3 s under a 100 ms limit. Keep the bound wide enough for a
loaded CI runner and far below the unbounded time, so a runtime that stops
honouring the limit still fails.

The optional `skip` field maps a runtime that cannot run the fixture yet to the
reason. Only `web-tree-sitter`, which covers the JavaScript Wasm and browser
suites, reads it. `conformance-regen` preserves all three fields.

`mise run check-wasi` checks that `lumis` with every language compiles for
`wasm32-wasip1-threads`. A host that cannot run Wasmtime, such as a BEAM
running as Wasm, links the statically linked grammars there. The task downloads
the WASI SDK that `dev build-wasm` pins and needs
`rustup target add wasm32-wasip1-threads`. Rust CI runs it.

### Mutation testing

[cargo-mutants](https://mutants.rs/) changes one operator or return value at a
time and reports each change the Rust tests still pass with. A missed mutant is
behavior nothing pins: a fixture that passes either way, or a branch no case
reaches.

```sh
mise run test-mutants --package lumis-core
mise run test-mutants --file crates/lumis-core/src/diff_words.rs
```

Arguments pass through to `cargo mutants`. Only the mutated crate's tests run,
so a mutant caught by a downstream crate shows up as missed; add
`--cargo-arg=--package=<crate>` to run that crate's tests too. Results land in
`mutants.out/`. `.cargo/mutants.toml` leaves out the NIF and the Node addon,
whose tests are Elixir and JavaScript, and the vendored Tree-sitter highlighter.

Do not pass `--in-place` locally: an interrupted run leaves the mutation in
your working tree.

Mutation testing is opt-in, not a pull request gate. The `Mutation testing`
workflow runs only from the Actions tab's **Run workflow** button and tests
every mutant in the selected crate. Use the local command above for a focused
file check without waiting for a full crate run.

The test timeout is twice the unmutated baseline, with cargo-mutants' 20 second
floor. In CI the run sits in a cgroup capped at 12 GiB, so a mutant that loops
while allocating is OOM-killed and reported caught instead of taking the runner
down. Timeouts alone do not fail the workflow; a missed mutant does.

### Generated HTML and CSS

After changing HTML formatters or theme layout, refresh the shared outputs:

```sh
mise run css-gen
mise run conformance-regen
mise run -C benchmarks showcase-publish
```

Update checked-in HTML examples against the local formatters too. The Playwright
conformance suite checks HTML content models, line layout, text and selection
copy in Chromium, Firefox and WebKit as well as cross-runtime output parity.

For screenshot QA of HTML line markup, run:

```sh
mise run qa-html-lines
```

This renders the same fixtures through all six in-repository runtime lanes and
requires identical PNG bytes within each browser, with no visual tolerance.
[The QA guide](qa/html-lines/README.md) describes coverage, generated evidence
and the one-pixel negative control.

### Stress test

The generated corpus under [`stress-test`](stress-test) keeps large and
structurally adversarial inputs out of the standard test suite. The
source files behind its first cases were extracted from Hex.pm package releases,
but the stress test is source-agnostic and should grow with problematic inputs
from any Lumis integration. Full-size runs are intentionally resource-heavy and
may fail their budgets:

```sh
mise run stress
```

`stress-test/corpus.json` is the shared contract. One generator writes
identical files for Rust, CLI, JavaScript native, JavaScript Wasm, browser, and
Elixir runners; do not add a runtime-specific copy of a case. Use `--runtime`,
`--scale`, and `--characterize` for a focused local check. The `Stress test`
workflow is opt-in: it runs only on `workflow_dispatch`, because a full run is
18 jobs that are expected to exceed their budgets. Dispatched, it runs every
runtime and full profile separately and uploads each checkpoint report even when
a profile fails, times out, or exhausts a runner. The dirty-scheduler timeout
probe is intentionally Elixir-only; the ordinary corpus is not.

### The formatter option manifest

Conformance pins what the formatters **output**. `fixtures/formatter-options.json`
pins what they **accept**, which conformance cannot see: a Rust builder can grow
a field and ship while Elixir, JavaScript and the CLI silently lack it. That is
how `rainbow_brackets` reached four runtimes and no options table, and how
JavaScript's `terminal` went without `background` and `width`.

Each implementation in this repository has a test that reads the manifest:

| Runtime | Test | How it checks |
| --- | --- | --- |
| Rust | `crates/lumis/tests/formatter_options.rs` | calls every setter by name, so a missing one fails to compile |
| CLI | `crates/lumis-cli/tests/formatter_options.rs` | reads `lumis highlight --help`, so it sees the flags clap parses |
| Elixir | `packages/elixir/lumis/test/formatter_options_test.exs` | reads the keys off the NimbleOptions schema |
| JavaScript | `packages/javascript/lumis/test/formatter-options.test.ts` | `Required<Options>` literals, so a missing field fails `tsc` in `pnpm run lint` |

These are the four implementations the manifest covers. Java is part of the
same parity target, but `packages/java/lumis` does not read this contract yet.

Adding a formatter option means adding it to the manifest first and watching
four runtimes go red. `waived` is the escape hatch for something a runtime
genuinely cannot offer; the tests fail on a waiver that is no longer needed, so
it can only shrink. It is currently empty.

The browser task installs the required Chromium, Firefox, and WebKit builds before running. CI runs these six tasks as independent parallel jobs.

It also builds the npm package and loads its browser entry with a process
polyfill that reports a Node version, as a module CDN can provide. This checks
that the published bundle initializes Tree-sitter without reaching Node APIs.

### Automatic terminal theme choice

Automatic terminal theme selection has its own input/output contract in
`fixtures/theme-choice-cases.json`. `fixtures/theme-choice-excluded.json` pins
the monochrome themes excluded from automatic selection. Run the core checks
and every runtime's fixture tests with `mise run test-theme-choice`. The CLI tests use
Python 3's pseudo-terminal support on Unix to answer the actual color queries,
including missing replies, pipes and HTML output. Response parsing is tested
on every platform. The JavaScript and Elixir tests consume both fixtures unchanged;
`fixtures/api.json` pins the public `closest` entry points. The JavaScript package
checks also exercise its ESM and CommonJS exports. Run the browser check with
`mise run test-theme-choice-browser`.

### The theme CSS option manifest

`fixtures/theme-css-options.json` pins the CSS builder's options, defaults,
CLI flag spellings, and shared input/output cases. Rust, JavaScript, Elixir,
and the CLI each check option names in both directions and render the same
cases. Keep this separate from `fixtures/api.json`, which covers top-level
highlighting entry points rather than theme builder options.

Add an option to the manifest first and watch the checks fail before implementing it:

```sh
mise run test-theme-css
```

Theme transformations share `fixtures/theme-map-styles.json`. Each runtime applies
the same callback to the input theme and checks the complete expected theme,
including metadata, exact scope names, and styles cleared rather than merged.
Run the fixture, API parity, and packaged JavaScript checks with:

```sh
mise run test-theme-styles
```

### The highlight option manifest

`fixtures/highlight-options.json` lists the options of one highlight, such as
`word_diff` and `lines`. They change what is highlighted, and every formatter
writes the result, so they are not formatter options and the formatter manifest
does not see them.

| Runtime | Test | How it checks |
| --- | --- | --- |
| Rust | `crates/lumis/tests/highlight_options.rs` | reads the fields of `HighlightOptions` from its source and calls every setter |
| CLI | `crates/lumis-cli/tests/highlight_options.rs` | reads the flags `lumis highlight --help` lists, without the formatter options |
| Elixir | `packages/elixir/lumis/test/highlight_options_test.exs` | reads the keys of `Lumis.options_schema/0`, without `:formatter` and the deprecated ones |
| JavaScript | `packages/javascript/lumis/test/highlight-options.test.ts` | reads the fields of the `HighlightOptions` interface from its source |
| Java | `packages/java/lumis/src/test/java/sh/lumis/HighlightOptionsTest.java` | reflects on the setters of `HighlightOptions.Builder` |

Each fails on an option its runtime lacks, unless `waived` gives the reason, and
on an option the manifest does not list. A waiver for an option the runtime has
fails too. Add an option here first and watch the runtimes fail.

### The top-level API manifest

The manifest above covers the formatters, and so does
`fixtures/formatter-helpers.json`. `fixtures/api.json` covers the functions a
caller reaches **first**, which neither of them could see: Rust had
`highlight_events` and JavaScript had `highlightEvents` while Elixir could only
reach the event stream from inside a custom formatter's `render/3`
([#1543](https://github.com/leandrocp/lumis/pull/1543)). Nothing failed, because
a function one runtime lacks raises no error where it does exist.

| Runtime | Test | How it checks |
| --- | --- | --- |
| Rust | `crates/lumis/tests/api_parity.rs` | calls every capability by name, so a missing one fails to compile, then parses `lib.rs` and `highlight.rs` for the reverse direction |
| Elixir | `packages/elixir/lumis/test/api_parity_test.exs` | reflects on `Lumis`, resolves qualified module spellings, and checks deprecated root delegates |
| JavaScript | `packages/javascript/lumis/test/api-parity.test.ts` | checks root, language, and theme value exports for Node and browsers, including compatibility alias identity |
| Java | `packages/java/lumis/src/test/java/sh/lumis/ApiParityTest.java` | reflects on every public method and field of every public class in `sh.lumis`, and checks that each deprecated `Lang` alias is `@Deprecated` and the same constant as its replacement |

Every one of them checks both directions. A capability in the manifest that the
runtime lacks fails, and a public top-level function the manifest does not
account for fails too; only the second catches an entry point added to one
runtime and nowhere else. `runtime_only` is for an entry point the boundary gives
one runtime alone, and `waived` is for a canonical capability a runtime does not
offer. Both carry their reason, and the tests fail on an entry that is no longer
needed, so neither can grow quietly.

`deprecated` maps old names to their replacements. JavaScript declaration checks
require the published aliases to retain `@deprecated` import guidance. Package
tests exercise ESM, CommonJS, and browser module resolution and verify that
loading through `/languages` warms the runtime used by root `highlight()`.
`fixtures/language-lookup.json` pins lookup behavior against the same inputs in
Rust, Elixir, Node and browsers. TypeScript consumer checks resolve the published
exports in ESM and CommonJS under Node16 and NodeNext, plus the browser and
explicit client entries under bundler resolution with the browser condition.
Run `mise run test-api` for these checks and Playwright's API tests, including
Vite prebundling against a packed consumer. The task installs the required
Chromium, Firefox, and WebKit builds before running the browser tests.

`waived` is not empty here. Elixir has no flat `highlight_iter`, which is the gap
[#1544](https://github.com/leandrocp/lumis/issues/1544) was opened about. Java's waivers are the
gaps [#2186](https://github.com/leandrocp/lumis/issues/2186) tracks, and each
names the issue that closes it. Its check runs in `mise run test-java`.

The CLI is not in this manifest. Its top level is a set of commands rather than
functions, and the formatter option manifest already pins its flags.

## Linting

```sh
mise run lint
```

Every runtime has a linter. Rules protect correctness, contracts, accessibility,
performance and maintainability; rule counts are not a quality target.

| Runtime | Linter | Policy | Configuration |
| --- | --- | --- | --- |
| Rust | clippy, lizard | clippy's `pedantic` group plus `rust_2018_idioms` and `unreachable_pub`, all denied; cognitive complexity at most 10; classic cyclomatic complexity at most 20 | `[workspace.lints]` in the root `Cargo.toml`, `clippy.toml`, `.lizard-whitelist` |
| JavaScript, TypeScript | oxlint | explicitly reviewed safety and maintainability rules, as errors; classic cyclomatic complexity at most 9 | `.oxlintrc.json` |
| Elixir | credo | `mix credo --strict`; cyclomatic complexity at most 9 | `packages/elixir/lumis/.credo.exs` |
| Java | Spotless, Checkstyle | google-java-format in AOSP style, no wildcard imports; cyclomatic complexity at most 9 | `packages/java/lumis/pom.xml` |
| Lua | selene | every lint selene ships, warnings included | `selene.toml`, `neovim.yml` |
| GitHub Actions | actionlint | its default, which is already strict | `.github/actionlint.yaml` |

Crates that are their own workspace (`crates/dev`, `crates/inspect` and
`benchmarks/rust`) cannot inherit the root lint table, so each copies it, and
the lint workflow's "Rust crates outside the workspace" job runs rustfmt and
clippy on them. `mise run lint` checks the inspector's formatting but leaves its
clippy run to CI, because that compiles Rune and its GPU stack.

Every runtime implemented in this repository enforces a complexity ceiling with
its language-specific analyzer, at the number the other projects in this family
hold: **9**, classic McCabe, for Elixir, for JavaScript and for Java.

Rust uses clippy's cognitive complexity at **10** rather than a McCabe ceiling of
9, because `?` makes every fallible call a cyclomatic branch and would score a
flat decoder the same as a deeply nested function. The lizard check still applies
classic cyclomatic complexity at 20 on top, so each metric covers what the other
is blind to. It reads every `*.rs` file, including crates outside the workspace;
its only whitelist entry is an exact function in the upstream-vendored
Tree-sitter highlighter, and the file that function lives in carries the matching
`#[allow(clippy::cognitive_complexity)]` for the same reason.

Lizard's Rust lexer loses its place at a char literal such as `'_'` or a raw
string that holds a quote, and skips every function up to the next quote. About
190 functions went unchecked that way. `mise run lint-complexity-rust` runs
lizard with those literals lexed the way rustc lexes them, and fails if a lizard
upgrade stops accepting the fix.

Two rules hold this together, and both come from what the checks used to miss:

- **Every file the repo authors is linted.** `mise run lint-js` runs oxlint from
  the repo root over everything, the way `mise run fmt-js` formats. Directory
  lists go stale in one direction only: `website/` carried an empty
  `.oxlintrc.jsonc` that silently exempted all 28 of its files from every rule,
  and the per-package scripts named `src/` and `test/`, so the CLI package, the
  docs site, the benchmark scripts and every `examples/` directory had never been
  linted at all. Subtract from "everything" in `.oxlintrc.json`'s
  `ignorePatterns`, and give each entry a reason.
- **A silenced lint says why.** Line-level `// oxlint-disable-next-line <rule> --
  <why>` and `#[allow(...)]` with a comment above it. Oxlint's shared config
  rejects blanket disables, warnings and unused suppressions, including direct
  invocations outside the package scripts. Explain the contract or runtime
  behavior being preserved.

Oxlint's explicit rule list is reviewed against the pinned version. Review new
rules on upgrades instead of adopting everything in a category. Oxfmt handles
formatting; lint should not require cosmetic rewrites or deletion of useful
TODO comments. Keep complexity, async error handling, exhaustive union switches,
type safety, accessibility and meaningful test checks.

Keep repository-wide exceptions and unfinished migrations in the central
config, with their reason. Counts measure the work to migrate; they do not
justify rejecting a useful safety rule. Production JavaScript package sources
enforce the six unsafe-operation checks, including narrowing type assertions.
Tests, tooling and site code still need that boundary migration; non-null
assertions, ambiguous truthiness and readonly inputs remain separate migrations.
Validate external values before passing them inward, and preserve intentional
mutable parser/DOM/buffer contracts with narrow exceptions. Do not make a check
green by adding unchecked casts or weakening types.

Use domain types for internal data and discriminated unions for distinct runtime
states. Keep `unknown` at untrusted input and error boundaries until it is
validated; `any` and double assertions discard those checks. Keep `undefined`
where absence is meaningful, such as optional options or an unsuccessful lookup.
Removing its spelling by substituting `null` does not improve type safety.

TypeScript's type-aware rules cannot run from the repo root, because they need
each package's `tsconfig.json` and its built dependencies. The per-package
`pnpm run lint` scripts add them on top of the root sweep. Those rules do not
report type errors, so `@lumis-sh/lumis` also runs `tsc` on the files its
`tsconfig.json` includes. CI runs both passes:
`lint.yml` for the repo-wide pass, `javascript.yml` for the type-aware one.

## Releases

Releases are prepared by `release-prepare.yml`, one pull request per package, and published when one of those pull requests is merged.

- Every push to `main` opens or updates one `chore(release): <package> <version>` pull request per package that `mise run release-plan` says needs one, on branch `release/<package>`.
- Merging one is what ships it: `release-tag.yml` reads the merge commit and pushes `<package>/v<version>`, which starts the publish workflow. Merge in publish order, each package once the versions it needs are published. Packages that do not need each other can merge together; see [Releasing several packages](RELEASE.md#releasing-several-packages).
- Run `mise run release-plan` to see the same list locally, and `mise run release-needed` for the commits behind it.
- Prepare a release by hand with `mise run release-prepare <package> <version>`, then commit it to `main` with that same subject; the tagging is automatic either way.
- `mise run release-prepare` bumps the target package version file and prepends the next changelog entry, and also rewrites dependent manifests and lockfiles. Review and commit everything it touches.
- If dependent manifests must move together, update them separately in the same release commit. `npm-lumis` is the exception: it also bumps the native crate and all platform packages, because the release workflow publishes them under the same version first.
- A `version` requirement on a lumis crate must equal that crate's version in this repository. The one waiver is `crates/autumnus`, frozen at `lumis = "0.1.0"`. `mise run release-prepare` keeps them in step, rewriting dependent manifests beyond the package being released, so review and commit every file it touches. `mise run check-crate-deps` reports drift and `--fix` repairs it. No build here resolves those requirements, so that check is the only thing that can catch them. See [Crate version requirements](RELEASE.md#crate-version-requirements).
- The package tag, such as `cargo-lumis-cli/v0.2.0`, is pushed by `release-tag.yml` rather than by hand, and pushing it triggers the publish workflows.
- A successful `cargo-lumis-cli` publish opens `align-npm-cli`, which updates only the npm package's `binaryVersion`. This generated `chore(javascript)` commit is explicitly included by the release filters. Merging it lets the normal release workflow prepare npm's own version and changelog.

Do not hand-edit release versions or changelog sections when `mise run release-prepare` can generate them.

## Benchmarks

The suite under [`benchmarks/`](benchmarks/) runs four shared scenarios across Lumis Rust, Elixir, JavaScript Wasm, and CLI, plus syntect, Shiki, and `bat`. It uses Criterion for Rust and syntect, Mitata for JavaScript and Shiki, Benchee for Elixir, and Hyperfine for the CLIs. It also measures comparable package and release artifact sizes. mise installs the pinned toolchain and coordinates the runs.

Run the complete suite with:

```sh
mise trust benchmarks/mise.toml
mise install -C benchmarks
mise run -C benchmarks run
```

The root `mise run bench` task runs the same suite. Scenarios and current results are listed in [`benchmarks/README.md`](benchmarks/README.md).

In CI the suite runs weekly, not per merge: a single commit's timings are noise on a shared runner, and nothing reads them as a gate. Run the **Benchmarks** workflow by hand when a change is worth measuring on its own. The one benchmark-adjacent check that runs on pull requests and merges is **Comparison assets**, which regenerates `website/public/comparison-data` and fails if the committed bytes have drifted from what the code produces.

## Environment variables

`mise.toml` sets everything a task needs, so a normal `mise run` invocation needs
none of these. They exist to override that default from the outside.

Most of them matter only while working on the repository. The exceptions are
`LUMIS_DATA_DIR`, which every runtime reads, and the tool-specific settings a
user can hit without cloning anything: `LUMIS_CONFIG` for the CLI, and
`LUMIS_BUILD`, `LUMIS_USE_LEGACY_ARTIFACTS` and `LUMIS_ARTIFACT_SOURCE` for the
Hex package.

`LUMIS_DATA_DIR` names the directory Lumis persists parsers, themes, and
compiled modules under. An empty value counts as unset, in every runtime.

Unset, the CLI and both native addons call
`lumis_wasm_runtime::store::default_data_dir`, which uses [`etcetera`]'s base
strategy: `$XDG_DATA_HOME` or `~/.local/share` everywhere except Windows, where
it is `%APPDATA%`. Node asks the addon for that same value through
`defaultDataDir()`. A platform with no addon falls back to the
`platformDataDir()` port in `src/runtime/node-cache.ts`, and
`test/data-dir-parity.test.ts` pins that port against the addon so the two cannot
drift.

| Variable | Read by | Purpose |
| --- | --- | --- |
| `LUMIS_DATA_DIR` | every runtime | Directory for parsers, themes, and compiled modules |
| `LUMIS_CONFIG` | CLI | Config file path, same as `--config` |
| `LUMIS_VERSION` | CLI installers | Release version to install; the version-pinned URL sets it |
| `LUMIS_INSTALL_DIR` | CLI installers | Directory for the installed `lumis` binary |
| `LUMIS_NO_MODIFY_PATH` | CLI installers | Set to `1` to leave the user's `PATH` unchanged |
| `LUMIS_BUILD` | Elixir | Build the NIF from source instead of downloading a precompiled one |
| `LUMIS_USE_LEGACY_ARTIFACTS` | Elixir | Select the legacy-CPU NIF variant |
| `LUMIS_ARTIFACT_SOURCE` | Elixir | `github` or `cloudflare`; where to download the precompiled NIF from |
| `LUMIS_TEST_RUNTIME` | JavaScript tests | `native` or `wasm`; fails loudly if the requested runtime is unavailable |
| `LUMIS_QUERY_LANGUAGES` | `test:queries` | Comma-separated languages, so CI can shard parser builds |
| `LUMIS_QUERY_BATCH_LIMIT` | `test:queries` | Maximum languages per batch, asserted rather than assumed |
| `LUMIS_WASM_REBUILD` | `crates/dev` | `1` rebuilds a parser already present in `tmp/wasm/build` |
| `LUMIS_FAKE_NVIM_CAPTURE_DIR` | CLI tests | Where the fake `nvim` records the arguments it was given |
| `LUMIS_FAKE_NVIM_APPEARANCE` | CLI tests | Appearance the fake `nvim` reports, `dark` by default |

`LUMIS_BUILD` and `LUMIS_USE_LEGACY_ARTIFACTS` are
[`rustler_precompiled`](https://hexdocs.pm/rustler_precompiled/) conventions,
which is why they are not named `LUMIS_*_NIF_*`.

The benchmark suite has its own `BENCH_*` set, declared in
[`benchmarks/mise.toml`](benchmarks/mise.toml) rather than here, since nothing
outside `benchmarks/` reads them.

[`etcetera`]: https://docs.rs/etcetera/

## Configuration files

These files drive code generation, builds, detection metadata, and theme extraction.

| File | Purpose |
| ------ | --------- |
| [`highlights.toml`](highlights.toml) | Tree-sitter highlight scope names |
| [`languages.toml`](languages.toml) | Parser metadata, query sources, language bundles, feature flags |
| [`themes/themes.lua`](themes/themes.lua) | Theme definitions from Neovim colorscheme sources |

### highlights.toml

`highlights.toml` defines the recognized Tree-sitter highlight scope names. `crates/lumis-core/src/highlights.rs` and `packages/javascript/lumis/src/highlights.ts` are generated from it, so do not edit those files by hand.

After changing `highlights.toml`, regenerate:

```sh
mise run langs-gen-highlights
```

This updates:

- `highlights.rs`: `HIGHLIGHT_NAMES` and `CLASSES` arrays (`CLASSES` replaces `.` with `-`)
- `highlights.ts`: `HIGHLIGHT_NAMES` array

### languages.toml

All language metadata lives in `languages.toml`. It is consumed by:

- `crates/dev`: fetches vendored parsers, preprocesses queries, builds WASMs, and generates the Rust package catalog and docs
- `crates/lumis/build.rs`: reads `queries/processed/` to embed query constants, including Lua-to-Rust regex conversion
- `crates/lumis-cli/build.rs`: reads `queries/processed/` to embed query constants
- `crates/lumis-core/build.rs`: generates the `Language` enum and Rust detection metadata
- `packages/javascript/lumis/scripts/build-langs.ts`: generates `packages/javascript/lumis/langs/*.ts`, bundles, and JS detection and loader metadata
- `cargo run --manifest-path crates/dev/Cargo.toml -- stage-npm-bundle`: generates the `@lumis-sh/wasm-bundle-*` packages into `tmp/wasm/npm/` at publish time. They are not committed: a bundle is a manifest and an import list derived from `languages.toml`, so a copy in the tree is a second source of truth that goes stale whenever membership changes
- CI workflows: build WASMs and update parser and query revisions

Bundle definitions also live here under `[bundles.*]`.

For Rust crates, bundle support is implemented as Cargo features such as `lang-bundle-web` and `lang-bundle-system`, which enable the related `lang-*` features transitively. The `lang-bundle-*` feature lists in `crates/lumis/Cargo.toml` and `crates/lumis-core/Cargo.toml` are generated from `languages.toml` by `mise run cargo-update-features`.

- Keep one parser ID per line in bundle arrays for cleaner diffs.
- `max_memory_mb` caps the Wasm store memory a bundle's members reserve together, measured from `parser-sizes.json`. `full` is capped at 80, so a new language that would push it over goes in its `exclude`. `mise run langs-check-catalog` enforces the cap over every measured member and names the ones not measured yet; `mise run wasm-sizes` measures them once they are published. `lang-bundle-full` in Rust ignores `exclude`, since compiled-in parsers have no store.
- After changing parser or bundle entries, sync the generated Rust, JavaScript and Java outputs:

```sh
mise run cargo-update-features
mise run langs-gen-catalog
pnpm --filter @lumis-sh/lumis run build:generate
```

This updates files such as:

- `crates/lumis-wasm-runtime/src/catalog.rs`
- `packages/java/lumis/src/main/java/sh/lumis/Lang.java`
- `packages/javascript/lumis/langs/*.ts`
- `packages/javascript/lumis/bundles/*.ts`
- `packages/javascript/lumis/src/generated/*`

Parser/query upgrades do not change runtime catalogs. Changes to language IDs,
aliases, package assignments, bundles, or the Tree-sitter series do; CI runs
`mise run langs-check-catalog` and rejects stale generated data.

#### Parser entry fields

```toml
[parsers.bash]
git = "https://github.com/tree-sitter/tree-sitter-bash.git"
rev = "a06c2e4415e9bc0346c6b86d401879ffb44058f7"
crate = "tree-sitter-bash"        # optional -- Rust crate name on crates.io
version = "0.25.1"                # required -- crate version (if crate) and WASM release version
location = "bash"                 # optional -- subdirectory in multi-grammar repos
generate = true                   # optional -- run `tree-sitter generate` before build
split_lexer = true                # optional -- compile the lexer as many Wasm functions (default: false)
compact_tables = true             # optional -- store more parse states as lists of entries (default: false)
aliases = ["sh", "zsh"]           # optional -- alternative names (extra from_str matches)
wasm_name = "tree-sitter-bash"    # optional -- override WASM filename (default: tree-sitter-{name})
query_name = "bash"               # optional -- override query directory name (default: parser name)
# Language detection fields (used by lumis-core/build.rs):
globs = ["*.sh", "*.bash"]        # optional -- file glob patterns (default: [])
variant = "Bash"                  # optional -- Rust enum variant (default: titlecase of key)
display_name = "Bash"             # optional -- human-readable name (default: same as variant)
emacs = ["sh"]                    # optional -- Emacs mode names for detection
shebang = ["bash", "sh"]          # optional -- shebang interpreter names
feature = "lang-ocaml"            # optional -- override feature name (default: lang-{key with _ -> -})
```

`git`, `rev`, and `version` are always required. Every parser is identified by its git repo and pinned commit.

WASM builds regenerate parser sources when `grammar.js` or `grammar.json` is present.
Set `generate = false` to compile the upstream's shipped sources instead, or
`generate = true` to require regeneration even without those files.

Set `split_lexer = true` when a parser aborts Node 24 or 25 with
`Fatal process out of memory: Zone`. Tree-sitter generates the lexer as one C
function, `ts_lex`, with a `case` per state, and V8's optimizing compiler in
those versions runs out of memory on a large enough one
([nodejs/node#68104](https://github.com/nodejs/node/issues/68104)). `llvm`
(848 KB) and `zsh` (760 KB) did; `fortran` (579 KB) does not.
`mise run wasm-build` then rewrites `ts_lex` in `src/parser.c` as one function
per 256 states before compiling, and fails if `ts_lex` does not have the shape
it expects. Parse results do not change.

Set `compact_tables = true` when parse tables take most of a large parser's
memory. Tree-sitter stores a state with more than 64 entries as a full row of
`ts_parse_table`, one cell per symbol, and has no option for that limit.
`mise run wasm-build` then moves the states with 65 to 128 entries into
`ts_small_parse_table`, which lists only the symbols a state has, and fails if
the tables do not have the shape it expects.

Parsing is slower, because those lists are searched instead of indexed. Every
lookup gives the same answer, but Tree-sitter visits the symbols of a moved
state in another order during error recovery and query analysis. That can change
the tree of a file with syntax errors when a state reduces one symbol in two
ways. SQL has no such state. Before setting it for another parser, measure
memory and speed, and compare syntax trees on real files, including files with
syntax errors.

`git` + `rev` and `crate` are not alternatives:

- `git` + `rev`: always required for WASM builds, vendored parser fetches, and the source-of-truth version pin
- `crate`: optional and Rust-only. When present, Rust uses the crates.io package instead of vendored source. The dependency must also be declared in `crates/lumis/Cargo.toml` as an optional dependency for new languages, and existing entries are kept in sync from `languages.toml` by `cargo run --manifest-path crates/dev/Cargo.toml --no-default-features -- cargo-update-dep`.

`version` is used for two things:

1. If `crate` is set, it is the crate version synced into `crates/lumis/Cargo.toml`.
2. It always drives the npm package version for `@lumis-sh/wasm-{name}`.

#### Vendoring unreleased parser fixes

Lumis can deliberately vendor a grammar that also has a crates.io package when
an unreleased source fix is required. Its C sources are then compiled by
`crates/lumis/build.rs`, including Lumis's compiler flags, instead of by the
external crate's build script.

Forks inherit upstream tags, and some repositories tag releases on a branch of
their own, so the newest release tag can be older than the recorded revision.
`upgrade-parsers` never replaces the recorded revision with one of its ancestors
or with a commit made before it. This protects unreleased fixes without separate
configuration while still allowing a later release to advance normally. When the
fix ships in an upstream crate release, return the parser entry to the upstream
repository and crate.

#### Query entry fields

```toml
[queries.default]
git = "https://github.com/nvim-treesitter/nvim-treesitter.git"
rev = "3edb01f912867603c2aef9079f208f0244c0885b"
path = "runtime/queries"
```

Most languages use the `default` query source from `nvim-treesitter`. Add an explicit entry only when queries come from a different repo:

```toml
[queries.iex]
git = "https://github.com/elixir-lang/tree-sitter-iex.git"
rev = "39f20bb51f502e32058684e893c0c0b00bb2332c"
path = "queries"
```

## Languages and parsers

### Adding a new language

#### 1. Add a parser entry to `languages.toml`

```toml
[parsers.{name}]
git = "https://github.com/.../tree-sitter-{lang}.git"
rev = "full_commit_sha"
version = "x.y.z"
# Add crate if a crates.io package exists
# Add aliases if the language has common alternative names
```

`crates/lumis-core/build.rs` generates the `Language` enum variant and Rust detection metadata from this entry. The JS build generates its detection tables from the same `languages.toml` data.

#### 2. Add Rust wiring

In `crates/lumis/Cargo.toml`:

- If a crates.io package exists, add an optional dependency:

  ```toml
  tree-sitter-{lang} = { version = "x.y.z", optional = true }
  ```

  and a feature flag:

  ```toml
  lang-{name} = ["dep:tree-sitter-{lang}", "lumis-core/lang-{name}"]
  ```

- If no crate exists, add an empty feature flag:

  ```toml
  lang-{name} = ["lumis-core/lang-{name}"]
  ```

- Add `lang-{name}` to `all-languages` in both `crates/lumis/Cargo.toml` and `crates/lumis-core/Cargo.toml`.
- If the language belongs in an existing bundle, add it to the matching bundle in `languages.toml`, then run `mise run cargo-update-features` to regenerate the `lang-bundle-*` feature lists in both Cargo manifests.

#### 3. Fetch parser and queries

```sh
mise run langs-fetch-vendored-parsers {name}
mise run cargo-update-dep {name}
mise run cargo-update-features
mise run langs-gen-catalog
mise run langs-fetch-queries {name}
```

#### 4. Wire up vendored parsers

Do this when there is no crates.io package or when Lumis intentionally vendors
an unreleased source fix as described in
[Vendoring unreleased parser fixes](#vendoring-unreleased-parser-fixes):

- Add compilation in `crates/lumis/build.rs` inside `vendored_parsers()`.
- Add an `unsafe extern "C"` declaration in `crates/lumis/src/languages.rs`:

  ```rust
  #[cfg(feature = "lang-{name}")]
  fn tree_sitter_{name}() -> *const ();
  ```

#### 5. Wire up highlight config

In `crates/lumis/src/languages.rs`:

- Add a `{LANG}_CONFIG` static `LazyLock<HighlightConfiguration>`.
- Return it from the `config()` match with `#[cfg(feature = "lang-{name}")]`.

#### 6. Add a sample file

Add `samples/{name}.{ext}` with representative code. It is used by tests and `website/` demos.

#### 7. Generate docs

```sh
mise run docs-gen-languages-md
```

This updates `LANGUAGES.md` and `docs/content/reference/languages.md`, which carry the same table.

The table's `Size` and `Memory` columns come from `parser-sizes.json`, measured off the published packages rather than the checkout: `gen-languages-md` has neither network access nor built WASM to read. A parser missing from that file renders as an em dash, so a language added here shows its sizes once its package is published and it has been measured:

```sh
mise run wasm-sizes {name}
```

Omit `{name}` to sweep the catalog. That is not a full download: a published version is immutable, so a parser whose recorded version is still the newest one is left alone, and the sweep after a single parser release costs that one parser. `--force` re-downloads regardless.

`Memory` is what a parser reserves in the 128 MB Tree-sitter WASM store that every language in a process shares, read from the module's `dylink.0` section. It is neither what npm transfers nor what lands on disk, and it is the only one of the three bounded by a budget.

#### 8. Verify

```sh
cargo test --all-features
cargo clippy --all-features -- -D warnings
mise run test-conformance
```

### Updating parsers

```sh
mise run langs-upgrade-parsers {name}
mise run langs-fetch-vendored-parsers {name}
```

For parser and query upgrades, prefer the `Upgrade Languages` GitHub workflow or run the upgrade recipes below before `mise run langs-update {name}`. Do not use Dependabot to bump `tree-sitter-*` Rust parser crates independently. Those versions are tied to the pinned parser and query state in `languages.toml`.

`mise run langs-upgrade-parsers {name}` updates `languages.toml`, syncs any crate-backed Rust parser versions into `crates/lumis/Cargo.toml`, and refreshes Rust bundle features from `languages.toml`.

### Updating queries

```sh
mise run langs-upgrade-queries {name}
mise run langs-fetch-queries {name}
mise run langs-preprocess-queries
```

Omit `{name}` to upgrade all queries at once.

`mise run langs-update {name}` is the end-to-end command for a coordinated parser update. It fetches parsers first, syncs crate-backed Rust parser dependencies and Rust bundle features, then fetches and preprocesses queries, and regenerates `LANGUAGES.md` and the docs language catalog.

Raw query sources live in `queries/upstream/`. First-class local bracket and outline queries live in `queries/brackets/` and `queries/outline/`. Preprocessed tracked outputs live in `queries/processed/` and should be committed whenever upstream queries, local queries, replacements, or append patches change.

#### Bracket queries

Upstream grammars and nvim-treesitter rarely ship a `brackets.scm`, so Lumis keeps its own as first-class local queries:

- `queries/brackets/default/brackets.scm`: shared default, used by any language without its own bracket query
- `queries/brackets/{name}/brackets.scm`: a language-specific query for when the default doesn't fit the grammar

Bracket matching and rainbow brackets both read these queries. A query captures `@open`/`@close` pairs; a pattern tagged with `(#set! rainbow.exclude)` still matches but is skipped during rainbow coloring, so string and template delimiters stay uncolored.

#### Outline queries

`queries/outline/{name}/outline.scm` lists a language's named definitions for `outline`. There is no default: a language without a file reports that it has no outline query.

- `@definition.<kind>` captures the whole definition and `@name` its name, as in Tree-sitter's `tags.scm`. Captured on several siblings, such as a method and its decorators, it covers all of them and takes the kind of the last one.
- `<kind>` is one of the names `DefinitionKind` in `crates/lumis-wasm-runtime/src/outline.rs` lists, and the `lumis` crate's tests fail on any other. They follow the Language Server Protocol's `SymbolKind` where it has the idea: a Rust `trait` and an Elixir `defprotocol` are an `interface`, a Rust `union` is a `struct`, a macro is a `function`. They differ in four places: a constructor is a `method`, a namespace is a `module`, and `impl` and `type` have no `SymbolKind`.
- Map a definition to an existing kind before adding one. A released runtime lists a kind it does not know as `unknown`. A new kind goes in `DefinitionKind`, in `DefinitionKind` and `KINDS` in `packages/javascript/lumis/src/`, in `Lumis.Definition.kind` in Elixir, in `DefinitionKind.java`, and in `kinds` in `fixtures/outline.json`.
- Leave out fields and enum members. Their lines belong to the type around them. Java has two exceptions, both a `constant`: a constant of an interface, and an enum constant with a body, because it encloses methods.
- When two patterns capture the same `@name`, the wider definition is kept, and the earlier pattern of two that cover the same source.
- `@ignore` on a name leaves it out, whatever else captures it, as in Tree-sitter's tags.
- `@container` captures the name of the type a definition belongs to when the source does not put the definition inside that type, as with a Go receiver. Capture it in the same pattern as `@name`.
- `@doc` captures, in a pattern of its own, every node that can describe the definition below it: comments, and the attributes Elixir puts before a function. The engine keeps those directly above a definition. Leave out a decorator, an annotation or an attribute that is already part of the definition.
- `; inherits: {name}` on a line of its own brings in another language's query. JavaScript, TypeScript and TSX share `queries/outline/ecma/`, which is not a language itself.
- Leave out a function that has no name. A wrong name is worse than none.

Add cases to `fixtures/outline.json` for every language with a query. `crates/lumis/tests/outline.rs` fails for a query without one. The JavaScript suites run the same cases, so commit the language's parser to `fixtures/test-parsers/`. Take the expected definitions from the language's own compiler or from reading the source, not from what `outline` returns.

#### Query replacements and append patches

When a fetched upstream query needs to change, use one of these directories:

- `queries/override/{name}/{query}.scm`: replace the upstream query entirely when it's incompatible with the pinned parser
- `queries/append/{name}/{query}.scm`: add local patterns after the upstream query, or after the replacement query when both exist

#### The comment injection filter

Preprocessing adds one predicate Neovim's queries do not have. Every pattern that injects `comment` gets `(#match? @injection.content "...")`, so a comment is parsed as its own layer only if its text holds something `queries/processed/comment/highlights.scm` can color: one of its `#any-of?` tags, an issue number, or a URI. On three.js's 1.4 MiB `three.core.js`, JavaScript injected `comment` into 4,516 comments for 134 colored captures. Filtering them removed about a third of setup plus the first highlight, and the output is byte for byte the same.

`lumis_build::comment_injection_filter` derives the regex from the comment query, parsed with `tree-sitter-tsquery`, so editing that query through `queries/override/comment/` or `queries/append/comment/` updates every host language's filter on the next `mise run langs-preprocess-queries`. Preprocessing fails if a pattern colors something no literal, regex, `uri` or `issue` token bounds, and if a `comment` injection is combined or can bind its content to several nodes or none. Either one would make the filter drop captures. `crates/lumis/tests/comment_injection_filter.rs` runs the query over generated comments with the comment grammar and fails if the filter rejects one that the query colors.

The filter is baked into each host language's injections when that language is generated. A comment query loaded at run time in place of the published one, through `lumis_wasm_runtime::Runtime::load_language` or a self-served package, is still filtered by the published query's regex.

### Inspecting a highlight

On Debian and Ubuntu, the window needs `libxkbcommon-dev` to link:

```sh
sudo apt-get install -y libxkbcommon-dev
```

```sh
mise run inspect
```

opens a window for working out why a token has the colour it has. The header
picks a file from `samples/` and a theme. The source is editable, so a case can
be reduced in place, and it re-highlights as you type.

Put the caret on a byte, by clicking or with the arrow keys, and the right side
shows:

- the captures over it, innermost first, each with the theme key it resolved to
  and the `scope.language` key it looked up;
- the painted style, which capture each property came from, and its contrast
  against the background;
- the syntax node and its ancestors, through injected languages;
- the whole tree, with injected layers nested under the node that holds them
  and `ERROR` and `MISSING` nodes in red. Hover a row to outline its range in
  the source; click it to move the caret there.

The inspector reads parsers from the CLI's data directory and downloads one the
first time a sample needs it. This prints the same tree as text:

```sh
lumis dump tree --highlights --injections samples/markdown.md
```

### Building WASMs

WASMs are built in CI by the `wasm-release` workflow, but you can build them locally:

```sh
mise run wasm-build
mise run wasm-build {name}
```

Check a built parser the way a release does. It must load, parse its sample,
and run every query, under both web-tree-sitter and Wasmtime:

```sh
mise run wasm-check {name}
```

`wasm-publish` runs this before staging, so a parser published by hand meets the
same bar as one the workflow publishes.

A package finds its parser relative to its own module, so a page loads it only
if the bundler ships the parser where that URL points. This stages `css`,
`markdown` (which requires `markdown_inline`) and every member of the `web`
bundle, installs them and the staged queries package as tarballs into a Vite 8
project, and highlights one of each through the dev server and `vite build` in
Chromium and WebKit. The `css` entry in the installed queries package is
rewritten first, so the page shows whether it highlights with the entry its
parser package imports, and the build is searched for entries no installed
parser package imports. WebKit is
there because these are the parsers the release toolchain just built, and
JavaScriptCore compiles WebAssembly with its own tiers:

```sh
mise run wasm-check-bundler
```

The compiler is the WASI SDK that `build-wasm` downloads into `~/.cache/tree-sitter` the first time a parser compiles and hands to `tree-sitter-cli`; Emscripten is not involved. You also need `git`, to fetch each grammar at the revision `languages.toml` pins, and `npm`, for the grammars whose parser is generated from `grammar.js`.

To try a grammar before adding it, run the pinned `tree-sitter` CLI on a clone
anywhere on disk. The first argument is the directory that holds `grammar.js`,
and the rest go to the CLI:

```sh
mise run tree-sitter /tmp/tree-sitter-json generate
mise run tree-sitter /tmp/tree-sitter-json parse /tmp/example.json
```

A bare `tree-sitter` fails there with `No version is set for shim`, because mise
only selects the pinned version inside this repository.

### Running a runtime locally

Parsers download on demand, so a checkout needs no setup. You only need
`LUMIS_DATA_DIR` for a parser you built yourself, which is not published and
would 404 on the CDN:

```sh
export LUMIS_DATA_DIR=$PWD/tmp/wasm/local
```

```sh
mise run wasm-build elixir
mise run wasm-stage elixir
```

Staging more languages adds to the same directory, and a parser there is used
even when it is only reached as an injected language.

```sh
cargo run -p lumis-cli -- highlight packages/elixir/lumis/mix.exs
cargo run -p lumis-cli -- highlight -l elixir <<< 'def foo, do: "hello"'
```

```sh
# Elixir
cd packages/elixir/lumis
LUMIS_BUILD=1 iex -S mix
iex> Lumis.highlight!("def foo, do: \"hello\"", formatter: {:html_inline, language: "elixir", theme: "dracula"})
```

Node resolves `@lumis-sh/lumis` by its own name only from inside the package, so
the script has to live there:

```js
// packages/javascript/lumis/test.mjs
import { createHighlighter } from "@lumis-sh/lumis";
import { htmlInline } from "@lumis-sh/lumis/formatters";
import elixir from "@lumis-sh/lumis/langs/elixir";
import dracula from "@lumis-sh/themes/dracula";

const highlighter = await createHighlighter({ languages: [elixir] });
const html = highlighter.highlight(
  'def foo, do: "hello"',
  htmlInline({ language: elixir, theme: dracula }),
);
console.log(html);
```

```sh
pnpm --filter @lumis-sh/lumis run build
node packages/javascript/lumis/test.mjs
```

A browser cannot read `LUMIS_DATA_DIR`, so serve the staged directory instead
and point the resolvers at it. The dev server serves the package root, so a
symlink puts the parsers on the same origin as the page:

```sh
mkdir -p packages/javascript/lumis/.tmp
ln -sfn ../../../../tmp/wasm/local/parsers packages/javascript/lumis/.tmp/parsers
pnpm --filter @lumis-sh/lumis run dev
```

Then open `/test.html` on the dev server.

```html
<!-- packages/javascript/lumis/test.html -->
<div id="out"></div>
<script type="module">
  import { createHighlighter } from "@lumis-sh/lumis";
  import { htmlInline } from "@lumis-sh/lumis/formatters";
  import elixir from "@lumis-sh/lumis/langs/elixir";
  import dracula from "@lumis-sh/themes/dracula";

  const base = "/.tmp/parsers";
  const highlighter = await createHighlighter({
    languages: [elixir],
    languagePackageResolver: (packageName) =>
      `${base}/${packageName.replace("@lumis-sh/wasm-", "")}.lumis.json`,
    wasmResolver: (_language, wasm) => `${base}/${wasm.name}-${wasm.version}-${wasm.sha256}.wasm`,
  });

  document.getElementById("out").innerHTML = highlighter.highlight(
    'def foo, do: "hello"',
    htmlInline({ language: elixir, theme: dracula }),
  );
</script>
```

Those URLs are the layout `mise run wasm-stage` writes: the package file is named
after the package minus its scope, and the parser is content-addressed. Fetching is
asynchronous in a browser, and this highlighter has resolvers of its own, so an
injected language has to be named in `languages:` rather than discovered
mid-document.

After a change under `crates/`, rebuild the native artifact or the runtime keeps
the old one and fails as if your change broke it:

```sh
mix compile --force                              # Elixir NIF
pnpm --filter @lumis-sh/lumis run build:native   # Node addon
```

#### WASM distribution

Each grammar is published as a self-contained `@lumis-sh/wasm-{name}` language
package. It contains the parser WASM, matching processed queries, aliases,
grammar metadata, byte length, and SHA-256. During staging, `crates/dev`
generates `tmp/wasm/publish/{name}/lumis.json`; it is published with the
package rather than checked in.

Runtime catalogs generated from `languages.toml` contain stable IDs, aliases,
and package names. They also contain one compatible npm range derived from the
Tree-sitter series in `mise.toml`; they do not pin every package independently.
The CLI asks the CDN to resolve that range, validates and caches the exact
`lumis.json` returned, then fetches the exact versioned parser named by that
metadata and verifies its bytes. Node and Elixir load the packages a project
installed, a browser loads the packages an application imported, and all three
refuse one outside the range. A configured JavaScript resolver is the only other
way a parser is fetched. Parser or query updates within the supported
series therefore publish only the affected language package, without a runtime
release.

A compatible cached manifest is an exact lock and normal highlighting never
revalidates it. Use the runtime's forced cache command to resolve the range
again. Changing the Tree-sitter minor series changes the compatibility range
and does require runtime releases.

The CLI's cache persists on disk under `LUMIS_DATA_DIR`. Elixir and Node load
the parser packages a project installed and keep only compiled modules there;
browsers keep parsers a resolver fetched in CacheStorage, with an IndexedDB
fallback. Local and benchmark execution should provide both
`lumis.json` and its matching parser so queries and parser bytes remain
atomic.

#### Parsers in CI

CI builds parsers from `languages.toml` rather than taking them from npm, so a
revision bump is validated before it is published rather than after.

- **Queries CI** builds every parser across 12 shards and compiles
  every processed query for all 115 language definitions against the grammar its
  language actually pins, then parses the language's `samples/` file. Each shard
  runs in fresh batches of four selected languages, so no process retains more
  than four grammars. A parser that fails to build fails its shard.
  A failing batch fails its shard only after the shard's other batches have
  run. Each shard then runs the same check through Wasmtime, which the Elixir
  NIF, the native addon and the CLI load, because the two loaders do not always
  agree on a grammar (#1738). No published package is consulted, so a parser bump is checked in its
  own pull request, before it is released.
- **Conformance CI** builds the seventeen parsers the committed fixtures supply,
  stages them with `wasm-stage`, and points `LUMIS_DATA_DIR` at the result, so
  the CLI and Elixir suites render from parsers built in that run. The Node
  native suite loads the parser packages the workspace installed, as a Node
  project does.
- **JavaScript CI** runs the direct-addon store tests in their own process against
  a seeded copy of that store, then runs the remaining native-selected tests
  against an empty one before running the full Wasm-selected suite. The split is
  intentional: parser bytes already in the store, matched by digest, are used
  before a configured JavaScript resolver is asked, so one process cannot
  honestly prove both paths.

That parser set comes from the fixture filenames, not from the languages named
in the fixtures' expected events. A document can attempt a language that never
appears in its output — every Lua comment injects the `comment` parser — and
leaving it out sends the runtime to the network mid-suite.

There is no waiver for a parser built from `languages.toml`. If it fails to
load, crashes on its sample, or rejects a query, the revision is not ready to
pin. PHP once shipped through such a waiver while trapping on `samples/php.php`.

The `wasm-release` workflow publishes to npm and Hex:

1. **plan** — `mise run wasm-release-plan` works out, for every parser, the
   version it resolves to and which registries are missing it. A parser with a
   language no `@lumis-sh/queries` release ships, or one that requires such a
   language, is left out and listed under `awaiting_queries`, because its npm
   package imports that language.
   Beside it,
   **query-check** compiles the Wasmtime half of `mise run wasm-check` once for
   every pipeline, and **bundler-check** runs `mise run wasm-check-bundler`, so
   a template change Vite cannot follow stops the release. Both also run on a
   pull request.
2. **One pipeline per parser** that anything is missing, from
   `wasm-release-parser.yml`. **build** gets the parser's `.wasm` in one of
   three ways:
   - fetched from Hex, when Hex already publishes the version npm is about to
     get (`from_hex` in the plan);
   - fetched from npm, when an npm version ships the same definition in another
     package format (`from_npm` names the newest one). `dev fetch-npm-wasm`
     uses the tarball only if it matches the integrity npm records for that
     version, and its package only if it holds the grammar revision and the
     definition this checkout pins, whatever its queries are;
   - compiled from the grammar, when neither applies.

   It then runs `mise run wasm-check` against that `.wasm` and stages both
   packages at the version the plan resolved as an artifact. When npm already
   has that version, **fetch** stages Hex from npm's tarball instead. Then
   **publish-npm** and **publish-hex** publish that artifact, in parallel, to
   whichever registries need it. **publish-npm** skips a version npm already
   lists with the same definition, and otherwise ends once npm lists the version
   it published. A parser that fails stops its own pipeline; every other parser
   still publishes.

So two parsers missing from both registries is two pipelines of one build and
two publish jobs each, and neither registry is ever published from a build the
other did not get.

Running it publishes everything pending. There is nothing to opt into: a package
already on a registry at its resolved version is simply not in the plan.

Bundles are not in that plan. Each releases per registry through its own release
pull request ([RELEASE.md](RELEASE.md#publish-order)), whose **bundle-check**
fails until every member is on that registry. Its tag runs **bundle-plan**, which
fails the same way, then **publish-npm-bundle** or **publish-hex-bundle**.

**The version comes from the definition, not a counter.** A definition already
published keeps the version it went out under, so a registry that is behind
receives that same version rather than a fresh one — which is what stops
"publish the half that is missing" from releasing a new version of something
that did not change. Only a definition neither registry has seen takes the next
patch, computed from both so one cannot hand out a version the other used.

**Query text is no news to a parser.** A `definitionHash` covers the queries a
package was staged with, so the plan does not compare it with the checkout's
alone. It takes the newest release on each registry, computes the hash this
checkout gives the parser with that release's own queries, and treats the
release as current when the two are equal. The grammar revision, the languages
and their aliases, `requires`, `generate`, `split_lexer` and `compact_tables`
come from `languages.toml` in that computation, so any of them moving is still a new
version. Hex's release is downloaded for the plan already; npm's tarball is read only when its hash is
neither the checkout's nor the one Hex's release settled. A query change is
published by [the queries package](RELEASE.md#queries-package), and a parser
package's own copy moves the next time that parser is published. When npm
takes a version Hex already has, it is staged from Hex's parser with the
checkout's queries, so one version can hold another copy on npm than on Hex.

**Each registry is asked about itself.** npm packuments carry every version's
`definitionHash`. For Hex, `repo.hex.pm/versions` lists the versions, fetched
**once per plan** because that file is the whole registry; the per-package API
cannot serve this, since it rate-limits at a hundred a minute and a hundred and
thirteen lookups fail partway through. The tarball of each parser's newest Hex
release then supplies its definition from `priv/parsers/*.lumis.json`. So npm
failing where Hex succeeded, or a packument that has not caught up with a
publish yet, leaves Hex alone: npm receives the version Hex already has,
staged from the parser in that release rather than a rebuild.

**Hex gets a release only when its own package changes.** A Hex package is
`priv/parsers`, a `mix.exs` and a README, so a format change that touches only
the npm entry is no news to it. The plan compares the definition the newest Hex
release ships with the one it would stage. When nothing differs, Hex keeps the
version it has, and its versions and npm's part ways until the next change that
reaches it. A language's `requires` is part of its definition, so a new required
grammar is a new version on both.

`mise run wasm-publish-needed` still answers the narrower question of which
parsers npm is behind on, by the same rule.

### Publishing to Hex

Elixir reads parsers from the `priv/parsers` of `lumis_wasm_*` dependencies, so
each parser is published to Hex as well as npm.

Both come from **one build**. `wasm-publish-prepare` builds the parser and
stages the npm package; `stage-hex-wasm` then copies that staged parser and its
manifest into a Hex package, and fails if the two stop matching. Nothing
rebuilds in between, so the bytes on Hex are the bytes on npm rather than
something that ought to be equivalent:

```bash
mise run wasm-hex-stage json      # tmp/wasm/hex/lumis_wasm_json
mise run wasm-hex-publish json
```

Backfilling a parser npm already serves does not build at all. The workflow
unpacks the published tarball and stages Hex from those bytes, because a
rebuild would only be equivalent if the build were reproducible and it is not:
`build-wasm` falls back to an unlocked `npm install` for the grammars that
generate from `grammar.js` and ship no usable lockfile, so the same revision can
emit a different `.wasm` months later. `stage-hex-wasm` cannot catch that on its
own — it checks the staged parser against the manifest beside it, and a rebuild
produces a manifest describing itself. That case is most of a Hex backfill
today, so it is also most of the compile time saved.

The layouts differ because each runtime reads its own: npm ships
`tree-sitter-json.wasm` next to `lumis.json`, and Hex ships
`priv/parsers/json.lumis.json` beside the content-addressed name the store
resolves. The parser file is byte-identical either way.

### The queries package

`@lumis-sh/queries` and `lumis_queries` hold every language's processed queries
apart from the parsers. `ARCHITECTURE.md` explains how a runtime chooses between
an entry there and a parser package's own queries.

```bash
mise run wasm-queries-stage       # tmp/wasm/queries/npm and tmp/wasm/queries/hex/lumis_queries
mise run wasm-queries-plan        # the version, the registries missing it, the languages that changed
mise run wasm-queries-check css   # check languages against the parsers npm publishes
```

Both are written from `queries/processed` and `languages.toml`, so run
`mise run langs-preprocess-queries` first after editing a query. Pass
`--published <dir>` with the `queries` directory of the last released package
to keep each language's entry for the grammar revision before the current one;
without it every file holds the current entry alone. The command fails when
that directory holds no file of a current language, and a language it has that
`languages.toml` dropped keeps its released file. `wasm-queries-plan` reads npm
and Hex and leaves the newest release's directory in
`tmp/wasm/queries/published`. `wasm-queries-check` takes language ids separated
by commas. For each it fetches the parser of the newest npm release when that
release was built from the grammar revision `languages.toml` pins, builds the
parser otherwise, and runs `mise run wasm-check` on it. `wasm-release.yml` runs
the three in that order on a pull request, and on the tag of a merged
`wasm-queries` release pull request, where it publishes the result. Merging a
query change publishes nothing: `RELEASE.md` describes the release.
To try a staged package with the CLI, copy
`tmp/wasm/queries/npm/queries` to `queries` inside the data directory. The CLI
replaces a file there when it downloads that language's parser package, so
stage the parser first, or copy the files after the download.
To try one from another workspace package, stage it, point a published parser
at it in `pnpm-workspace.yaml`, and run `pnpm install`:

```yaml
overrides:
  '@lumis-sh/wasm-typescript>@lumis-sh/queries': link:tmp/wasm/queries/npm
```

Importing that parser then fails in a checkout that has not staged the package.

The npm package also holds each file as `queries/<language>.js`, exported as
`@lumis-sh/queries/<language>`. Every npm parser package imports its languages'
files from there and depends on the package by range, which is how a browser
build gets them. The range starts at the first release that lists every
language of the parser package under `lumis.languages` in its `package.json`,
because a project that already holds an older release keeps it, and an older
release has no file for a language added since. `dev stage-wasm` reads that
release from npm. A check that stages its own queries package, as
`mise run wasm-check-bundler` does, names its version with `--queries-version`
instead. So the queries package has to be on npm before a parser
package that imports it is, and a language's file is never removed within a Tree-sitter
series: a parser package still installed would import a path that is gone, and
its bundle would stop building. Hex parser packages do not depend on
`lumis_queries`; `lumis` depends on it and reads it. In
`packages/elixir/lumis/mix.exs` the dependency is `only: :prod`, which Hex still
publishes as a requirement, so the Elixir suite runs without the released
package and highlights its staged parsers with the queries in the working tree.

Bundles are meta-packages: dependencies on every language they group, and no
bytes at all. `crates/dev` writes each registry's package from the bundle
`languages.toml` declares and the Tree-sitter series `mise.toml` pins. Neither
registry's package is read to build the other's, so the two cannot disagree
about what a bundle contains, and neither can require a series no parser is
published under.

```bash
mise run wasm-hex-bundle-stage web
mise run wasm-hex-bundle-publish web
```

A parser takes its Hex version from the `lumis.json` staged with it. A bundle
takes the version `wasm-bundles.json` records for that registry, which is the
version its tag publishes.

Parsers publish to Hex on every run of `WASM Release`, alongside npm. There is
no input to set and no separate trigger: the plan decides, and a package already
on Hex at its resolved version is simply not in it. Bundles publish to Hex from
their `hex-wasm-bundle-*/v*` tag run.

Nothing asks a registry whether a version is already there. The plan settled
that, and Hex rejects a duplicate regardless, which is what makes a retry safe
after a release that failed part way through. A hyphenated package becomes an
underscored application name, since an Elixir application name is an atom —
`@lumis-sh/wasm-embedded-template` is `lumis_wasm_embedded_template`.

## Themes

Themes are extracted from Neovim colorscheme plugins. Each theme is a JSON file in `themes/`. Theme definitions live in [`themes/themes.lua`](themes/themes.lua), which follows the `vim.pack` convention so Neovim can install them automatically.

### Adding a new theme

1. Add the theme definition to `themes/themes.lua`:

```lua
{
    url = "https://github.com/author/theme-repo",
    name = "theme_name",
    config = function()
        vim.o.background = "dark"
        vim.cmd([[colorscheme theme-name]])
    end,
}
```

1. Generate the JSON file and sync package outputs:

```sh
mise run themes-gen theme_name
```

1. Regenerate CSS and sync package outputs:

```sh
mise run css-gen
```

1. Regenerate docs:

```sh
mise run docs-gen-themes-md
```

`build.rs` picks it up on the next build.

### Updating themes

```sh
mise run themes-gen
mise run themes-gen theme_name
```

After regenerating, refresh CSS outputs:

```sh
mise run css-gen
```

Theme generation keeps the previous revision when an upstream commit produces
identical theme data, so revision-only changes do not create update PRs.

### Theme schema

`website/public/schemas/themes/v<version>.json` holds every published version of
the JSON Schema for theme files, served at
`https://lumis.sh/schemas/themes/v<version>.json` and described in
`docs/content/themes/theme-files.mdx`. Every theme JSON names the current version
in `$schema`, which `themes/extract_theme.lua` writes and Lumis ignores when
loading.

A published version never changes. To change the theme format, add a new
version file, add its row to `PUBLISHED` in
`crates/lumis-core/tests/theme_schema.rs`, point `extract_theme.lua` and every
theme JSON at it, and add it to the version table in the docs page. That test
fails when a published file changes, when a file and a `PUBLISHED` row do not
match, when a bundled theme does not validate against the current version or
names another one, and when what the current version accepts disagrees with
`themes::from_json`.

The JavaScript packages publish `$schema` too:
`packages/javascript/lumis/test/theme-css.test.ts` fails when
`@lumis-sh/themes` or `@lumis-sh/lumis/themes` ships a theme whose top-level
fields differ from its source JSON.

### Theme licenses

Nobody records a theme's license by hand. Extraction copies the plugin's
`LICENSE*`, `COPYING*` and `UNLICENSE*` files from the checkout it extracts
colors from into `themes/licenses/<owner>/<repo>/`, and `mise run themes-gen`
writes the license detected in them into the theme JSON as an SPDX expression:
`NONE` when the plugin has no license file and `NOASSERTION` when its file
matches no known license. Detection is `lumis_build::license`, and
`lumis themes generate` records the license the same way.

Built-in themes must have a license that is neither copyleft nor `NONE` or
`NOASSERTION`; a theme that fails cannot be added. User themes from
`lumis themes generate` keep any license. `mise run themes-check-notices`
detects every license again and fails when a theme's `license` disagrees with
its license files, when a built-in theme breaks that rule, when a license
directory or theme JSON belongs to no theme in `themes/themes.lua`, or when
`THEMES.md`, the docs reference page, the Java `Theme` enum, `themes/NOTICE.md`
or one of its copies is stale. The notice links each license to its file under `licenses/` next to
it, so every package that ships theme data ships both: `mise run
docs-gen-themes-md` writes `NOTICE.md` and `licenses/` into
`crates/lumis-core/themes`, `crates/lumis/css` and the Elixir
`priv/static/css`, and `@lumis-sh/themes` copies them into `dist/` when it
builds.
