# Release

Merging a release pull request ships that package. Nothing else does.

## Ship

1. Open the [release pull requests](https://github.com/leandrocp/lumis/pulls?q=is%3Apr+is%3Aopen+head%3Arelease%2F).
   `release-prepare.yml` keeps one per package (`chore(release): <package> <version>`
   on `release/<package>`) up to date on every push to `main`.
2. Merge what you want to ship, in publish order. Packages that do not need each
   other can publish at the same time: see
   [Releasing several packages](#releasing-several-packages).
3. `release-tag.yml` tags the merge commit `<package>/v<version>`; the tag publishes.

Not merged is not released.

### Choose a different bump

For an already-published package, add exactly one of `release:patch`,
`release:minor`, or `release:major` to its release pull request to override the
automatic bump. The label stays on the PR, so later Cargo releases and other pushes
to `main` do not reset the selection. Remove it to return to automatic bumping.
Conflicting selections fail preparation.

After adding or removing a label, run `release-prepare.yml` by hand, then check the
version in the release PR's title before you merge it. The label alone starts
nothing: GitHub [blocks `pull_request_target` on public repositories by
default](https://gh.io/securely-using-pull_request_target#default-policy-for-pull_request_target),
so that run ends in `startup_failure`. Without a manual run, the label takes effect
on the next push to `main`.

A patch selection declares that this package has no breaking API change. Its
release notes omit breaking markers inherited from shared implementation commits;
other packages keep their own classification. Review that decision again if more
changes land before the release merges. A minor or major selection changes the
version without removing breaking markers.

```sh
gh pr edit 123 --add-label release:patch
gh workflow run release-prepare.yml --ref main
```

Bundles and the queries package keep their registry-based patch versioning and
do not accept these overrides. A first release keeps the version its manifest already declares, and
its notes cover only commits to the package's own directory.

To reproduce a selection locally, save the open PR metadata and pass it through
the same tasks CI uses:

```sh
gh pr list --repo leandrocp/lumis --base main --state open --limit 1000 --json headRefName,labels,isCrossRepository > /tmp/lumis-release-prs.json
mise run release-bump-overrides /tmp/lumis-release-prs.json > /tmp/lumis-release-overrides.json
mise run release-plan --overrides /tmp/lumis-release-overrides.json
mise run release-prepare npm-lumis 0.10.1 --bump patch
```

## Publish order

```
 1. cargo-lumis-core
 2. cargo-lumis-build
 3. cargo-lumis-wasm-runtime     needs 1
 4. cargo-lumis                  needs 1, 2, 3
 5. cargo-lumis-cli              needs 1, 2, 3
 6. npm-themes
 7. npm-lumis                    builds against 6
 8. npm-markdown-it-lumis        needs 7
 9. npm-rehype-lumis             needs 7
10. npm-vite                     needs 9
11. npm-react                    needs 7
12. npm-cli
13. hex-lumis                    needs 1 and 3 published to crates.io
14. maven-lumis
15. npm-wasm-bundle-*            needs its members on npm
16. hex-wasm-bundle-*            needs its members on Hex
17. wasm-queries                 a new language's parser waits for it
```

Merge order is publish order; nothing enforces it. This is every releasable package —
the list itself lives in `mise run release-packages`.

Each bundle releases once per registry, under that registry's own version:
`npm-wasm-bundle-<bundle>` is `@lumis-sh/wasm-bundle-<bundle>` and
`hex-wasm-bundle-<bundle>` is `lumis_wasm_bundle_<bundle>`. `wasm-bundles.json`
records each one's last release there: its version, dependency ranges and, on
npm, `lumis.bundleFormat`. A bundle gets a release pull request only when it no
longer matches that record, at one patch past the highest version the record or
the registry has. Dropping a member is breaking, since `^0.1.6` or `~> 0.1.6`
would otherwise pick up the smaller bundle, so that release takes the next minor
(or major, from 1.0) instead.

Its `bundle-check` fails until every member, at its required range, is on that
registry. A language merged into `main` updates the pull request before its parser
publishes, so re-run the check once the parser is out. The tag publishes from
`wasm-release.yml`, and its `bundle-plan` fails the same way while a member is
missing, so re-run that tag run once the parser is out. A version the registry
already has is not published again. A bundle that changed between the last
update of its pull request and its merge is not published; that run fails, and
the next release pull request picks the bundle up.

- `npm-lumis` and `npm-cli` publish their `@lumis-sh/lumis-native-*` / `@lumis-sh/cli-*`
  platform packages first, at the same version. `release-prepare` bumps them together
  and `mise run lint` fails on drift. `npm-cli` need not match `cargo-lumis-cli`.
  The main package publishes once npm serves all eight tarballs, which took about
  9 minutes for `npm-cli` 0.6.20. If they are not up after 30 minutes, the
  `publish` job fails and the main package stays on its previous version. Re-run
  the failed job within a day, while its tarballs are kept; it skips the platform
  packages npm already lists.
- `npm-lumis` also updates the comparison manifest's version label. This changes
  metadata only; highlighting changes must regenerate the comparison before release.
- `hex-lumis` goes last — see [Elixir package](#elixir-package).
- `@lumis-sh/wasm-*` parser packages are outside this flow: `wasm-release.yml` publishes
  them on any push to `main` that touches parsers or the package templates.
  `mise run wasm-publish-needed` lists pending ones.
- A query change alone publishes no parser. The plan reads the newest release of
  each parser on npm and on Hex, and a release counts as current when the
  `definitionHash` it was published under is the one this checkout computes from
  that release's own queries. The grammar revision, the languages and their
  aliases, `requires`, `generate`, `split_lexer` and `compact_tables` still give a
  parser a new version; the query text does not. The queries package carries the
  change, and the copy inside a parser package moves the next time that parser is
  published.
- `wasm-queries` is `@lumis-sh/queries` and `lumis_queries`: one release pull
  request and one version for both registries. Merging a query change publishes
  neither. See [Queries package](#queries-package).
- A change to what a parser package contains bumps `PACKAGE_FORMAT_VERSION` in
  `crates/dev`, and merging it republishes every parser on npm. That happens on the
  push to `main`, before any runtime release that reads the new format can ship, so
  the order takes care of itself. Let that WASM Release run finish before merging
  `npm-lumis`. Bumping `NPM_BUNDLE_FORMAT` in `crates/dev` puts every
  npm bundle in the next release pull requests instead.
- A format bump republishes the `.wasm` bytes npm already has. When an npm version
  ships the same definition, or the same one with other queries, the plan names
  the newest one (`from_npm`) and the new
  package is staged from that version's parser. A parser is staged from Hex's
  `.wasm` instead when Hex already publishes the version npm is about to get
  (`from_hex`), and it is compiled only when neither applies. So a format bump does
  not deliver a compiler change: a new tree-sitter CLI or WASI SDK recompiles
  nothing that is already on npm. To roll one out, raise the
  `lumis-language-package-v3` tag in `language_definition_hash`. That gives every
  parser a new definition, so each one is compiled and published again on npm and
  Hex.
- From format 6, every npm parser package imports its languages' queries from
  `@lumis-sh/queries` and depends on it from the first release that ships all of
  them. `dev stage-wasm` finds that release on npm, where each one lists its
  languages under `lumis.languages` in `package.json`. While no release has them
  all, `npm install` of the parser package would fail, so the plan publishes the
  parser nowhere and lists it under `awaiting_queries`. See
  [Queries package](#queries-package).
- Each registry is checked on its own. Hex gets a parser release only when its newest
  release ships another definition (a new parser, language, alias, required
  grammar, `generate = false`, `split_lexer = true` or `compact_tables = true`
  setting), read from that release's `lumis.json`. A format change that
  touches only the npm entry leaves Hex on the version it has, so Hex and npm versions
  can differ. When a format change does reach what Hex ships (`priv/parsers`,
  `mix.exs`, the README), raise the `lumis-language-package-v3` tag in
  `language_definition_hash` too, which republishes every parser on both.
- An ordinary `0.26.x` WASM release needs no runtime release. Moving to a new
  Tree-sitter minor series in `mise.toml` does.
- `parser-sizes.json` is measured off what is published, so it lags a parser
  release by design. Run `mise run wasm-sizes` after one lands to refresh the
  `Size` and `Memory` columns in the language catalog. It downloads only what it
  has not already measured at that version, so the sweep after one parser
  release fetches that one parser; name a parser to narrow it further.

### Releasing several packages

Merge a package once every version it needs is on its registry. Packages that do
not need each other can merge together, such as `npm-themes`, `maven-lumis` and
`cargo-lumis-core`. Four things still need an order or a wait:

- **Library crates, then `refresh-nif-lock`, then `hex-lumis` and
  `cargo-lumis-cli`.** Every crate tag runs the `refresh-nif-lock` job in
  `rust-release.yml`. When `main` has moved, that job rebases the open pull request
  and its checks start over. Publish crates 1 to 4 first, merge that pull request
  once it is green, then merge `hex-lumis` and `cargo-lumis-cli` together.
- **`cargo-lumis-build` before `cargo-lumis`.** Merging `cargo-lumis-build` raises
  the version `lumis` requires, and `cargo publish` fails until crates.io has it.
- **Wait for `release-prepare.yml` between groups.** Every push to `main` restarts
  it, and it takes about four minutes to update the remaining release pull
  requests. Merge a group together, then let it finish.
- **No library crate while a WASM Release run is waiting on `main`.** Crates 1 to 4
  change `crates/dev/Cargo.lock`, so merging one starts a WASM Release run. GitHub
  keeps one waiting run per concurrency group, so the new run cancels the waiting
  one, then skips its own jobs because the commit is a release. If that happens,
  publish the lost changes with `gh workflow run wasm-release.yml --ref main`.

`npm-cli` comes last, because its release pull request opens only after
`cargo-lumis-cli` publishes and `align-npm-cli` merges. See [npm CLI](#npm-cli).

## By hand

```sh
mise run release-needed
mise run release-prepare npm-cli 0.7.0        # bare version, not v0.7.0
git add <every file it touched>
git commit -m "chore(release): npm-cli 0.7.0"
git push origin main
```

The push is the publish. One package per commit, one release per push —
`release-tag.yml` reads only the head commit.

The subject must be `chore(release): <package> <version>` and nothing else, bar the
`(#1234)` a squash merge appends. It is the whole interface: CI skips on it, and
`release-tag.yml` reads the package and version out of it.

Review every file `release-prepare` touches. Crate releases rewrite dependent
manifests too — see [Crate version requirements](#crate-version-requirements).
Npm library releases also update their dependency ranges in standalone examples
to `^<version>`, including when a 0.x minor release no longer fits the old range.
The updater uses only Node's standard library, so release preparation needs no
JavaScript dependency install for this step. Example lockfiles remain untracked.

When Lumis crosses a minor version before 1.0, publish compatible integrations
in the order above before recommending the updated examples. Their published
peer ranges may still require the previous Lumis minor, even while workspace
tests pass. The example CI job tests workspace tarballs, not that transitional
mix of published versions.

### Changelog template

`release-prepare` uses git-cliff 2.14.2 with the shared
[`release-notes.tera`](https://github.com/leandrocp/github-actions/blob/938d95526b75be259407b02aa1813d455033ffd5/git-cliff/release-notes.tera)
from `leandrocp/github-actions`. `mise run release-template` downloads that
revision into `tmp/release-templates/` on first use, then reuses the cached file.
The same task runs locally and in CI, before any version files change.

New entries prefer PR titles and PR authors, include scopes and breaking-change
markers, and follow the section order in `cliff.toml`. Entries without a PR title
use the commit message. Author credits require a PR author or commit-author
username from GitHub; without either, the entry has no author credit.
Credits omit `leandrocp`, while retaining PR links and external contributor
credits. The task inserts a blank line between the new release and existing
changelog history, preserving the history verbatim. Commit filters, package tag
patterns, and version-bump rules remain local to Lumis.

To update the template, change `revision` in the `release-template` task to a
published commit of `github-actions` and update the link above. Preview a package
before preparing its release:

```sh
template="$(mise run release-template)"
mise exec -- git-cliff --config cliff.toml --body-file "$template" --github-repo leandrocp/lumis --tag-pattern 'npm-themes/v[0-9].*' --include-path 'packages/javascript/themes/**/*' --unreleased
```

## No pull request for a package?

`mise run release-plan` skipped it because one of:

- Nothing to bump — only `chore` or `build(deps)` commits since its tag. Releasing on
  a dependency bump is a judgement call; prepare it by hand. The generated npm CLI
  binary update is an exception: it triggers a patch release even with `chore`.
- The version file is already ahead of the tag — a merged release awaiting its tag.
  For a first release, which has no tag yet, the merged `chore(release)` commit
  for the declared version marks the same state.

Below `1.0.0` only a breaking change bumps the minor; `feat` bumps the patch.

## Failed release

Nothing published yet: delete the failed tags, fix `main`, push corrected tags by hand
in publish order. No pull request reopens — the version file is ahead of the tag, which
is the state `release-plan` skips.

Already published: do not reuse the version. Cut a patch release.

## Crate version requirements

A `version` requirement on a lumis crate must equal that crate's version here, spelled
in full — `version = "2.5.0"`, never `"2"`, because `cargo set-version` only rewrites
requirements the new version falls outside of.

`release-prepare` updates the crate version and all dependent requirements through
`crates/dev`, including registry dependencies such as the Elixir NIF's. Only then
does it run Cargo's resolver to refresh the workspace lockfile. `cargo set-version`
cannot do this: it updates path dependencies and resolves before the NIF's
requirement changes, which breaks a release that moves Tree-sitter versions.
Commit every manifest and lockfile the preparation touches.

Nothing built here resolves these requirements, so
`check-crate-deps` is the only thing that can see drift. That is how
[#1118](https://github.com/leandrocp/lumis/issues/1118) shipped: `lumis` 0.12.1 called
`lumis-core` 2.2.0 API while requiring `"2"`.

## Versions in the agent skill

`skills/lumis/SKILL.md` spells package versions out. `release-prepare` runs
`mise run check-skill-versions --fix` after it sets a package's version, so the
release pull request carries the new version whenever the old one would stop
installing current releases:

- Ranges such as `^0.10.15` keep working across patches, so a patch release
  leaves the skill alone. A new series, such as 0.11, rewrites them.
- Maven has no range here, so every `maven-lumis` release rewrites its version.

A new series can break the skill's example for that package, and nothing tests
those examples. Run the example before merging a release pull request that
changes the skill. The skill is live from the merge, a few minutes before the
registry has the new version.

## Publishing to npm

The four JavaScript integrations declare Lumis as a required peer. Packing
rewrites their `workspace:^` peer range to the workspace's current Lumis version.
When a Lumis release falls outside the published range, test and release the
integrations against it too, in the publish order above. For example, `^0.9.4`
does not accept `0.10.0`.

No token. The release workflows request `id-token: write` and npm exchanges that
OIDC identity for a short-lived publish token, which the registry grants only
because the package names the workflow that asked. `--provenance` was always the
same identity being used for attestation; trusted publishing keeps it and drops
the long-lived credential that sat beside it.

This is not a preference. Write-enabled granular tokens have been capped at 90
days since September 2025, classic tokens stopped being issued in November 2025,
and publishing a new version directly with a token is removed in January 2027 —
which is every `npm publish` here. Direct publish stays available to a trusted
publisher; only the token path goes away.

Trust is configured **per package**, and this repository publishes 152:

| | count | workflow |
| --- | --- | --- |
| `@lumis-sh/wasm-*` parsers | 122 | `wasm-release.yml` |
| `@lumis-sh/lumis-native-*` platform packages | 8 | `javascript-release.yml` |
| `@lumis-sh/cli-*` platform packages | 8 | `javascript-release.yml` |
| `@lumis-sh/wasm-bundle-*` | 6 | `wasm-release.yml` |
| `@lumis-sh/queries` | 1 | `wasm-release.yml` |
| `lumis`, `cli`, `themes`, `react`, `markdown-it-lumis`, `rehype-lumis`, `vite` | 7 | `javascript-release.yml` |

```sh
mise run npm-trust
```

That visits each one and skips those already configured. Both lists are derived
rather than written down — the parsers, the bundles and the queries package
from `dev wasm-packages`, which reads `languages.toml`, the rest from
`mise run release-packages` and the platform package directories — so
a package added to either cannot be forgotten. `mise run npm-packages` prints
what it will visit.

A package that *moves* between workflows is the case the skip does not cover.
Trust is stored per package on npm, so the old workflow keeps its entry and the
new one has none until this runs; publishing from the new one answers `404 Not
Found` on the PUT, which reads like the package does not exist. Run
`mise run npm-trust` after changing which workflow publishes something.

Run it locally, in a terminal. Being logged in is not enough: reading and
writing a trusted publisher both need a 2FA challenge, npm refuses a bypass-2FA
token, and it will not prompt at all unless **stdout is a terminal** — so this
cannot run in CI, under a pipe, or with its output redirected to a file.

Expect to answer the challenge several times. npm's approval lasts about five
minutes and the calls are spaced two seconds apart as npm asks, so a full pass
over 152 packages outlives it. The task notices and re-prompts rather than
failing. The approval covers only the command that asked for it, so the read
after the prompt gets through only when npm's authentication page was told to
skip two-factor for the next few minutes; choose that, or the task stops.

Three traps:

- **A configuration nothing publishes through expires after 48 hours.** npm
  still lists it, and `npm trust list` shows no status, but every exchange
  against it fails and the PUT answers `404 Not Found`. Only the package's
  settings page says *Expired*. The task flags any configuration that no
  published version used, with the `npm trust revoke` command to clear it;
  rerun the task afterwards and let a release publish within two days.

- **`--allow-publish` has to be explicit.** Configurations created after
  3 September 2026 default to `npm stage publish`, and that date has passed.
  Without the flag the configuration looks right and every publish fails on
  permissions.
- **npm 11.15.0 or later locally**, or `--allow-publish` never reaches the
  registry and the call fails with a `400` and no body.

The runners pin `npm@12` for the same family of reason. OIDC publishing needs
11.5.1 at minimum and Node 24 LTS bundles 11.19.0, so the pin is about knowing
which client publishes rather than reaching a floor — `lts/*` moves, and
`pnpm publish` shells out to whichever `npm` is on `PATH` rather than doing the
exchange itself.

It is the major rather than a version so there is nothing to maintain between
majors. npm publishes no `lts` or `stable` tag, and `latest` would let the next
major arrive in the middle of a release — npm 12 blocked dependency lifecycle
scripts by default and made unknown CLI flags throw, neither of which touches
this path, but neither of which was announced here either.

### What the trust relationship does and does not pin

npm records two claims: the **repository** and the **workflow filename**. There
is no branch claim, so anything that gets `javascript-release.yml` or
`wasm-release.yml` to run in this repository with `id-token: write` can mint a
publish token. `npm trust` says so while configuring: *anyone with GitHub
repository write access can publish*. That was equally true of `NPM_TOKEN`,
which any branch's workflow could read, so this is not a new exposure — but it
is not one trusted publishing removes either.

What holds the line today is the ref guard on the publishing jobs: `main`, or a
release tag such as `npm-wasm-bundle-*/v*`, which `release-tag.yml` pushes but
anyone with write access can too. Note what that is worth: `workflow_dispatch`
runs the workflow file **from the ref you pick**, so the guard is only as good
as the file on that branch. npm's third, optional claim is a GitHub
**environment**, which would move the check into repository settings where a
branch cannot rewrite it. It is deliberately not used. Adding it later means revoking and re-adding all 152
configurations, so it is a decision to revisit as a whole, not per package.

Two things do limit the damage:

- **The token is scoped to one package and lives for minutes.** The exchange is
  `POST /-/npm/v1/oidc/token/exchange/package/<pkg>`, so a run publishing
  `@lumis-sh/themes` cannot touch `@lumis-sh/lumis`. `NPM_TOKEN` covered the
  whole `@lumis-sh` scope and did not expire.
- **`id-token: write` is kept out of jobs that run third-party code.** In
  `javascript-release.yml` the `stage` job installs dependencies, runs their
  lifecycle scripts and builds each package, then packs tarballs and stops; only
  `publish` can reach npm, and it holds no source tree. That split is the whole
  reason `stage` packs rather than publishes. `wasm-release.yml` is the same
  shape: each parser's pipeline in `wasm-release-parser.yml` has a `build` job
  that compiles or fetches the parser and stages both packages with `contents: read` and
  nothing more, and a `publish-npm` job that publishes the artifact it
  uploaded. Neither a grammar's C nor a crate's build script is ever in a job
  that can publish. npm checks the calling workflow's filename for a reusable
  workflow, so `wasm-release.yml` stays the trusted publisher.

Neither workflow has a `pull_request` trigger, so a fork cannot reach any of
this.

### A brand-new package

npm has no equivalent of PyPI's pending publishers: a package must exist before
it can name a trusted publisher. So the first release of a genuinely new
package — a language added to `languages.toml`, a new platform — cannot be
configured in advance, and its first publish fails. For a new language that is
the `publish-npm` job of the WASM Release run that
[the queries release](#queries-package) starts on `main`, not the run of the
merge that added the language. That run's `staged-<parser>` artifact holds the
package, under `publish/<parser>`, and is kept for one day;
`gh workflow run wasm-release.yml --ref main` stages it again. Publish that one
version by hand, then:

```sh
mise run npm-trust @lumis-sh/wasm-<name>
```

Everything already on npm is unaffected; this is only about packages npm has
never seen.

## npm CLI

`npm-cli` owns its version and changelog. Shared Rust CLI changes publish through
`cargo-lumis-cli` first; once crates.io accepts them, `rust-release.yml` opens
`align-npm-cli` to update the package's `binaryVersion`. Merge that small pull request,
then `release-prepare.yml` opens the normal `npm-cli` release pull request. npm-only
changes continue through the normal flow without a Cargo release.

The alignment PR uses `chore(javascript): update npm CLI binary to <version>`.
`cliff.toml` explicitly includes that subject under Dependencies, so it triggers
an npm patch release and appears in the changelog. Other chores stay excluded.
`release-needed` uses the same filters as `release-plan` and `release-prepare`.

## CLI binaries

`cli-binary-release.yml` publishes macOS, glibc Linux, musl Linux, and Windows
archives to the `cargo-lumis-cli/v*` GitHub Release. Unix archives use `.tar.gz`;
Windows uses `.zip`. Every archive has a matching SHA-256 file and build
provenance attestation. The shell and PowerShell installers, Homebrew,
`cargo-binstall`, and mise's GitHub backend all consume those GitHub Release
assets. GitHub is the canonical binary host; the CLI artifacts are not mirrored
to R2.

### Source archives

CLI source releases use the `cargo-lumis-cli/v*` tags. See the
[source build instructions](docs/content/cli/install.mdx#building-from-source)
for package maintainers.

The `.gitattributes` files in `crates/lumis-cli`, `crates/lumis`, and
`crates/lumis-core` exclude the crate-local `languages.toml` and `queries`
symlinks from GitHub source archives so MSYS2 can extract them. Source builds
read the root files, which remain in the archive. Keep the links in Git:
Cargo uses them to package those files when publishing crates from a checkout.

`release-packages` includes those three files in the `cargo-lumis-cli` paths, so
archive packaging fixes prepare a CLI patch release and appear in its changelog.
Keep these rules out of the root `.gitattributes`: the CLI does not release on
its edits, which are almost always `linguist-*` reclassifications. Release paths
can name individual files or directories.

Rust CI extracts a source archive with MSYS2 and tests the CLI from that
directory using MSVC.

## Elixir package

`packages/elixir/lumis/native/lumis_nif/Cargo.lock` resolves `lumis-core` and
`lumis-wasm-runtime` from crates.io, so `hex-lumis` can only be prepared once those are
published. `mise run elixir-nif-lock-check --fix` refreshes it; `rust-release.yml` runs
it after each `cargo publish` and opens `refresh-nif-lock`. **Merge that before
`hex-lumis`.** A red `Standalone packaged NIF lockfile` on `main` means it has not
landed, and `hex-lumis` is `continue-on-error` in `release-prepare.yml` for the same
reason.

A pull request that needs lumis crates not yet on crates.io can point the NIF at
them with a `[patch.crates-io]` table in `lumis_nif/Cargo.toml`, pinned to a commit.
`elixir-release.yml` refuses to publish while that table is there: publish the
crates, remove it, and run `mise run elixir-nif-lock-check --fix`.

`elixir-release.yml` uploads NIFs to a GitHub Release and mirrors them to R2
(`artifacts.lumis.sh`); a missing `R2_*` secret fails the release. Checksums come from
GitHub, which `Lumis.Native.ArtifactURL` defaults to.

`elixir-release.yml` decides how the shipped NIFs are built, so `release-packages`
includes it in the `hex-lumis` paths: a change there prepares a release and appears
in its changelog. Pull requests that touch it, `packages/elixir/lumis/native` or
`test/precompiled_smoke.exs` run the same build matrix, and its artifact checks,
without publishing. `refresh-nif-lock` is the exception: it only checks the
lockfile, because the `hex-lumis` tag builds and smoke tests the same NIFs before
it publishes.

Before anything is published, `test/precompiled_smoke.exs` installs the NIFs just
built through rustler_precompiled on Rocky Linux 8, Ubuntu 22.04, Debian 13 and
Alpine, next to mdex_native's Lumis build, and checks both highlight. A failure
stops the GitHub Release and Hex. Run it locally against downloaded artifacts with
`elixir test/precompiled_smoke.exs`, `RUSTLER_PRECOMPILED_GLOBAL_CACHE_PATH` set to
their directory and a matching `checksum-Elixir.Lumis.Native.exs` in the package.

## Queries package

`wasm-queries` releases `@lumis-sh/queries` and `lumis_queries` together, under
one version, through a release pull request. Merging a query change publishes
neither: the change joins `release/wasm-queries`, and merging that pull request
publishes every change since the last release as one version.

- `wasm-queries.json` records the last prepared release: its version and, for
  each language, the SHA-256 of its queries entry, which covers the grammar
  revision, the entry format and the query text. A release pull request opens
  when a language's entry is no longer the recorded one, one patch above the
  record and every version either registry has. It also opens when `mise.toml`
  moves to a new Tree-sitter series, at that series' first version and with no
  query changed, because every parser of the new series waits for a queries
  release of that series. `release-prepare.yml` rewrites
  it on every push to `main`, so its diff lists the languages the release
  changes. A language `languages.toml` dropped opens none, because the package
  keeps the file it was released with.
- The record decides whether a release is due, not the registries. Between the
  merge of a release pull request and its publish they still hold the release
  before, and would ask for the same version again.
- The tag `wasm-queries/v<version>` publishes from `wasm-release.yml`.
  `mise run wasm-queries-plan --version <version>` stages every language's file
  and compares it with the newest release on either registry. Changed files go
  to both registries under the tag's version, and the plan fails when that
  version is not above every release they have. When every file equals the
  newest release, a registry that lacks it receives it and one that has it
  receives nothing, so a tag run that failed on one registry is safe to run
  again.
- Each changed language is checked first. `mise run wasm-queries-check <ids>`
  runs `mise run wasm-check` against the parser npm publishes for the grammar
  revision `languages.toml` pins, and builds the parser when npm has no release
  of that revision. A language that fails publishes nothing. Fix its query on
  `main`, and the next release pull request takes the next version.
- A language's entry for the grammar revision before the pinned one is carried
  from the newest release unchanged, and is not checked again. A grammar that
  moved twice between two releases gets no entry for the revision in between,
  and a project on that parser keeps the queries inside its parser package.
- npm and Hex publish in parallel. The npm job ends once the registry lists the
  version, and publishes nothing when the version is listed already.
- Every queries tag shares one concurrency group, so two releases merged
  minutes apart publish in the order they were tagged. A third tag pushed while
  one runs and one waits cancels the waiting run, and that version is never
  published. Nothing is lost: the newer release holds its changes.
- A merge that adds a language publishes no parser. The npm package imports
  the language's file from `@lumis-sh/queries` and cannot be installed before a
  release ships it, so the parser plan leaves the parser out and lists it under
  `awaiting_queries`. Hex waits too: a parser job that publishes nothing to npm
  stages Hex from the package npm has. The same holds for a language id added
  to a parser package that is already published, which keeps its current
  release on both registries meanwhile. A parser that `requires` such a
  language, directly or through another one, waits as well: its npm package
  imports that language by name from the package that ships it.
- Once the tag publishes to npm, `parsers-after-queries` starts
  `wasm-release.yml` on `main`, and that plan publishes the parsers that
  waited, on npm and Hex. It is a separate run, started after the queries
  release is on npm, so a parser that fails there leaves the queries release
  published on both registries. A package npm has never seen fails its
  `publish-npm` job there, as [a brand-new package](#a-brand-new-package) does,
  while its Hex package publishes. A bundle that gains the language fails its
  `bundle-check` until the parser is on that registry.
- The release pull request runs the plan with the recorded version, the check
  and the staging, and publishes nothing. Any other pull request does the same
  at the next patch, and its run summary lists the languages it changes.

## Java package

`maven-lumis` releases `sh.lumis:lumis` through a release pull request like any
other package; `release-prepare` sets the version in `pom.xml`. Its jar embeds the
`lumis` crate built from source, with every language and its processed queries, so
changes under `crates/lumis`, `crates/lumis-core`, `crates/lumis-wasm-runtime`,
`queries/processed` and `languages.toml` release it too, with no wait for crates.io.

`java-release.yml` publishes on the `maven-lumis/v*` tag. It builds the WebAssembly
module from the tagged tree and runs `mvn -Prelease deploy`, which needs the secrets
`MAVEN_CENTRAL_USERNAME`, `MAVEN_CENTRAL_PASSWORD`, `MAVEN_GPG_PRIVATE_KEY` and
`MAVEN_GPG_PASSPHRASE`. Central publishes the upload without a manual step. The run
ends once Central validates the upload. Publishing then took 7 to 28 minutes in the
last two releases, and a failure there shows only in the Central Portal, so check
that the version is published. A deployment that fails validation stays
unpublished: drop it in the Central Portal.
A re-run of the tag rebuilds the same tree, so it only helps with a transient
failure; for a rejected artifact, follow [Failed release](#failed-release). A
version Central has published cannot be removed, so fix that with a patch release.

## CI on the release commit

Branch workflows skip a `chore(release):` head commit and any `release/*` pull request.

- **The pull request half keys on the branch, not the title, and must stay that way.**
  A title is contributor-controlled; keying on it would let anyone skip the whole matrix.
- Do not use `[skip ci]` — it keys on the same commit the tag points at, so it would
  suppress the publish too.
- A misspelled subject runs the full matrix against a bare version bump, and
  `Standalone packaged NIF lockfile` fails on a crates.io version that does not exist yet.
- macOS, nightly Rust and the MSRV on Windows run once a day on `main`, not on every
  push. Before the first merge of a release, start both workflows on `main` and wait
  for them to pass. They test the code you are about to ship, not the version bump
  that the release commit adds. If another change lands on `main` before that merge,
  run them again:

  ```sh
  gh workflow run rust.yml --ref main
  gh workflow run elixir-nif-rust.yml --ref main
  ```

- Tag workflows and `release-prepare.yml` carry no guard and must not grow one.
  `crate-deps` in `rust.yml` is exempt on purpose — it reads manifests, not the registry.

## Tags

`<package>/v<version>` — `cargo-lumis-core/v2.5.0`, `npm-lumis/v0.7.1`, `hex-lumis/v0.3.0`.
Created with `CI_TOKEN`, not `GITHUB_TOKEN`, which raises no events and would never
start the publish.
