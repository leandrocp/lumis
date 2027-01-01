use anyhow::{bail, ensure, Context, Result};
use clap::{Parser, Subcommand};
use lumis::events::HighlightEvent;
use lumis::highlight::{highlight_events_with_options, HighlightOptions};
use lumis::languages::Language;
use lumis_wasm_runtime::{parser_filename, LanguagePackage, PackagedLanguage, ParserMetadata};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fmt::Write as _;
use std::fs;
use std::io::{Read as _, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use xz2::write::XzEncoder;

mod compact_tables;
mod java_catalog;
mod java_wasm;
mod queries_package;
mod split_lexer;
mod stress;
mod theme_licenses;
mod wasi_sdk;

#[derive(Parser)]
#[command(version)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    GenCss,
    FilterThemeUpdates {
        #[arg(default_value = "")]
        name: String,
    },
    SyncThemes,
    SyncCss,
    ListThemes,
    GenThemesMd {
        /// Fail if a generated listing or notice is stale instead of writing it.
        #[arg(long)]
        check: bool,
    },
    LangsList,
    UpgradeParsers {
        #[arg(default_value = "")]
        name: String,
    },
    FetchParsers {
        #[arg(default_value = "")]
        name: String,
    },
    CompressParsers {
        #[arg(default_value = "")]
        name: String,
    },
    UpgradeQueries {
        #[arg(default_value = "")]
        name: String,
    },
    FetchQueries {
        #[arg(default_value = "")]
        name: String,
    },
    CargoUpdateDep {
        #[arg(default_value = "")]
        name: String,
    },
    CargoUpdateFeatures,
    CheckCrateDeps {
        #[arg(long)]
        fix: bool,
    },
    CheckWasi,
    SetCrateVersion {
        name: String,
        version: semver::Version,
    },
    PreprocessQueries {
        #[arg(default_value = "")]
        name: String,
    },
    GenHighlights,
    GenLanguagesMd,
    GenLanguageCatalog {
        #[arg(long)]
        check: bool,
    },
    BuildWasm {
        #[arg(default_value = "")]
        name: String,
    },
    /// Build the WebAssembly module the Java package compiles to bytecode.
    BuildJavaWasm,
    StageWasm {
        name: String,
        /// The version to stage. Defaults to the next free patch on npm, which
        /// is what a one-off local staging wants; the release pipeline passes
        /// the version its plan resolved, so every job agrees on one.
        #[arg(long)]
        version: Option<String>,
        /// The `@lumis-sh/queries` version the package's dependency range
        /// starts at. Defaults to the first release on npm that ships every
        /// language of the package; a check that stages its own queries
        /// package passes that package's version.
        #[arg(long)]
        queries_version: Option<String>,
    },
    /// Write the Hex package for a parser, from what `stage-wasm` already built.
    StageHexWasm {
        name: String,
    },
    /// Write the npm and Hex queries packages: every language's queries,
    /// apart from the parsers.
    StageQueries {
        /// The version to stage. Defaults to the first of the Tree-sitter series.
        #[arg(long)]
        version: Option<String>,
        /// The `queries` directory of the last released queries package. Each
        /// language keeps the entry it holds for the grammar revision before
        /// the current one.
        #[arg(long)]
        published: Option<PathBuf>,
    },
    /// Write a parser's `.wasm` from its Hex release, where `build-wasm` would.
    FetchHexWasm {
        name: String,
        #[arg(long)]
        version: String,
    },
    /// Write a parser's `.wasm` from its npm release, where `build-wasm` would.
    FetchNpmWasm {
        name: String,
        #[arg(long)]
        version: String,
    },
    /// Write a parser's `.wasm` from its newest npm release, where
    /// `build-wasm` would, and print that release's version. Prints nothing
    /// when the release was built from another grammar revision than
    /// `languages.toml` pins.
    FetchReleasedWasm {
        name: String,
    },
    /// Plan a release of the queries package: its version, which registries
    /// are missing it and which languages changed. Emits JSON, and leaves the
    /// last release's `queries` directory in `tmp/wasm/queries/published` for
    /// `stage-queries --published`.
    QueriesReleasePlan {
        /// The version a release tag names, which changed files publish
        /// under. Defaults to the next patch, which is what a preview wants.
        #[arg(long)]
        version: Option<String>,
    },
    /// Print the version the queries package releases next, or nothing while
    /// every language's queries are the ones `wasm-queries.json` records.
    QueriesPreparePlan,
    /// Record a queries release at `version` in `wasm-queries.json`.
    QueriesPrepare {
        version: semver::Version,
    },
    /// Plan a release: the version each parser resolves to, and which
    /// registries are missing it. Emits JSON for the workflow matrix.
    WasmReleasePlan {
        #[arg(default_value = "")]
        filter: String,
    },
    /// Write the npm package of a bundle, or of every bundle, from languages.toml.
    StageNpmBundle {
        name: Option<String>,
        #[arg(long, default_value = NPM_BUNDLE_STAGE)]
        out: String,
    },
    /// Write the Hex meta-package for a bundle from languages.toml.
    StageHexBundle {
        name: String,
    },
    /// Print the version a bundle release package (`npm-wasm-bundle-full`) takes
    /// next, or nothing when its bundle matches `wasm-bundles.json`.
    WasmBundlePlan {
        package: String,
    },
    /// Record a bundle release package at `version` in `wasm-bundles.json`.
    WasmBundlePrepare {
        package: String,
        version: semver::Version,
    },
    /// Fail unless every member of a bundle release package is on its registry.
    WasmBundleCheck {
        package: String,
    },
    /// Decide whether the tag of a bundle release package publishes. Emits JSON.
    WasmBundlePublishPlan {
        package: String,
        version: String,
    },
    /// Write the committed test parsers as a Lumis store directory.
    StageTestParsers {
        #[arg(default_value = "target/test-parsers")]
        out: String,
    },
    /// List parsers whose published package no longer matches languages.toml.
    WasmNeeded {
        #[arg(default_value = "")]
        filter: String,
        #[arg(default_value = "false")]
        force: String,
    },
    WasmMeta {
        name: String,
    },
    /// List the npm package of every parser `wasm-release.yml` publishes.
    WasmPackages,
    /// Measure the published parsers into `parser-sizes.json`, for the docs table.
    WasmSizes {
        #[arg(default_value = "")]
        filter: String,
        /// Re-download parsers already measured at their published version.
        #[arg(long)]
        force: bool,
    },
    RenderConformance {
        source: String,
        #[arg(short = 'l', long)]
        language: String,
        #[arg(short = 'f', long)]
        formatter: String,
        #[arg(short = 't', long)]
        theme: Option<String>,
        #[arg(long)]
        themes: Vec<String>,
        #[arg(long)]
        default_theme: Option<String>,
        #[arg(long)]
        rainbow_brackets: bool,
        #[arg(long)]
        word_diff: bool,
        #[arg(long, value_enum, default_value_t)]
        structure: FixtureStructure,
    },
    DumpEvents {
        source: String,
        #[arg(short = 'l', long)]
        language: String,
    },
    VerifyConformance {
        #[arg(default_value = "")]
        name: String,
    },
    RegenConformance {
        #[arg(default_value = "")]
        name: String,
    },
    /// Run the generated stress-test corpus through the native Rust API.
    Stress {
        #[arg(long, default_value = "target/stress-test/corpus/manifest.json")]
        manifest: String,
        #[arg(long, default_value = "target/stress-test/rust.json")]
        output: String,
        #[arg(long, default_value_t = 1)]
        iterations: usize,
        #[arg(long, default_value_t = 30_000)]
        max_case_ms: u128,
        #[arg(long, default_value_t = 32.0)]
        max_output_amplification: f64,
        #[arg(long)]
        characterize: bool,
    },
}

fn main() -> Result<()> {
    let cli = Cli::parse();

    match cli.command {
        Commands::GenCss => gen_css(),
        Commands::FilterThemeUpdates { name } => filter_theme_updates(&name),
        Commands::SyncThemes => sync_themes(),
        Commands::SyncCss => sync_css(),
        Commands::ListThemes => list_themes(),
        Commands::GenThemesMd { check } => gen_themes_md(check),
        Commands::LangsList => langs_list(),
        Commands::UpgradeParsers { name } => upgrade_parsers(&name),
        Commands::FetchParsers { name } => fetch_parsers(&name),
        Commands::CompressParsers { name } => compress_parsers(&name),
        Commands::UpgradeQueries { name } => upgrade_queries(&name),
        Commands::FetchQueries { name } => fetch_queries(&name),
        Commands::CargoUpdateDep { name } => cargo_update_dep(&name),
        Commands::CargoUpdateFeatures => cargo_update_features(),
        Commands::CheckCrateDeps { fix } => check_crate_deps(fix),
        Commands::CheckWasi => check_wasi(),
        Commands::SetCrateVersion { name, version } => set_crate_version(&name, &version),
        Commands::PreprocessQueries { name } => preprocess_queries(&name),
        Commands::GenHighlights => gen_highlights(),
        Commands::GenLanguagesMd => gen_languages_md(),
        Commands::GenLanguageCatalog { check } => gen_language_catalog(check),
        Commands::BuildWasm { name } => build_wasm(&name),
        Commands::BuildJavaWasm => java_wasm::build(),
        Commands::StageWasm {
            name,
            version,
            queries_version,
        } => stage_wasm(&name, version.as_deref(), queries_version.as_deref()),
        Commands::StageHexWasm { name } => stage_hex_wasm(&name),
        Commands::StageQueries { version, published } => queries_package::stage(
            &read_languages_toml()?,
            version.as_deref(),
            published.as_deref(),
        ),
        Commands::FetchHexWasm { name, version } => fetch_hex_wasm(&name, &version),
        Commands::FetchNpmWasm { name, version } => fetch_npm_wasm(&name, &version),
        Commands::FetchReleasedWasm { name } => fetch_released_wasm(&name),
        Commands::QueriesReleasePlan { version } => {
            queries_package::release_plan(&read_languages_toml()?, version.as_deref())
        }
        Commands::QueriesPreparePlan => queries_package::prepare_plan(&read_languages_toml()?),
        Commands::QueriesPrepare { version } => {
            queries_package::prepare(&read_languages_toml()?, &version.to_string())
        }
        Commands::WasmReleasePlan { filter } => wasm_release_plan(&filter),
        Commands::StageNpmBundle { name, out } => {
            stage_npm_bundles(name.as_deref(), Path::new(&out))
        }
        Commands::StageHexBundle { name } => stage_hex_bundle(&name),
        Commands::WasmBundlePlan { package } => wasm_bundle_plan(&package),
        Commands::WasmBundlePrepare { package, version } => wasm_bundle_prepare(&package, &version),
        Commands::WasmBundleCheck { package } => wasm_bundle_check(&package),
        Commands::WasmBundlePublishPlan { package, version } => {
            wasm_bundle_publish_plan(&package, &version)
        }
        Commands::StageTestParsers { out } => stage_test_parsers(Path::new(&out)),
        Commands::WasmNeeded { filter, force } => wasm_needed(&filter, &force),
        Commands::WasmMeta { name } => wasm_meta(&name),
        Commands::WasmPackages => wasm_packages(),
        Commands::WasmSizes { filter, force } => wasm_sizes(&filter, force),
        Commands::RenderConformance {
            source,
            language,
            formatter,
            theme,
            themes,
            default_theme,
            rainbow_brackets,
            word_diff,
            structure,
        } => render_conformance(
            &source,
            &language,
            &formatter,
            theme,
            themes,
            default_theme,
            HighlightOptions::new()
                .rainbow_brackets(rainbow_brackets)
                .word_diff(word_diff),
            structure,
        ),
        Commands::DumpEvents { source, language } => dump_events(&source, &language),
        Commands::VerifyConformance { name } => verify_conformance(&name),
        Commands::RegenConformance { name } => regen_conformance(&name),
        Commands::Stress {
            manifest,
            output,
            iterations,
            max_case_ms,
            max_output_amplification,
            characterize,
        } => stress::run(stress::Options {
            manifest: PathBuf::from(manifest),
            output: PathBuf::from(output),
            iterations,
            max_case_ms,
            max_output_amplification,
            characterize,
        }),
    }
}

#[allow(clippy::too_many_arguments)]
fn render_conformance(
    source: &str,
    language: &str,
    formatter: &str,
    theme: Option<String>,
    themes: Vec<String>,
    default_theme: Option<String>,
    options: HighlightOptions<'static, 'static>,
    structure: FixtureStructure,
) -> Result<()> {
    let language = parse_language(language)?;
    print!(
        "{}",
        render_formatter_output(
            source,
            language,
            formatter,
            theme,
            themes,
            default_theme,
            options,
            structure,
            vec![],
        )?
    );
    Ok(())
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
enum SerializableHighlightEvent {
    Start {
        scope: String,
        language: String,
    },
    Source {
        start: usize,
        end: usize,
    },
    End,
    DecorationStart {
        decoration: SerializableDecoration,
    },
    DecorationEnd,
    AnnotationStart {
        range: std::ops::Range<usize>,
        data: Value,
    },
    AnnotationEnd,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
enum SerializableDecoration {
    RainbowBracket { depth: usize },
    DiffWord { kind: String },
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
struct FixtureAnnotation {
    range: std::ops::Range<usize>,
    data: Value,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct FixtureMetadata {
    name: String,
    language: String,
    theme: String,
    rainbow_brackets: bool,
    word_diff: bool,
    annotations: Vec<FixtureAnnotation>,
    structure: FixtureStructure,
    html_multi_themes: Option<HtmlMultiThemesFixture>,
    budget: Option<FixtureBudget>,
    returns_within: Option<u64>,
    skip: BTreeMap<String, String>,
}

/// The limits a fixture renders under. An absent limit keeps its default.
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct FixtureBudget {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    time_limit: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    match_limit: Option<u32>,
}

impl From<FixtureBudget> for lumis::Budget {
    fn from(fixture: FixtureBudget) -> Self {
        let mut budget = Self::new();
        if let Some(time_limit) = fixture.time_limit {
            budget = budget.time_limit(Some(time_limit));
        }
        if let Some(match_limit) = fixture.match_limit {
            budget = budget.match_limit(match_limit);
        }
        budget
    }
}

/// What the three HTML outputs of a fixture write around the tokens.
#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
enum FixtureStructure {
    #[default]
    Block,
    Inline,
}

impl FixtureStructure {
    // `serde`'s `skip_serializing_if` hands the predicate a reference.
    #[allow(clippy::trivially_copy_pass_by_ref)]
    fn is_block(&self) -> bool {
        *self == Self::Block
    }
}

impl From<FixtureStructure> for lumis::formatters::html::HtmlStructure {
    fn from(structure: FixtureStructure) -> Self {
        match structure {
            FixtureStructure::Block => Self::Block,
            FixtureStructure::Inline => Self::Inline,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct HtmlMultiThemesFixture {
    themes: BTreeMap<String, String>,
    /// Absent means CSS-variables-only mode, which is its own rendering branch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    default_theme: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    highlight_lines: Vec<usize>,
}

// `serde`'s `skip_serializing_if` hands the predicate a reference.
#[allow(clippy::trivially_copy_pass_by_ref)]
fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct FixtureFile {
    name: String,
    language: String,
    theme: String,
    // Omitted from the JSON when false so non-rainbow fixtures stay unchanged.
    #[serde(default, skip_serializing_if = "is_false")]
    rainbow_brackets: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    word_diff: bool,
    #[serde(default, skip_serializing_if = "FixtureStructure::is_block")]
    structure: FixtureStructure,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    html_multi_themes: Option<HtmlMultiThemesFixture>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    annotations: Vec<FixtureAnnotation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    budget: Option<FixtureBudget>,
    /// The milliseconds any one render of the fixture may take, once its
    /// language is loaded. Every runner times each render against it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    returns_within: Option<u64>,
    /// Runtimes that cannot run this fixture yet, each with the reason. Rust
    /// renders every fixture, since it generates them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    skip: BTreeMap<String, String>,
    #[serde(default)]
    events: Vec<SerializableHighlightEvent>,
}

struct FixtureOutputs {
    metadata: FixtureMetadata,
    events: Vec<SerializableHighlightEvent>,
    html_inline: String,
    html_linked: String,
    html_multi_themes: String,
    terminal: String,
    bbcode: String,
}

fn serialize_events<T: Serialize>(
    events: Vec<HighlightEvent<'_, T>>,
) -> Vec<SerializableHighlightEvent> {
    events
        .into_iter()
        .map(|event| match event {
            HighlightEvent::Start {
                scope_index,
                language,
            } => SerializableHighlightEvent::Start {
                scope: lumis::highlights::HIGHLIGHT_NAMES[scope_index].to_string(),
                language,
            },
            HighlightEvent::Source { start, end } => {
                SerializableHighlightEvent::Source { start, end }
            }
            HighlightEvent::End => SerializableHighlightEvent::End,
            HighlightEvent::DecorationStart {
                decoration: lumis::decorations::Decoration::RainbowBracket { depth },
            } => SerializableHighlightEvent::DecorationStart {
                decoration: SerializableDecoration::RainbowBracket { depth },
            },
            HighlightEvent::DecorationStart {
                decoration: lumis::decorations::Decoration::DiffWord { kind },
            } => SerializableHighlightEvent::DecorationStart {
                decoration: SerializableDecoration::DiffWord {
                    kind: kind.as_str().to_string(),
                },
            },
            HighlightEvent::DecorationEnd => SerializableHighlightEvent::DecorationEnd,
            HighlightEvent::AnnotationStart { range, data } => {
                SerializableHighlightEvent::AnnotationStart {
                    range,
                    data: serde_json::to_value(data).expect("serializable annotation data"),
                }
            }
            HighlightEvent::AnnotationEnd => SerializableHighlightEvent::AnnotationEnd,
            _ => unreachable!("unsupported conformance event"),
        })
        .collect()
}

fn parse_language(language: &str) -> Result<Language> {
    language
        .parse()
        .map_err(|_| anyhow::anyhow!("invalid language '{language}'"))
}

fn fixture_root() -> PathBuf {
    PathBuf::from("fixtures/conformance")
}

fn fixture_theme(name: &str) -> Result<lumis::themes::Theme> {
    let path = PathBuf::from("fixtures/conformance-themes").join(format!("{name}.json"));
    if path.is_file() {
        return Ok(lumis::themes::from_file(path)?);
    }
    Ok(lumis::themes::get(name)?)
}

fn selected_fixture_dirs(name: &str) -> Result<Vec<PathBuf>> {
    let root = fixture_root();
    if name.is_empty() {
        let mut dirs = fs::read_dir(&root)?
            .filter_map(|entry| {
                let entry = entry.ok()?;
                if !entry.file_type().ok()?.is_dir() {
                    return None;
                }
                Some(entry.path())
            })
            .collect::<Vec<_>>();
        dirs.sort();
        return Ok(dirs);
    }

    let dir = root.join(name);
    if !dir.is_dir() {
        bail!("fixture '{name}' not found");
    }
    Ok(vec![dir])
}

// Keep the fixture fields explicit so this extraction cannot introduce a
// second formatter configuration model.
#[allow(clippy::too_many_arguments)]
fn render_html_multi_themes_fixture(
    source: &str,
    language: Language,
    themes: Vec<String>,
    default_theme: Option<String>,
    options: HighlightOptions<'static, 'static>,
    structure: FixtureStructure,
    highlight_lines: Vec<usize>,
    output: &mut Vec<u8>,
) -> Result<()> {
    if themes.is_empty() {
        bail!("html-multi-themes requires at least one --themes entry");
    }

    let mut theme_map = std::collections::HashMap::new();
    for spec in themes {
        let (name, theme_id) = spec
            .split_once(':')
            .ok_or_else(|| anyhow::anyhow!("invalid theme spec '{spec}'"))?;
        theme_map.insert(name.to_string(), fixture_theme(theme_id)?);
    }

    let mut builder = lumis::HtmlMultiThemesBuilder::new();
    builder
        .language(language)
        .structure(structure.into())
        .themes(theme_map);

    if let Some(default_theme) = default_theme {
        builder.default_theme(default_theme);
    }
    if !highlight_lines.is_empty() {
        builder.highlight_lines(Some(lumis::formatters::html_inline::HighlightLines {
            lines: highlight_lines
                .into_iter()
                .map(|line| line..=line)
                .collect(),
            style: Some(lumis::formatters::html_inline::HighlightLinesStyle::Theme),
            class: None,
        }));
    }

    let formatter = builder.build().map_err(|e| anyhow::anyhow!("{e}"))?;
    lumis::write_highlight_with_options(output, source, formatter, options)?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn render_formatter_output(
    source: &str,
    language: Language,
    formatter: &str,
    theme: Option<String>,
    themes: Vec<String>,
    default_theme: Option<String>,
    options: HighlightOptions<'static, 'static>,
    structure: FixtureStructure,
    highlight_lines: Vec<usize>,
) -> Result<String> {
    let mut output = Vec::new();

    match formatter {
        "html-inline" => {
            let theme_name = theme.unwrap_or_else(|| "dracula".to_string());
            let theme = fixture_theme(&theme_name)?;
            let formatter = lumis::HtmlInlineBuilder::new()
                .language(language)
                .structure(structure.into())
                .theme(Some(theme))
                .build()
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            lumis::write_highlight_with_options(&mut output, source, formatter, options)?;
        }
        "html-linked" => {
            let formatter = lumis::HtmlLinkedBuilder::new()
                .language(language)
                .structure(structure.into())
                .build()
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            lumis::write_highlight_with_options(&mut output, source, formatter, options)?;
        }
        "html-multi-themes" => {
            render_html_multi_themes_fixture(
                source,
                language,
                themes,
                default_theme,
                options,
                structure,
                highlight_lines,
                &mut output,
            )?;
        }
        "terminal" => {
            let theme_name = theme.unwrap_or_else(|| "dracula".to_string());
            let theme = fixture_theme(&theme_name)?;
            let formatter = lumis::TerminalBuilder::new()
                .language(language)
                .theme(Some(theme))
                .build()
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            lumis::write_highlight_with_options(&mut output, source, formatter, options)?;
        }
        "bbcode-scoped" => {
            let formatter = lumis::BBCodeScopedBuilder::new()
                .language(language)
                .build()
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            lumis::write_highlight_with_options(&mut output, source, formatter, options)?;
        }
        other => bail!("unsupported formatter '{other}'"),
    }

    String::from_utf8(output).map_err(Into::into)
}

fn fixture_outputs(source: &str, stored: &FixtureFile) -> Result<FixtureOutputs> {
    let language = parse_language(&stored.language)?;
    let theme = stored.theme.as_str();
    let rainbow_brackets = stored.rainbow_brackets;
    let word_diff = stored.word_diff;
    let structure = stored.structure;
    let html_multi_themes = stored.html_multi_themes.clone();
    let budget = stored.budget.map_or_else(lumis::Budget::new, Into::into);
    let annotations = stored
        .annotations
        .iter()
        .map(|annotation| {
            lumis::annotations::Annotation::new(annotation.range.clone(), annotation.data.clone())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let events = highlight_events_with_options(
        source,
        language,
        HighlightOptions::new()
            .annotations(&annotations)
            .rainbow_brackets(rainbow_brackets)
            .word_diff(word_diff)
            .budget(budget),
    )?;
    let options = HighlightOptions::new()
        .rainbow_brackets(rainbow_brackets)
        .word_diff(word_diff)
        .budget(budget);
    let (multi_themes, multi_default_theme, multi_highlight_lines) =
        html_multi_themes.as_ref().map_or_else(
            || {
                (
                    vec![format!("main:{theme}")],
                    Some("main".to_string()),
                    vec![],
                )
            },
            |config| {
                (
                    config
                        .themes
                        .iter()
                        .map(|(name, theme)| format!("{name}:{theme}"))
                        .collect(),
                    config.default_theme.clone(),
                    config.highlight_lines.clone(),
                )
            },
        );
    let metadata = FixtureMetadata {
        name: stored.name.clone(),
        language: language.id_name().to_string(),
        theme: theme.to_string(),
        rainbow_brackets,
        word_diff,
        annotations: stored.annotations.clone(),
        structure,
        html_multi_themes,
        budget: stored.budget,
        returns_within: stored.returns_within,
        skip: stored.skip.clone(),
    };

    Ok(FixtureOutputs {
        metadata,
        events: serialize_events(events),
        html_inline: render_formatter_output(
            source,
            language,
            "html-inline",
            Some(theme.to_string()),
            vec![],
            None,
            options,
            structure,
            vec![],
        )?,
        html_linked: render_formatter_output(
            source,
            language,
            "html-linked",
            None,
            vec![],
            None,
            options,
            structure,
            vec![],
        )?,
        html_multi_themes: render_formatter_output(
            source,
            language,
            "html-multi-themes",
            None,
            multi_themes,
            multi_default_theme,
            options,
            structure,
            multi_highlight_lines,
        )?,
        terminal: render_formatter_output(
            source,
            language,
            "terminal",
            Some(theme.to_string()),
            vec![],
            None,
            options,
            FixtureStructure::Block,
            vec![],
        )?,
        bbcode: render_formatter_output(
            source,
            language,
            "bbcode-scoped",
            None,
            vec![],
            None,
            options,
            FixtureStructure::Block,
            vec![],
        )?,
    })
}

fn load_fixture_file(dir: &Path) -> Result<FixtureFile> {
    let json = fs::read_to_string(dir.join("fixture.json"))?;
    Ok(serde_json::from_str(&json)?)
}

fn dump_events(source: &str, language: &str) -> Result<()> {
    let language = parse_language(language)?;
    let events = serialize_events(highlight_events_with_options(
        source,
        language,
        HighlightOptions::default(),
    )?);

    println!("{}", serde_json::to_string_pretty(&events)?);
    Ok(())
}

fn verify_conformance(name: &str) -> Result<()> {
    let mut checked = 0usize;

    for dir in selected_fixture_dirs(name)? {
        let source = fs::read_to_string(dir.join("source.txt"))?;
        let stored = load_fixture_file(&dir)?;
        let generated = fixture_outputs(&source, &stored)?;

        ensure_fixture_file_match(
            &dir.join("fixture.json"),
            &stored,
            &FixtureFile {
                name: generated.metadata.name.clone(),
                language: generated.metadata.language.clone(),
                theme: generated.metadata.theme.clone(),
                rainbow_brackets: generated.metadata.rainbow_brackets,
                word_diff: generated.metadata.word_diff,
                structure: generated.metadata.structure,
                html_multi_themes: generated.metadata.html_multi_themes.clone(),
                annotations: generated.metadata.annotations.clone(),
                budget: generated.metadata.budget,
                returns_within: generated.metadata.returns_within,
                skip: generated.metadata.skip.clone(),
                events: generated.events.clone(),
            },
        )?;
        ensure_fixture_match(
            &dir.join("html-inline.html"),
            &fs::read_to_string(dir.join("html-inline.html"))?,
            &generated.html_inline,
        )?;
        ensure_fixture_match(
            &dir.join("html-linked.html"),
            &fs::read_to_string(dir.join("html-linked.html"))?,
            &generated.html_linked,
        )?;
        ensure_fixture_match(
            &dir.join("html-multi-themes.html"),
            &fs::read_to_string(dir.join("html-multi-themes.html"))?,
            &generated.html_multi_themes,
        )?;
        ensure_fixture_match(
            &dir.join("terminal.txt"),
            &fs::read_to_string(dir.join("terminal.txt"))?,
            &generated.terminal,
        )?;
        ensure_fixture_match(
            &dir.join("bbcode.txt"),
            &fs::read_to_string(dir.join("bbcode.txt"))?,
            &generated.bbcode,
        )?;

        checked += 1;
        println!("ok {}", dir.display());
    }

    println!("verified {checked} fixture(s)");
    Ok(())
}

fn regen_conformance(name: &str) -> Result<()> {
    let mut regenerated = 0usize;

    for dir in selected_fixture_dirs(name)? {
        let source = fs::read_to_string(dir.join("source.txt"))?;
        let stored = load_fixture_file(&dir)?;
        let generated = fixture_outputs(&source, &stored)?;

        fs::write(
            dir.join("fixture.json"),
            serde_json::to_string_pretty(&FixtureFile {
                name: generated.metadata.name,
                language: generated.metadata.language,
                theme: generated.metadata.theme,
                rainbow_brackets: generated.metadata.rainbow_brackets,
                word_diff: generated.metadata.word_diff,
                structure: generated.metadata.structure,
                html_multi_themes: generated.metadata.html_multi_themes,
                annotations: generated.metadata.annotations,
                budget: generated.metadata.budget,
                returns_within: generated.metadata.returns_within,
                skip: generated.metadata.skip,
                events: generated.events,
            })? + "\n",
        )?;
        fs::write(dir.join("html-inline.html"), generated.html_inline)?;
        fs::write(dir.join("html-linked.html"), generated.html_linked)?;
        fs::write(
            dir.join("html-multi-themes.html"),
            generated.html_multi_themes,
        )?;
        fs::write(dir.join("terminal.txt"), generated.terminal)?;
        fs::write(dir.join("bbcode.txt"), generated.bbcode)?;

        regenerated += 1;
        println!("regenerated {}", dir.display());
    }

    println!("regenerated {regenerated} fixture(s)");
    Ok(())
}

fn ensure_fixture_match(path: &Path, expected: &str, actual: &str) -> Result<()> {
    if expected == actual {
        return Ok(());
    }

    bail!("fixture mismatch: {}", path.display())
}

fn ensure_fixture_file_match(
    path: &Path,
    expected: &FixtureFile,
    actual: &FixtureFile,
) -> Result<()> {
    if expected == actual {
        return Ok(());
    }

    bail!("fixture mismatch: {}", path.display())
}

fn gen_css() -> Result<()> {
    let css_dir = Path::new("css");
    fs::create_dir_all(css_dir)?;

    let mut themes: Vec<_> = lumis::themes::ALL_THEMES.iter().collect();
    themes.sort_by(|a, b| a.name.cmp(&b.name));

    for theme in themes {
        let css = lumis::themes::CssBuilder::new(theme).build();
        let css_path = css_dir.join(format!("{}.css", theme.name));
        fs::write(&css_path, css)?;
        println!("{}", css_path.display());
    }

    Ok(())
}

fn without_revision(mut theme: Value) -> Value {
    if let Value::Object(fields) = &mut theme {
        fields.remove("revision");
    }
    theme
}

fn is_revision_only_theme_update(previous: &Value, current: &Value) -> bool {
    previous != current && without_revision(previous.clone()) == without_revision(current.clone())
}

fn write_theme_license(
    detector: &lumis_build::license::LicenseDetector,
    path: &Path,
    url: &str,
) -> Result<String> {
    let license = theme_licenses::detect(detector, Path::new(theme_licenses::LICENSES_DIR), url)?;
    let extracted = fs::read_to_string(path)
        .with_context(|| format!("failed to read generated theme {}", path.display()))?;
    let annotated = lumis_build::license::set_theme_license(&extracted, &license)
        .with_context(|| format!("invalid generated theme JSON: {}", path.display()))?;
    fs::write(path, &annotated)?;
    Ok(annotated)
}

fn restore_revision_only_update(path: &Path, current_source: &str) -> Result<()> {
    let previous = Command::new("git")
        .args(["show", &format!("HEAD:{}", path.display())])
        .output()
        .with_context(|| format!("failed to read the previous version of {}", path.display()))?;

    // A new theme has no version at HEAD and should always be kept.
    if !previous.status.success() {
        return Ok(());
    }

    let previous_source = String::from_utf8(previous.stdout)
        .with_context(|| format!("previous theme is not UTF-8: {}", path.display()))?;
    let previous_theme: Value = serde_json::from_str(&previous_source)
        .with_context(|| format!("invalid previous theme JSON: {}", path.display()))?;
    let current_theme: Value = serde_json::from_str(current_source)
        .with_context(|| format!("invalid generated theme JSON: {}", path.display()))?;

    if is_revision_only_theme_update(&previous_theme, &current_theme) {
        fs::write(path, previous_source)?;
        println!(
            "Ignored revision-only theme update: {}",
            path.file_stem().unwrap_or_default().to_string_lossy()
        );
    }
    Ok(())
}

fn filter_theme_updates(name: &str) -> Result<()> {
    let mut theme_paths = if name.is_empty() {
        glob::glob("themes/*.json")?.collect::<Result<Vec<_>, _>>()?
    } else {
        vec![PathBuf::from(format!("themes/{name}.json"))]
    };
    theme_paths.sort();

    let urls: BTreeMap<String, String> = parse_themes_lua()?
        .into_iter()
        .map(|theme| (theme.name, theme.url))
        .collect();
    let detector = lumis_build::license::LicenseDetector::new()
        .context("failed to load the SPDX license list")?;

    for path in theme_paths {
        if !path.exists() {
            continue;
        }

        let theme_name = path.file_stem().unwrap_or_default().to_string_lossy();
        let url = urls
            .get(theme_name.as_ref())
            .with_context(|| format!("{} has no entry in themes/themes.lua", path.display()))?;
        let current_source = write_theme_license(&detector, &path, url)?;
        restore_revision_only_update(&path, &current_source)?;
    }

    Ok(())
}

fn sync_themes() -> Result<()> {
    let dest = Path::new("crates/lumis-core/themes");
    fs::create_dir_all(dest)?;

    for entry in fs::read_dir(dest)? {
        let entry = entry?;
        if entry.path().extension().is_some_and(|e| e == "json") {
            fs::remove_file(entry.path())?;
        }
    }

    for entry in glob::glob("themes/*.json")? {
        let src = entry?;
        let file_name = src.file_name().unwrap();
        fs::copy(&src, dest.join(file_name))?;
    }

    println!("Synced theme JSON files to crates/lumis-core/themes/");
    Ok(())
}

fn sync_css() -> Result<()> {
    let destinations = [
        "crates/lumis/css",
        "packages/elixir/lumis/priv/static/css",
        "packages/javascript/themes/dist/css",
    ];

    for dest in &destinations {
        let dest = Path::new(dest);
        fs::create_dir_all(dest)?;

        for entry in fs::read_dir(dest)? {
            let entry = entry?;
            if entry.path().extension().is_some_and(|e| e == "css") {
                fs::remove_file(entry.path())?;
            }
        }

        for entry in glob::glob("css/*.css")? {
            let src = entry?;
            let file_name = src.file_name().unwrap();
            fs::copy(&src, dest.join(file_name))?;
        }
    }

    println!(
        "Synced CSS files to crates/lumis/css/, packages/elixir/lumis/priv/static/css/, and packages/javascript/themes/dist/css/"
    );
    Ok(())
}

/// A theme definition from themes/themes.lua.
struct ThemeDefinition {
    name: String,
    url: String,
}

/// Extract theme definitions from themes/themes.lua using `full_moon` AST parsing.
fn parse_themes_lua() -> Result<Vec<ThemeDefinition>> {
    use full_moon::ast::{Expression, Field, LastStmt};

    let source = fs::read_to_string("themes/themes.lua")?;
    let ast = full_moon::parse(&source).map_err(|e| anyhow::anyhow!("Lua parse error: {e:?}"))?;

    let mut entries = Vec::new();

    // The file is `return { {name=..., url=...}, ... }`
    // Get the return statement's table constructor
    let Some(LastStmt::Return(ret)) = ast.nodes().last_stmt() else {
        bail!("themes.lua: expected a return statement");
    };
    let Some(first_return) = ret.returns().first() else {
        bail!("themes.lua: expected return to contain a value");
    };
    let Expression::TableConstructor(outer) = first_return.value() else {
        bail!("themes.lua: expected return to contain a table");
    };

    // Each field in the outer table is a theme entry (NoKey variant)
    for field in outer.fields() {
        let Field::NoKey(Expression::TableConstructor(inner)) = field else {
            continue;
        };

        let mut name = None;
        let mut url = None;

        for inner_field in inner.fields() {
            let Field::NameKey { key, value, .. } = inner_field else {
                continue;
            };

            match (key.token().to_string().as_str(), &**value) {
                ("name", value) => name = lua_string_literal(value),
                ("url", value) => url = lua_string_literal(value),
                _ => {}
            }
        }

        if let (Some(name), Some(url)) = (name, url) {
            entries.push(ThemeDefinition { name, url });
        }
    }

    Ok(entries)
}

fn lua_string_literal(expr: &full_moon::ast::Expression) -> Option<String> {
    use full_moon::tokenizer::TokenType;

    let full_moon::ast::Expression::String(token_ref) = expr else {
        return None;
    };
    match token_ref.token().token_type() {
        TokenType::StringLiteral { literal, .. } => Some(literal.to_string()),
        _ => None,
    }
}

fn list_themes() -> Result<()> {
    let mut entries = parse_themes_lua()?;
    entries.sort_by(|a, b| a.name.cmp(&b.name));

    for entry in &entries {
        println!("{}", entry.name);
    }
    Ok(())
}

fn gen_themes_md(check: bool) -> Result<()> {
    let mut entries = parse_themes_lua()?;
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    ensure!(
        entries.len() > 200,
        "themes/themes.lua lists only {} themes; parsing it likely failed",
        entries.len()
    );

    let themes = theme_licenses::resolve(
        &entries,
        Path::new("themes"),
        Path::new(theme_licenses::LICENSES_DIR),
    )?;

    let mut table_lines = vec![
        "| Theme | Repository | License |".to_string(),
        "|-------|------------|---------|".to_string(),
    ];

    for theme in &themes {
        let repo_name = theme
            .url
            .strip_prefix("https://github.com/")
            .unwrap_or(theme.url);
        table_lines.push(format!(
            "| `{}` | [{repo_name}]({}) | {} |",
            theme.name, theme.url, theme.license
        ));
    }

    let mut themes_md = vec![
        "# Supported Themes".to_string(),
        String::new(),
        "> This file is auto-generated by `mise run docs-gen-themes-md`. Do not edit.".to_string(),
        String::new(),
        "Each theme keeps the license of the plugin it was extracted from. See [`themes/NOTICE.md`](themes/NOTICE.md) for the pinned commits and license files.".to_string(),
        String::new(),
    ];
    themes_md.extend(table_lines.clone());
    themes_md.push(String::new());

    let mut docs_md = vec![
        "---".to_string(),
        "sidebar_position: 2".to_string(),
        "slug: /reference/themes".to_string(),
        "title: Themes".to_string(),
        "description: Built-in Lumis themes and their upstream repositories.".to_string(),
        "keywords:".to_string(),
        "  - lumis themes".to_string(),
        "  - supported themes".to_string(),
        "  - neovim themes".to_string(),
        "---".to_string(),
        String::new(),
        "# Themes".to_string(),
        String::new(),
        "Source: [`THEMES.md`](https://github.com/leandrocp/lumis/blob/main/THEMES.md)."
            .to_string(),
        String::new(),
        "Theme names in this list are the IDs you use across Lumis:".to_string(),
        String::new(),
        "- JavaScript modules: `@lumis-sh/themes/<theme>`".to_string(),
        "- CSS files: `@lumis-sh/themes/css/<theme>.css`".to_string(),
        "- JSON on CDN: `https://unpkg.com/@lumis-sh/themes/dist/json/<theme>.json`".to_string(),
        String::new(),
        "For usage examples, see [Themes](/themes) and [CSS Theme Files](/themes/css-files)."
            .to_string(),
        String::new(),
        "Each theme keeps the license of the plugin it was extracted from. [`themes/NOTICE.md`](https://github.com/leandrocp/lumis/blob/main/themes/NOTICE.md) lists the pinned commit and license file of every theme.".to_string(),
        String::new(),
    ];
    docs_md.extend(table_lines);
    docs_md.push(String::new());

    let notice = theme_licenses::render_notice(&themes);
    let bundle = theme_licenses::notice_bundle(&notice, Path::new(theme_licenses::LICENSES_DIR))?;

    let mut outputs: Vec<(PathBuf, Vec<u8>)> = vec![
        ("THEMES.md".into(), themes_md.join("\n").into_bytes()),
        (
            "docs/content/reference/themes.md".into(),
            docs_md.join("\n").into_bytes(),
        ),
        ("themes/NOTICE.md".into(), notice.into_bytes()),
        (
            java_catalog::THEME.into(),
            java_catalog::render_theme(themes.iter().map(|theme| theme.name))?.into_bytes(),
        ),
    ];
    for copy in theme_licenses::NOTICE_COPIES {
        for (path, content) in &bundle {
            outputs.push((Path::new(copy).join(path), content.clone()));
        }
    }

    if check {
        check_theme_outputs(&outputs, &bundle)?;
        println!(
            "Verified theme listings and notices for {} themes",
            themes.len()
        );
    } else {
        write_theme_outputs(&outputs)?;
        println!(
            "Generated THEMES.md and themes/NOTICE.md with {} themes, and copied the notice and license files to {}",
            themes.len(),
            theme_licenses::NOTICE_COPIES.join(", ")
        );
    }
    Ok(())
}

fn check_theme_outputs(
    outputs: &[(PathBuf, Vec<u8>)],
    bundle: &[(PathBuf, Vec<u8>)],
) -> Result<()> {
    let mut stale: Vec<PathBuf> = outputs
        .iter()
        .filter(|(path, content)| fs::read(path).ok().as_deref() != Some(content.as_slice()))
        .map(|(path, _)| path.clone())
        .collect();
    for copy in theme_licenses::NOTICE_COPIES {
        stale.extend(theme_licenses::extra_license_files(
            Path::new(copy),
            bundle,
        )?);
    }
    let stale: Vec<String> = stale
        .iter()
        .map(|path| path.display().to_string())
        .collect();
    ensure!(
        stale.is_empty(),
        "stale theme listings: {}; run `mise run docs-gen-themes-md`",
        stale.join(", ")
    );
    Ok(())
}

fn write_theme_outputs(outputs: &[(PathBuf, Vec<u8>)]) -> Result<()> {
    for copy in theme_licenses::NOTICE_COPIES {
        let licenses = Path::new(copy).join("licenses");
        if licenses.exists() {
            fs::remove_dir_all(&licenses)?;
        }
    }
    for (path, content) in outputs {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(path, content)?;
    }
    Ok(())
}

#[derive(Debug, serde::Deserialize)]
struct LanguagesToml {
    queries: BTreeMap<String, QueryInfo>,
    parsers: BTreeMap<String, ParserInfo>,
    #[serde(default)]
    bundles: BTreeMap<String, BundleInfo>,
}

#[derive(Debug, serde::Deserialize)]
struct BundleInfo {
    parsers: BundleParsers,
    /// Parsers to leave out of a `parsers = "all"` bundle.
    ///
    /// Every language a process loads shares one Tree-sitter Wasm store whose
    /// memory is capped at 128 MB, and nothing is ever reclaimed from it. A
    /// parser that takes a double-digit share of that cap on its own makes
    /// "all the languages" a set nobody can load, so it is named here rather
    /// than left to break the bundle.
    #[serde(default)]
    exclude: Vec<String>,
    /// The most Wasm store memory the bundle's members may reserve together,
    /// in the binary MB the docs table uses.
    max_memory_mb: Option<u64>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(untagged)]
enum BundleParsers {
    List(Vec<String>),
    All(String),
}

#[derive(Debug, serde::Deserialize)]
struct QueryInfo {
    git: String,
    rev: String,
    #[allow(dead_code)]
    path: Option<String>,
}

#[derive(Debug, Clone, Default, serde::Deserialize)]
struct ParserInfo {
    git: Option<String>,
    rev: Option<String>,
    version: Option<String>,
    #[serde(rename = "crate")]
    crate_field: Option<String>,
    location: Option<String>,
    query_name: Option<String>,
    generate: Option<bool>,
    /// Compile the generated lexer as many functions instead of one.
    #[serde(default)]
    split_lexer: bool,
    /// Store more parse states as lists of entries instead of full rows.
    #[serde(default)]
    compact_tables: bool,
    wasm_name: Option<String>,
    feature: Option<String>,
    #[serde(default)]
    globs: Vec<String>,
    #[serde(default)]
    aliases: Vec<String>,
    #[allow(dead_code)]
    variant: Option<String>,
    /// Grammars this language cannot highlight without, such as
    /// `markdown_inline` for `markdown`. Its package depends on theirs and
    /// its JavaScript entry loads them along with it.
    #[serde(default)]
    requires: Vec<String>,
}

#[derive(Debug, serde::Deserialize)]
struct HighlightsToml {
    scopes: Vec<String>,
}

fn read_languages_toml() -> Result<LanguagesToml> {
    let text = fs::read_to_string("languages.toml")?;
    Ok(toml::from_str(&text)?)
}

fn read_languages_toml_edit() -> Result<toml_edit::DocumentMut> {
    let text = fs::read_to_string("languages.toml")?;
    Ok(text.parse()?)
}

fn write_languages_toml_edit(doc: &toml_edit::DocumentMut) -> Result<()> {
    fs::write("languages.toml", doc.to_string())?;
    Ok(())
}

fn read_lumis_cargo_toml_edit() -> Result<toml_edit::DocumentMut> {
    let text = fs::read_to_string("crates/lumis/Cargo.toml")?;
    Ok(text.parse()?)
}

fn write_lumis_cargo_toml_edit(doc: &toml_edit::DocumentMut) -> Result<()> {
    fs::write("crates/lumis/Cargo.toml", doc.to_string())?;
    Ok(())
}

fn read_lumis_core_cargo_toml_edit() -> Result<toml_edit::DocumentMut> {
    let text = fs::read_to_string("crates/lumis-core/Cargo.toml")?;
    Ok(text.parse()?)
}

fn write_lumis_core_cargo_toml_edit(doc: &toml_edit::DocumentMut) -> Result<()> {
    fs::write("crates/lumis-core/Cargo.toml", doc.to_string())?;
    Ok(())
}

fn parser_feature_name(parser_name: &str, info: &ParserInfo) -> String {
    info.feature
        .clone()
        .unwrap_or_else(|| format!("lang-{}", parser_name.replace('_', "-")))
}

fn sync_bundle_features(
    toml: &LanguagesToml,
    lumis: &mut toml_edit::DocumentMut,
    lumis_core: &mut toml_edit::DocumentMut,
) -> Result<()> {
    let lumis_features = lumis["features"]
        .as_table_like_mut()
        .context("missing [features] in crates/lumis/Cargo.toml")?;
    let lumis_core_features = lumis_core["features"]
        .as_table_like_mut()
        .context("missing [features] in crates/lumis-core/Cargo.toml")?;

    for (bundle_name, bundle) in &toml.bundles {
        let bundle_feature = format!("lang-bundle-{bundle_name}");
        let parser_features = match &bundle.parsers {
            BundleParsers::List(parsers) => parsers
                .iter()
                .map(|parser_name| {
                    let info = toml.parsers.get(parser_name).with_context(|| {
                        format!("bundle '{bundle_name}' references unknown parser '{parser_name}'")
                    })?;
                    Ok(parser_feature_name(parser_name, info))
                })
                .collect::<Result<Vec<_>>>()?,
            BundleParsers::All(value) => {
                if value != "all" {
                    bail!("unsupported bundle parsers value for '{bundle_name}': {value}");
                }
                // `exclude` is deliberately not applied here. These are
                // Cargo features selecting parsers compiled *into* the Rust
                // crate, which has no Wasm store and no 128 MB budget. The
                // exclusion exists for the runtime bundle, so a Rust build of
                // `lang-bundle-full` still gets every language.
                vec!["all-languages".to_string()]
            }
        };

        let lumis_core_array = toml_edit::Array::from_iter(parser_features.iter().cloned());
        let old_core_key_decor = lumis_core_features
            .key(&bundle_feature)
            .map(|k| k.leaf_decor().clone());
        lumis_core_features.insert(&bundle_feature, toml_edit::value(lumis_core_array));
        if let Some(decor) = old_core_key_decor {
            if let Some(mut key) = lumis_core_features.key_mut(&bundle_feature) {
                *key.leaf_decor_mut() = decor;
            }
        }

        let mut lumis_feature_values = parser_features;
        lumis_feature_values.push(format!("lumis-core/{bundle_feature}"));
        let lumis_array = toml_edit::Array::from_iter(lumis_feature_values);
        let old_lumis_key_decor = lumis_features
            .key(&bundle_feature)
            .map(|k| k.leaf_decor().clone());
        lumis_features.insert(&bundle_feature, toml_edit::value(lumis_array));
        if let Some(decor) = old_lumis_key_decor {
            if let Some(mut key) = lumis_features.key_mut(&bundle_feature) {
                *key.leaf_decor_mut() = decor;
            }
        }

        println!("  synced {bundle_feature}");
    }

    Ok(())
}

fn run_cmd(cmd: &str) -> Result<String> {
    let output = Command::new("sh")
        .arg("-c")
        .arg(cmd)
        .output()
        .with_context(|| format!("failed to run: {cmd}"))?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn run_cmd_ok(cmd: &str) -> Result<()> {
    let status = Command::new("sh")
        .arg("-c")
        .arg(cmd)
        .status()
        .with_context(|| format!("failed to run: {cmd}"))?;
    if !status.success() {
        bail!("command failed: {cmd}");
    }
    Ok(())
}

fn git_ls_remote(url: &str) -> Result<String> {
    run_cmd(&format!("git ls-remote {url} HEAD | cut -f1"))
}

fn is_full_git_sha(rev: &str) -> bool {
    rev.len() == 40 && rev.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn git_resolve_rev(url: &str, rev: &str) -> Result<String> {
    if is_full_git_sha(rev) {
        return Ok(rev.to_string());
    }

    let output = Command::new("git")
        .args(["ls-remote", url, rev, &format!("{rev}^{{}}")])
        .output()
        .with_context(|| format!("failed to resolve git revision {rev} from {url}"))?;
    if !output.status.success() {
        bail!("failed to resolve git revision {rev} from {url}");
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .lines()
        .find(|line| line.ends_with("^{}"))
        .or_else(|| stdout.lines().next())
        .and_then(|line| line.split_whitespace().next())
        .map(str::to_string)
        .filter(|resolved| !resolved.is_empty())
        .with_context(|| format!("could not resolve git revision {rev} from {url}"))
}

fn release_version_from_tag(tag: &str) -> Option<semver::Version> {
    let version = lenient_semver::parse(tag.strip_prefix("release-").unwrap_or(tag)).ok()?;
    version.pre.is_empty().then_some(version)
}

fn git_release_tags(url: &str) -> Result<BTreeMap<semver::Version, String>> {
    let output = Command::new("git")
        .args(["ls-remote", "--tags", url])
        .output()
        .with_context(|| format!("failed to list git tags from {url}"))?;
    if !output.status.success() {
        bail!("failed to list git tags from {url}");
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut tags = BTreeMap::<semver::Version, String>::new();
    for line in stdout.lines() {
        let Some((_, reference)) = line.split_once('\t') else {
            continue;
        };
        let Some(tag) = reference.strip_prefix("refs/tags/") else {
            continue;
        };
        if tag.ends_with("^{}") {
            continue;
        }
        let Some(version) = release_version_from_tag(tag) else {
            continue;
        };
        tags.insert(version, tag.to_string());
    }

    Ok(tags)
}

fn git_resolve_version_tag(url: &str, version: &str) -> Option<String> {
    let version = semver::Version::parse(version).ok()?;
    let tag = git_release_tags(url).ok()?.remove(&version)?;
    git_resolve_rev(url, &tag).ok()
}

fn git_latest_release_rev(url: &str) -> Result<Option<(String, String)>> {
    let tags = git_release_tags(url)?;
    let Some((version, tag)) = tags.into_iter().next_back() else {
        return Ok(None);
    };
    let rev = git_resolve_rev(url, &tag)?;
    Ok(Some((version.to_string(), rev)))
}

/// Whether moving from `current` to `candidate` would go back: `candidate` is an
/// ancestor of `current`, or was committed earlier on another branch.
fn git_is_backward(url: &str, candidate: &str, current: &str) -> Result<bool> {
    if candidate == current {
        return Ok(true);
    }

    let repo = tmpdir()?;
    let result = (|| {
        let init = Command::new("git")
            .args(["init", "--bare", &repo])
            .output()
            .with_context(|| format!("failed to initialize temporary git repository at {repo}"))?;
        if !init.status.success() {
            bail!("failed to initialize temporary git repository at {repo}");
        }

        let candidate_ref = "refs/lumis/candidate";
        let current_ref = "refs/lumis/current";
        let fetch = Command::new("git")
            .args([
                "-C",
                &repo,
                "fetch",
                "--quiet",
                "--filter=blob:none",
                "--no-tags",
                url,
                &format!("{candidate}:{candidate_ref}"),
                &format!("{current}:{current_ref}"),
            ])
            .output()
            .with_context(|| {
                format!("failed to fetch parser revisions {candidate} and {current} from {url}")
            })?;
        if !fetch.status.success() {
            bail!(
                "failed to fetch parser revisions {candidate} and {current} from {url}: {}",
                String::from_utf8_lossy(&fetch.stderr).trim()
            );
        }

        let committed_at = |reference: &str| -> Result<i64> {
            let date = run_cmd(&format!("git -C {repo} log -1 --format=%ct {reference}"))?;
            Ok(date.trim().parse()?)
        };
        let status = Command::new("git")
            .args([
                "-C",
                &repo,
                "merge-base",
                "--is-ancestor",
                candidate_ref,
                current_ref,
            ])
            .status()
            .with_context(|| {
                format!("failed to compare parser revisions {candidate} and {current} from {url}")
            })?;

        match status.code() {
            Some(0) => Ok(true),
            Some(1) => Ok(committed_at(candidate_ref)? < committed_at(current_ref)?),
            _ => bail!(
                "git merge-base failed while comparing parser revisions {candidate} and {current} from {url}"
            ),
        }
    })();

    let _ = fs::remove_dir_all(&repo);
    result
}

fn latest_crate_version(crate_name: &str) -> Result<Option<String>> {
    let url = format!("https://crates.io/api/v1/crates/{crate_name}");
    let Ok(mut resp) = ureq::get(&url).call() else {
        return Ok(None);
    };
    let body = resp.body_mut().read_to_string()?;
    let value: Value = serde_json::from_str(&body)?;
    let Some(versions) = value
        .get("versions")
        .and_then(|versions| versions.as_array())
    else {
        return Ok(None);
    };

    let mut latest = None;
    for version in versions {
        if version
            .get("yanked")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(true)
        {
            continue;
        }
        let Some(num) = version.get("num").and_then(|num| num.as_str()) else {
            continue;
        };
        let Ok(parsed) = semver::Version::parse(num) else {
            continue;
        };
        if !parsed.pre.is_empty() {
            continue;
        }
        latest = Some(latest.map_or(parsed.clone(), |current: semver::Version| {
            current.max(parsed)
        }));
    }

    Ok(latest.map(|version| version.to_string()))
}

fn tmpdir() -> Result<String> {
    run_cmd("mktemp -d")
}

fn query_names() -> Result<Vec<String>> {
    let mut names = std::collections::BTreeSet::new();

    for dir in [
        "queries/upstream",
        "queries/brackets",
        "queries/outline",
        "queries/override",
        "queries/append",
    ] {
        let path = Path::new(dir);
        if !path.exists() {
            continue;
        }

        for entry in fs::read_dir(path)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            if name != "README.md" && name != "default" && entry.file_type()?.is_dir() {
                names.insert(name);
            }
        }
    }

    Ok(names.into_iter().collect())
}

fn resolve_query_source<'a>(
    queries: &'a BTreeMap<String, QueryInfo>,
    query_name: &str,
) -> &'a QueryInfo {
    if query_name != "default" {
        if let Some(info) = queries.get(query_name) {
            return info;
        }
    }
    &queries["default"]
}

fn has_local_override_query(lang: &str) -> bool {
    ["highlights", "injections", "locals"]
        .iter()
        .any(|query_type| {
            Path::new("queries/override")
                .join(lang)
                .join(format!("{query_type}.scm"))
                .exists()
        })
}

fn query_source_name<'a>(parser_name: &'a str, info: &'a ParserInfo) -> &'a str {
    info.query_name.as_deref().unwrap_or(parser_name)
}

fn langs_list() -> Result<()> {
    let toml = read_languages_toml()?;
    for name in toml.parsers.keys() {
        println!("{name}");
    }
    Ok(())
}

fn parser_upgrade_candidate(
    info: &ParserInfo,
    git: &str,
    current_version: &str,
) -> Result<(String, String)> {
    if let Some(crate_name) = info.crate_field.as_deref() {
        let version =
            latest_crate_version(crate_name)?.unwrap_or_else(|| current_version.to_string());
        let revision = git_resolve_version_tag(git, &version)
            .or_else(|| {
                git_latest_release_rev(git)
                    .ok()
                    .flatten()
                    .map(|(_, revision)| revision)
            })
            .unwrap_or_else(|| git_ls_remote(git).unwrap_or_default());
        return Ok((version, revision));
    }

    if let Some((version, revision)) = git_latest_release_rev(git)? {
        return Ok((version, revision));
    }
    Ok((current_version.to_string(), git_ls_remote(git)?))
}

fn upgrade_parsers(name: &str) -> Result<()> {
    let mut doc = read_languages_toml_edit()?;
    let toml = read_languages_toml()?;

    for (parser_name, info) in &toml.parsers {
        let Some(ref git) = info.git else { continue };
        if !name.is_empty() && parser_name != name {
            continue;
        }

        let current_ver = info.version.as_deref().unwrap_or("");
        let current_rev = info.rev.as_deref().unwrap_or("");
        let (ver, new_rev) = parser_upgrade_candidate(info, git, current_ver)?;

        if new_rev.is_empty() {
            println!("Warning: could not resolve revision for {parser_name}, skipping");
            continue;
        }

        // Forks inherit upstream tags, and some repositories tag releases on a
        // branch of their own. Never replace the recorded revision with an
        // older tagged commit.
        if !current_rev.is_empty()
            && current_rev != new_rev
            && git_is_backward(git, &new_rev, current_rev)?
        {
            println!("  {parser_name}: keeping {current_rev}; candidate {new_rev} is older");
            continue;
        }

        if current_rev == new_rev && ver == current_ver {
            println!("  {parser_name}: already up to date ({current_rev}, {current_ver})");
        } else {
            if current_rev != new_rev {
                println!("  {parser_name}: {current_rev} -> {new_rev}");
                doc["parsers"][parser_name.as_str()]["rev"] = toml_edit::value(&new_rev);
            }
            if ver != current_ver {
                println!("    version: {current_ver} -> {ver}");
                doc["parsers"][parser_name.as_str()]["version"] = toml_edit::value(&ver);
            }
        }
    }

    write_languages_toml_edit(&doc)?;
    Ok(())
}

fn fetch_parser(tmp: &str, parser_name: &str, info: &ParserInfo, git: &str) -> Result<()> {
    let rev = info.rev.as_deref().unwrap_or("HEAD");
    let parser_dir = vendored_parser_dir_name(parser_name, info);
    let clone_dir = format!("{tmp}/{parser_dir}");

    println!("Fetching {parser_name} from {git} at {rev}");
    run_cmd_ok(&format!("git clone {git} {clone_dir} 2>/dev/null"))?;
    run_cmd_ok(&format!("cd {clone_dir} && git checkout {rev} 2>/dev/null"))?;

    let dest = format!("crates/lumis/vendored_parsers/{parser_dir}");
    if info.generate.unwrap_or(false) {
        let grammar_dir = info.location.as_ref().map_or_else(
            || clone_dir.clone(),
            |location| format!("{clone_dir}/{location}"),
        );
        run_cmd_ok(&format!("cd {grammar_dir} && tree-sitter generate"))?;
        let src = format!("{grammar_dir}/src");
        if !Path::new(&src).is_dir() {
            bail!("no generated src directory found for {parser_name} at {src}");
        }

        fs::create_dir_all(&dest)?;
        let _ = run_cmd_ok(&format!("rm -rf {dest}/src"));
        run_cmd_ok(&format!("cp -r {src} {dest}/"))?;
        println!("  Updated {parser_name} (generated)");
    } else if let Some(ref location) = info.location {
        let src = format!("{clone_dir}/{location}/src");
        if !Path::new(&src).is_dir() {
            bail!("no src directory found for {parser_name} in location {location}");
        }

        let _ = run_cmd_ok(&format!("rm -rf {dest}"));
        let location_dest = format!("{dest}/{location}");
        fs::create_dir_all(&location_dest)?;
        run_cmd_ok(&format!("cp -r {src} {location_dest}/"))?;

        // Multi-grammar repositories can share support files from a root-level
        // common directory (for example XML). Preserve the complete directory:
        // scanners may include or otherwise depend on non-header files too.
        let common = format!("{clone_dir}/common");
        if Path::new(&common).is_dir() {
            run_cmd_ok(&format!("cp -r {common} {dest}/"))?;
        }
        println!("  Updated {parser_name} (location: {location})");
    } else {
        let src = format!("{clone_dir}/src");
        if !Path::new(&src).is_dir() {
            bail!("no src directory found for {parser_name} at {src}");
        }

        fs::create_dir_all(&dest)?;
        let _ = run_cmd_ok(&format!("rm -rf {dest}/src"));
        run_cmd_ok(&format!("cp -r {src} {dest}/"))?;
        println!("  Updated {parser_name}");
    }

    let _ = run_cmd_ok(&format!("rm -rf {clone_dir}"));
    Ok(())
}

fn fetch_parsers(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let tmp = tmpdir()?;

    for (parser_name, info) in &toml.parsers {
        if let Some(crate_name) = &info.crate_field {
            if name.is_empty() || parser_name == name {
                println!("Skipping {parser_name}: parser is provided by crate {crate_name}");
            }
            continue;
        }

        let Some(ref git) = info.git else { continue };
        if !name.is_empty() && parser_name != name {
            continue;
        }
        fetch_parser(&tmp, parser_name, info, git)?;
    }

    let _ = run_cmd_ok(&format!("rm -rf {tmp}"));
    Ok(())
}

fn vendored_parser_dir_name(parser_name: &str, info: &ParserInfo) -> String {
    if let Some(query_name) = &info.query_name {
        return format!("tree-sitter-{query_name}");
    }

    format!("tree-sitter-{parser_name}")
}

fn compress_source_file(parser_name: &str, src_dir: &Path, file_name: &str) -> Result<()> {
    let source = src_dir.join(file_name);
    let compressed = src_dir.join(format!("{file_name}.xz"));
    let bytes = fs::read(&source)
        .with_context(|| format!("failed to read parser source at {}", source.display()))?;
    let output = fs::File::create(&compressed).with_context(|| {
        format!(
            "failed to create compressed parser source at {}",
            compressed.display()
        )
    })?;
    let mut encoder = XzEncoder::new(output, 9);
    encoder.write_all(&bytes).with_context(|| {
        format!(
            "failed to write compressed parser source at {}",
            compressed.display()
        )
    })?;
    encoder.finish().with_context(|| {
        format!(
            "failed to finalize compressed parser source at {}",
            compressed.display()
        )
    })?;
    fs::remove_file(&source).with_context(|| {
        format!(
            "failed to remove uncompressed parser source at {}",
            source.display()
        )
    })?;
    println!("  Compressed {parser_name} {file_name} -> {file_name}.xz");

    Ok(())
}

fn compress_parsers(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;

    for (parser_name, info) in &toml.parsers {
        if info.git.is_none() || info.crate_field.is_some() {
            continue;
        }
        if !name.is_empty() && parser_name != name {
            continue;
        }

        let parser_dir = format!(
            "crates/lumis/vendored_parsers/{}",
            vendored_parser_dir_name(parser_name, info)
        );
        if !Path::new(&parser_dir).exists() {
            continue;
        }

        let src_dir = if let Some(location) = &info.location {
            let nested = Path::new(&parser_dir).join(location).join("src");
            if nested.join("parser.c").exists() || nested.join("parser.c.xz").exists() {
                nested
            } else {
                Path::new(&parser_dir).join("src")
            }
        } else {
            Path::new(&parser_dir).join("src")
        };

        if !src_dir.exists() {
            println!(
                "  Warning: no src directory found for {parser_name} at {}",
                src_dir.display()
            );
            continue;
        }

        if !src_dir.join("parser.c").exists() && !src_dir.join("parser.c.xz").exists() {
            println!(
                "  Warning: no parser source found for {parser_name} at {}",
                src_dir.display()
            );
            continue;
        }

        for file_name in ["parser.c", "scanner.c", "scanner.cc"] {
            if src_dir.join(file_name).exists() {
                compress_source_file(parser_name, &src_dir, file_name)?;
            }
        }
    }

    Ok(())
}

/// Query sources a run named `name` may rewrite.
///
/// An empty name upgrades every source. A named one upgrades only its own
/// entry: `queries.default` backs most of the corpus, so including it here
/// would make a per-language run rewrite a revision every other language
/// shares.
fn queries_to_upgrade<'a>(
    queries: &'a BTreeMap<String, QueryInfo>,
    name: &str,
) -> Vec<(&'a String, &'a QueryInfo)> {
    queries
        .iter()
        .filter(|(query_name, _)| name.is_empty() || query_name.as_str() == name)
        .collect()
}

fn upgrade_queries(name: &str) -> Result<()> {
    let mut doc = read_languages_toml_edit()?;
    let toml = read_languages_toml()?;

    let mut url_revs: BTreeMap<String, String> = BTreeMap::new();
    for (query_name, info) in queries_to_upgrade(&toml.queries, name) {
        let new_rev = if let Some(rev) = url_revs.get(&info.git) {
            rev.clone()
        } else {
            let rev = git_ls_remote(&info.git)?;
            println!("  {} -> {}", info.git, &rev[..12.min(rev.len())]);
            url_revs.insert(info.git.clone(), rev.clone());
            rev
        };

        if info.rev != new_rev {
            println!(
                "  {query_name}: {} -> {}",
                &info.rev[..12.min(info.rev.len())],
                &new_rev[..12.min(new_rev.len())]
            );
            doc["queries"][query_name.as_str()]["rev"] = toml_edit::value(new_rev.as_str());
        }
    }

    write_languages_toml_edit(&doc)?;
    println!("Done. Review changes with: git diff languages.toml");
    Ok(())
}

fn cargo_update_dep(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let mut cargo = read_lumis_cargo_toml_edit()?;
    let deps = cargo["dependencies"]
        .as_table_like_mut()
        .context("missing [dependencies] in crates/lumis/Cargo.toml")?;

    let mut crate_versions = BTreeMap::<String, String>::new();

    for (parser_name, info) in &toml.parsers {
        let Some(crate_name) = info.crate_field.as_ref() else {
            continue;
        };
        let Some(version) = info.version.as_ref() else {
            continue;
        };
        if !name.is_empty() && parser_name != name {
            continue;
        }

        if let Some(existing) = crate_versions.get(crate_name) {
            if existing != version {
                bail!("conflicting versions for crate {crate_name}: {existing} vs {version}");
            }
        } else {
            crate_versions.insert(crate_name.clone(), version.clone());
        }
    }

    for (crate_name, version) in crate_versions {
        let Some(dep_item) = deps.get_mut(&crate_name) else {
            bail!("missing dependency {crate_name} in crates/lumis/Cargo.toml");
        };

        match dep_item {
            toml_edit::Item::Value(toml_edit::Value::String(_)) => {
                *dep_item = toml_edit::value(version.clone());
            }
            toml_edit::Item::Value(toml_edit::Value::InlineTable(table)) => {
                table.insert("version", toml_edit::Value::from(version.clone()));
            }
            toml_edit::Item::Table(table) => {
                table["version"] = toml_edit::value(version.clone());
            }
            _ => bail!("unsupported dependency format for {crate_name}"),
        }

        println!("  synced {crate_name} -> {version}");
    }

    write_lumis_cargo_toml_edit(&cargo)
}

fn cargo_update_features() -> Result<()> {
    let toml = read_languages_toml()?;
    let mut cargo = read_lumis_cargo_toml_edit()?;
    let mut cargo_core = read_lumis_core_cargo_toml_edit()?;

    sync_bundle_features(&toml, &mut cargo, &mut cargo_core)?;

    write_lumis_cargo_toml_edit(&cargo)?;
    write_lumis_core_cargo_toml_edit(&cargo_core)
}

/// Crates published from this repository that something else here depends on.
/// Named rather than counted, so a crate that disappears from the workspace
/// fails here instead of silently shrinking what gets checked.
const RELEASED_CRATES: &[&str] = &[
    "lumis",
    "lumis-build",
    "lumis-cli",
    "lumis-core",
    "lumis-wasm-runtime",
];

/// Requirements deliberately left behind the workspace, and why. A waiver that
/// stops being needed has to fail too, so this list can only shrink.
const CRATE_DEP_WAIVERS: &[(&str, &str, &str)] = &[(
    "crates/autumnus/Cargo.toml",
    "lumis",
    "deprecated rename shim, frozen at the lumis it was published against",
)];

const DEPENDENCY_TABLES: &[&str] = &["dependencies", "dev-dependencies", "build-dependencies"];

const MIN_CHECKED_CRATE_DEPS: usize = 10;

struct CrateDependency {
    manifest: String,
    name: String,
    requirement: Option<String>,
    publishable: bool,
}

fn repository_root() -> Result<PathBuf> {
    let output = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .context("failed to locate the repository root")?;
    if !output.status.success() {
        bail!("git rev-parse --show-toplevel failed; not inside a git repository");
    }

    Ok(PathBuf::from(
        String::from_utf8_lossy(&output.stdout).trim(),
    ))
}

/// Paths come back relative to the repository root rather than the working
/// directory, so `CRATE_DEP_WAIVERS` matches wherever this is run from.
fn tracked_cargo_manifests(root: &Path) -> Result<Vec<String>> {
    let output = Command::new("git")
        .current_dir(root)
        .args(["ls-files", "--full-name", "-z", "*Cargo.toml"])
        .output()
        .context("failed to list tracked Cargo manifests")?;
    if !output.status.success() {
        bail!("git ls-files failed while listing Cargo manifests");
    }

    Ok(String::from_utf8_lossy(&output.stdout)
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_string)
        .collect())
}

/// Visits every dependency entry in a manifest, including the ones nested under
/// `[target.'cfg(...)'.dependencies]`, with the name of the crate it resolves to.
fn for_each_dependency(
    table: &mut toml_edit::Table,
    visit: &mut impl FnMut(&str, &mut toml_edit::Item),
) {
    for (key, item) in table.iter_mut() {
        if DEPENDENCY_TABLES.contains(&key.get()) {
            let Some(dependencies) = item.as_table_like_mut() else {
                continue;
            };
            for (dep_key, spec) in dependencies.iter_mut() {
                // `package = "..."` renames the dependency, so the key is not
                // necessarily the crate being depended on.
                let name = spec
                    .get("package")
                    .and_then(|package| package.as_str())
                    .unwrap_or(dep_key.get())
                    .to_string();
                visit(&name, spec);
            }
        } else if let Some(nested) = item.as_table_mut() {
            for_each_dependency(nested, visit);
        }
    }
}

fn requirement_of(spec: &toml_edit::Item) -> Option<String> {
    match spec {
        toml_edit::Item::Value(toml_edit::Value::String(requirement)) => {
            Some(requirement.value().clone())
        }
        _ => spec
            .get("version")
            .and_then(|version| version.as_str())
            .map(str::to_string),
    }
}

/// `{ workspace = true }` carries no requirement of its own, and cargo rejects a
/// `version` beside it. The `[workspace.dependencies]` entry it inherits from is
/// itself visited, so the requirement is still checked once.
fn inherits_from_workspace(spec: &toml_edit::Item) -> bool {
    spec.get("workspace")
        .and_then(toml_edit::Item::as_bool)
        .unwrap_or(false)
}

struct Manifest {
    path: String,
    file: PathBuf,
    document: toml_edit::DocumentMut,
    publishable: bool,
}

fn is_publishable(document: &toml_edit::DocumentMut) -> bool {
    // A virtual manifest has no package to publish, so a requirement in one can
    // never reach a registry.
    let Some(package) = document.get("package") else {
        return false;
    };
    let Some(publish) = package.get("publish") else {
        return true;
    };
    if let Some(allowed) = publish.as_bool() {
        return allowed;
    }
    // cargo: "`package.publish` must be set to `true` or a non-empty list in
    // Cargo.toml to publish", so `publish = []` is another spelling of `false`.
    publish
        .as_array()
        .is_none_or(|registries| !registries.is_empty())
}

fn read_manifests() -> Result<Vec<Manifest>> {
    let root = repository_root()?;
    tracked_cargo_manifests(&root)?
        .into_iter()
        .map(|path| {
            let file = root.join(&path);
            let text =
                fs::read_to_string(&file).with_context(|| format!("failed to read {path}"))?;
            let document: toml_edit::DocumentMut = text
                .parse()
                .with_context(|| format!("failed to parse {path}"))?;
            let publishable = is_publishable(&document);
            Ok(Manifest {
                path,
                file,
                document,
                publishable,
            })
        })
        .collect()
}

fn set_crate_version(name: &str, version: &semver::Version) -> Result<()> {
    let mut manifests = read_manifests()?;
    let manifest = manifests
        .iter_mut()
        .find(|manifest| {
            manifest
                .document
                .get("package")
                .and_then(|package| package.get("name"))
                .and_then(toml_edit::Item::as_str)
                == Some(name)
        })
        .with_context(|| format!("unknown crate: {name}"))?;
    ensure!(
        manifest.document["package"]["version"].as_str().is_some(),
        "{name} must declare its own version"
    );
    manifest.document["package"]["version"] = toml_edit::value(version.to_string());
    fs::write(&manifest.file, manifest.document.to_string())
        .with_context(|| format!("failed to write {}", manifest.path))?;

    // Resolve only after registry requirements also match the new version:
    // cargo set-version updates path dependents but leaves the NIF behind.
    check_crate_deps(true)
}

/// Every build in this repository resolves the lumis crates through `path`
/// entries and the root `[patch.crates-io]`, so the `version` requirement
/// beside them is dead weight locally and only takes effect once the crate is
/// published. Nothing here can notice it going stale, which is how lumis 0.12.1
/// shipped requiring `lumis-core = "2"` while calling an API added in 2.2.0
/// (#1118): consumers resolving from an existing Cargo.lock got 2.0.0 and
/// failed to compile.
fn check_crate_deps(fix: bool) -> Result<()> {
    let mut manifests = read_manifests()?;

    let versions: BTreeMap<String, String> = manifests
        .iter()
        .filter_map(|manifest| {
            let package = manifest.document.get("package")?;
            Some((
                package.get("name")?.as_str()?.to_string(),
                package.get("version")?.as_str()?.to_string(),
            ))
        })
        .collect();

    if fix {
        return fix_crate_deps(&mut manifests, &versions);
    }

    let mut dependencies = Vec::new();
    for manifest in &mut manifests {
        let path = manifest.path.clone();
        let publishable = manifest.publishable;
        for_each_dependency(manifest.document.as_table_mut(), &mut |name, spec| {
            if inherits_from_workspace(spec) {
                return;
            }
            dependencies.push(CrateDependency {
                manifest: path.clone(),
                name: name.to_string(),
                requirement: requirement_of(spec),
                publishable,
            });
        });
    }

    let (problems, checked) = crate_dep_problems(&versions, &dependencies, manifests.len());

    if !problems.is_empty() {
        for problem in &problems {
            eprintln!("  {problem}");
        }
        bail!(
            "version requirements on lumis crates must equal the version in this repository.\n\
             Run `mise run check-crate-deps --fix` to update them."
        );
    }

    println!("{checked} lumis dependencies match the workspace versions");
    Ok(())
}

fn is_waived(manifest: &str, name: &str) -> bool {
    CRATE_DEP_WAIVERS
        .iter()
        .any(|(waived_manifest, waived_name, _)| {
            *waived_manifest == manifest && *waived_name == name
        })
}

/// `cargo set-version` rewrites dependents it can reach through `path`. The
/// Elixir NIF depends on `lumis-core` through the registry, so it is invisible
/// to that pass and drifts on every release unless something else moves it.
fn fix_manifest(
    path: &str,
    publishable: bool,
    document: &mut toml_edit::DocumentMut,
    versions: &BTreeMap<String, String>,
) -> Vec<String> {
    let mut changes = Vec::new();

    for_each_dependency(document.as_table_mut(), &mut |name, spec| {
        let Some(version) = versions.get(name) else {
            return;
        };
        if is_waived(path, name) || inherits_from_workspace(spec) {
            return;
        }
        let previous = requirement_of(spec);
        // A path dependency in a crate that is never published has nothing to
        // resolve a requirement against, so do not invent one.
        if previous.is_none() && !publishable {
            return;
        }
        if previous.as_deref() == Some(version.as_str()) {
            return;
        }

        changes.push(format!(
            "{path}: {name} {} -> {version}",
            previous.as_deref().unwrap_or("no version")
        ));

        // Only the requirement moves. Replacing the whole entry would drop the
        // `path`, `features` and `default-features` beside it.
        match spec {
            toml_edit::Item::Value(toml_edit::Value::InlineTable(entry)) => {
                entry.insert("version", toml_edit::Value::from(version.clone()));
                entry.fmt();
            }
            toml_edit::Item::Table(entry) => {
                entry["version"] = toml_edit::value(version.clone());
            }
            _ => *spec = toml_edit::value(version.clone()),
        }
    });

    changes
}

fn fix_crate_deps(manifests: &mut [Manifest], versions: &BTreeMap<String, String>) -> Result<()> {
    let mut changes = Vec::new();

    for manifest in manifests {
        let manifest_changes = fix_manifest(
            &manifest.path,
            manifest.publishable,
            &mut manifest.document,
            versions,
        );
        if !manifest_changes.is_empty() {
            fs::write(&manifest.file, manifest.document.to_string())
                .with_context(|| format!("failed to write {}", manifest.path))?;
            changes.extend(manifest_changes);
        }
    }

    if changes.is_empty() {
        println!("no crate dependency requirements needed updating");
    }
    for change in &changes {
        println!("  {change}");
    }

    check_crate_deps(false)
}

fn crate_dep_problems(
    versions: &BTreeMap<String, String>,
    dependencies: &[CrateDependency],
    manifest_count: usize,
) -> (Vec<String>, usize) {
    let mut problems = Vec::new();

    for name in RELEASED_CRATES {
        if !versions.contains_key(*name) {
            problems.push(format!("{name}: no manifest in this repository defines it"));
        }
    }

    let mut waivers_used = HashSet::new();
    let mut checked = 0;

    for dependency in dependencies {
        let Some(version) = versions.get(&dependency.name) else {
            continue;
        };
        checked += 1;

        let waiver = CRATE_DEP_WAIVERS.iter().find(|(manifest, name, _)| {
            *manifest == dependency.manifest && *name == dependency.name
        });

        if let Some((manifest, name, reason)) = waiver {
            waivers_used.insert((*manifest, *name));
            if dependency.requirement.as_deref() == Some(version.as_str()) {
                problems.push(format!(
                    "{manifest}: {name} = \"{version}\" now matches the workspace, \
                     so the waiver ({reason}) is obsolete and must be removed"
                ));
            }
            continue;
        }

        match &dependency.requirement {
            Some(requirement) if requirement == version => {}
            Some(requirement) => problems.push(format!(
                "{}: {} = \"{requirement}\", expected \"{version}\"",
                dependency.manifest, dependency.name
            )),
            // A path dependency with no version is fine until the crate holding
            // it is published, at which point cargo strips the path and has
            // nothing left to resolve.
            None if dependency.publishable => problems.push(format!(
                "{}: {} declares no version, so publishing it would drop the dependency",
                dependency.manifest, dependency.name
            )),
            None => {}
        }
    }

    for (manifest, name, _) in CRATE_DEP_WAIVERS {
        if !waivers_used.contains(&(*manifest, *name)) {
            problems.push(format!(
                "{manifest}: waived dependency {name} is gone, remove its waiver"
            ));
        }
    }

    // A glob or a `git ls-files` that stops matching would otherwise report the
    // same success as a repository with no drift.
    if checked < MIN_CHECKED_CRATE_DEPS {
        problems.push(format!(
            "only {checked} lumis dependencies found across {manifest_count} manifests, \
             expected at least {MIN_CHECKED_CRATE_DEPS}"
        ));
    }

    (problems, checked)
}

fn fetch_queries(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let tmp = tmpdir()?;
    let mut repo_clones: BTreeMap<String, String> = BTreeMap::new();

    // Every parser, not only the directories already here, or a language whose
    // directory is deleted is never fetched again. llvm was, by #508.
    let mut fetch: BTreeSet<String> = query_names()?.into_iter().collect();
    fetch.extend(
        toml.parsers
            .iter()
            .map(|(lang, info)| query_source_name(lang, info).to_string()),
    );

    for query_name in fetch {
        if !name.is_empty() && query_name != name {
            continue;
        }

        let info = resolve_query_source(&toml.queries, &query_name);
        let clone_key = format!("{}@{}", info.git, info.rev);

        if !repo_clones.contains_key(&clone_key) {
            use md5::{Digest, Md5};
            let hash =
                Md5::digest(clone_key.as_bytes())
                    .iter()
                    .fold(String::new(), |mut hash, byte| {
                        let _ = write!(hash, "{byte:02x}");
                        hash
                    });
            let clone_dir = format!("{tmp}/repo-{hash}");
            println!(
                "Cloning {} at {}",
                info.git,
                &info.rev[..12.min(info.rev.len())]
            );
            let _ = run_cmd_ok(&format!("git clone {} {clone_dir} 2>/dev/null", info.git));
            let _ = run_cmd_ok(&format!(
                "cd {clone_dir} && git checkout {} 2>/dev/null",
                info.rev
            ));
            repo_clones.insert(clone_key.clone(), clone_dir);
        }

        let clone_dir = &repo_clones[&clone_key];
        let dest = format!("queries/upstream/{query_name}");

        let src_dir = if let Some(ref path) = info.path {
            if toml.queries.contains_key(&query_name) && query_name != "default" {
                format!("{clone_dir}/{path}")
            } else {
                format!("{clone_dir}/{path}/{query_name}")
            }
        } else {
            let base = format!("{clone_dir}/queries");
            let sub = format!("{base}/{query_name}");
            if Path::new(&sub).is_dir() {
                sub
            } else {
                base
            }
        };

        if Path::new(&src_dir).is_dir() {
            fs::create_dir_all(&dest)?;
            let _ = run_cmd_ok(&format!("cp -r {src_dir}/* {dest}/ 2>/dev/null"));
            println!("  Updated {query_name} queries");
        } else {
            println!("  Warning: no queries found for {query_name}");
        }
    }

    let _ = run_cmd_ok(&format!("rm -rf {tmp}"));
    Ok(())
}

fn apply_text_replacements(content: &str) -> String {
    let replacements = [
        ("@nospell", ""),
        ("@spell", ""),
        ("; inherits html_tags", "; inherits: html_tags"),
        (
            "#set! @string.special.url url @string.special.url",
            "#set! @string.special.url url \"string.special.url\"",
        ),
        (
            "#set! @_label url @_url",
            "#set! @_label url \"markup.link.url\"",
        ),
        (
            "#set! @_url url @_url",
            "#set! @_url highlight \"markup.link.url\"",
        ),
        (
            "#set! @_hyperlink url @markup.link.url",
            "#set! @_hyperlink highlight \"markup.link.url\"",
        ),
        (r"\c", "(?i)"),
        (r"\(?i)", "(?i)"),
        ("^{[-]|[^|]", r"^\{[-]|^\{[^|]"),
        (r"^\\if", r"^if"),
        (
            "[
  \"\\\\.and\\\\.\"
  \"\\\\.or\\\\.\"
  \"\\\\.eqv\\\\.\"
  \"\\\\.neqv\\\\.\"
  \"\\\\.lt\\\\.\"
  \"\\\\.gt\\\\.\"
  \"\\\\.le\\\\.\"
  \"\\\\.ge\\\\.\"
  \"\\\\.eq\\\\.\"
  \"\\\\.ne\\\\.\"
  \"\\\\.not\\\\.\"
] @keyword.operator",
            "",
        ),
    ];

    let mut s = content.to_string();
    for (old, new) in &replacements {
        s = s.replace(old, new);
    }
    s
}

fn strip_set_capture_patterns(content: &str) -> String {
    let bytes = content.as_bytes();
    let len = bytes.len();
    let mut result = Vec::new();
    let mut i = 0;
    let mut last_end = 0;

    while i < len {
        if bytes[i] == b'(' {
            let start = i;
            let mut depth = 1;
            let mut j = i + 1;
            let mut in_string = false;

            while j < len && depth > 0 {
                let ch = bytes[j];
                if ch == b'"' {
                    let preceding_backslashes = bytes[..j]
                        .iter()
                        .rev()
                        .take_while(|&&byte| byte == b'\\')
                        .count();
                    if preceding_backslashes % 2 == 0 {
                        in_string = !in_string;
                    }
                } else if !in_string {
                    if ch == b'(' {
                        depth += 1;
                    } else if ch == b')' {
                        depth -= 1;
                    }
                }
                j += 1;
            }

            let pattern = &content[start..j];
            if pattern.contains("(#set! @") {
                result.push(&content[last_end..start]);
                last_end = j;
            }
            i = j;
        } else {
            i += 1;
        }
    }

    result.push(&content[last_end..]);
    result.join("")
}

fn read_query_raw(src_dir: &str, lang: &str, query_type: &str) -> String {
    let path = format!("{src_dir}/{lang}/{query_type}.scm");
    fs::read_to_string(path).unwrap_or_default()
}

fn resolve_and_preprocess(
    src_dir: &str,
    override_dir: &str,
    append_dir: &str,
    lang: &str,
    query_type: &str,
    seen: &mut HashSet<String>,
) -> String {
    let key = format!("{lang}/{query_type}");
    if seen.contains(&key) {
        return String::new();
    }
    seen.insert(key);

    let override_path = format!("{override_dir}/{lang}/{query_type}.scm");
    if let Ok(override_content) = fs::read_to_string(&override_path) {
        let mut parts = vec![override_content];

        let append_path = format!("{append_dir}/{lang}/{query_type}.scm");
        if let Ok(append_content) = fs::read_to_string(&append_path) {
            parts.push(append_content);
        }

        return parts.join("\n");
    }

    let raw = if matches!(query_type, "brackets" | "outline") {
        read_query_raw(&format!("queries/{query_type}"), lang, query_type)
    } else {
        read_query_raw(src_dir, lang, query_type)
    };
    let append_path = format!("{append_dir}/{lang}/{query_type}.scm");
    let append_content = fs::read_to_string(&append_path).ok();

    if raw.is_empty() && append_content.is_none() {
        return String::new();
    }

    let mut parts = Vec::new();
    if !raw.is_empty() {
        let content = apply_text_replacements(&raw);
        let content = strip_set_capture_patterns(&content);

        let mut stripped_lines = Vec::new();

        for line in content.lines() {
            if line.starts_with("; inherits: ") {
                let inherits_str = line.trim_start_matches("; inherits: ").trim();
                for parent in inherits_str.split([',', ' ']).filter(|s| !s.is_empty()) {
                    let parent_content = resolve_and_preprocess(
                        src_dir,
                        override_dir,
                        append_dir,
                        parent,
                        query_type,
                        seen,
                    );
                    if !parent_content.is_empty() {
                        parts.push(format!("; inherits: {parent}"));
                        parts.push(parent_content);
                    }
                }
            } else {
                stripped_lines.push(line);
            }
        }

        parts.push(stripped_lines.join("\n"));
    }

    if let Some(append_content) = append_content {
        parts.push(append_content);
    }

    parts.join("\n")
}

fn preprocess_queries(name: &str) -> Result<()> {
    let src = "queries/upstream";
    let override_dir = "queries/override";
    let append_dir = "queries/append";
    let dest = "queries/processed";

    if name.is_empty() {
        let _ = fs::remove_dir_all(dest);
        if let Ok(default_brackets) = fs::read_to_string("queries/brackets/default/brackets.scm") {
            fs::create_dir_all(format!("{dest}/default"))?;
            fs::write(
                format!("{dest}/default/brackets.scm"),
                format!("; This file is auto-generated. Do not edit.\n{default_brackets}"),
            )?;
        }
    }

    let comment_filter = derive_comment_filter(src, override_dir, append_dir)?;

    for lang in query_names()? {
        if !name.is_empty() && lang != name {
            continue;
        }
        let _ = fs::remove_dir_all(format!("{dest}/{lang}"));

        fs::create_dir_all(format!("{dest}/{lang}"))?;
        let mut wrote = false;
        for query_type in &["highlights", "injections", "locals", "brackets", "outline"] {
            let mut seen = HashSet::new();
            let content =
                resolve_and_preprocess(src, override_dir, append_dir, &lang, query_type, &mut seen);
            if !content.is_empty() {
                let content = finish_query(&lang, query_type, &content, &comment_filter)?;
                let full = format!("; This file is auto-generated. Do not edit.\n{content}");
                fs::write(format!("{dest}/{lang}/{query_type}.scm"), &full)?;
                wrote = true;
            }
        }
        if wrote {
            println!("  {lang}");
        }
    }

    Ok(())
}

/// The `#match?` every `comment` injection carries, from the comment
/// language's own highlights query after overrides and appends.
fn derive_comment_filter(src: &str, override_dir: &str, append_dir: &str) -> Result<String> {
    let highlights = resolve_and_preprocess(
        src,
        override_dir,
        append_dir,
        "comment",
        "highlights",
        &mut HashSet::new(),
    );
    let highlights = lumis_build::try_convert_lua_matches(&highlights)
        .context("failed to convert Lua patterns in comment/highlights.scm")?;
    lumis_build::comment_injection_filter(&highlights)
        .context("failed to derive the comment injection filter")
}

fn finish_query(
    lang: &str,
    query_type: &str,
    content: &str,
    comment_filter: &str,
) -> Result<String> {
    // Reject rather than approximate: a Lua pattern that cannot be
    // translated faithfully would ship a regex that means something
    // else in every runtime.
    let content = lumis_build::try_convert_lua_matches(content)
        .with_context(|| format!("failed to convert Lua patterns in {lang}/{query_type}.scm"))?;
    if query_type != "injections" {
        return Ok(content);
    }
    lumis_build::filter_comment_injections(&content, comment_filter)
        .with_context(|| format!("failed to filter comment injections in {lang}/injections.scm"))
}

fn gen_highlights() -> Result<()> {
    let text = fs::read_to_string("highlights.toml")?;
    let hl: HighlightsToml = toml::from_str(&text)?;
    let mut scopes = hl.scopes;
    scopes.sort();
    let n = scopes.len();

    // Generate highlights.rs
    let mut rs = Vec::new();
    rs.push("// This file is auto-generated from highlights.toml".to_string());
    rs.push("// Run: mise run langs-gen-highlights".to_string());
    rs.push("// Do not edit.".to_string());
    rs.push(String::new());
    rs.push("/// Tree-sitter highlight scope names.".to_string());
    rs.push(format!("pub const HIGHLIGHT_NAMES: [&str; {n}] = ["));
    for scope in &scopes {
        rs.push(format!("    \"{scope}\","));
    }
    rs.push("];".to_string());
    rs.push(String::new());
    rs.push("/// CSS class names for syntax highlighting.".to_string());
    rs.push("///".to_string());
    rs.push(
        "/// Each class name corresponds to a scope name in [`HIGHLIGHT_NAMES`] at the same index."
            .to_string(),
    );
    rs.push(format!("pub const CLASSES: [&str; {n}] = ["));
    for scope in &scopes {
        rs.push(format!("    \"{}\",", scope.replace('.', "-")));
    }
    rs.push("];".to_string());
    rs.push(String::new());

    let rs_path = "crates/lumis-core/src/highlights.rs";
    fs::write(rs_path, rs.join("\n"))?;
    println!("Generated {rs_path} ({n} scopes)");

    // Generate highlights.ts
    let mut ts = vec![
        "// This file is auto-generated from highlights.toml".to_string(),
        "// Run: mise run langs-gen-highlights".to_string(),
        "// Do not edit.".to_string(),
        String::new(),
        "export const HIGHLIGHT_NAMES: string[] = [".to_string(),
    ];
    for scope in &scopes {
        ts.push(format!("  \"{scope}\","));
    }
    ts.push("]".to_string());
    ts.push(String::new());

    let ts_path = "packages/javascript/lumis/src/highlights.ts";
    fs::write(ts_path, ts.join("\n"))?;
    println!("Generated {ts_path} ({n} scopes)");

    Ok(())
}

/// A byte count at the precision a reader can act on.
///
/// Binary units, spelled the way the rest of the documentation spells the
/// 128 MB store budget these numbers are measured against.
fn human_bytes(bytes: u64) -> String {
    const KB: u64 = 1024;
    const MB: u64 = KB * KB;

    if bytes < MB {
        return format!("{} KB", ((bytes + KB / 2) / KB).max(1));
    }
    // The store budget is exactly 128 MB, and "128.0 MB" in a sentence about it
    // reads as a measurement of something else. Only an exact multiple drops the
    // decimal: 1.0 MB is a measured parser sitting between 1.1 MB neighbours and
    // has to keep the place it was measured to.
    if bytes.is_multiple_of(MB) {
        return format!("{} MB", bytes / MB);
    }
    let mut whole = bytes / MB;
    let mut tenths = ((bytes % MB) * 10 + MB / 2) / MB;
    if tenths == 10 {
        whole += 1;
        tenths = 0;
    }
    format!("{whole}.{tenths} MB")
}

/// An Aliases or Extensions cell, comma-joined in `languages.toml` order.
///
/// A code block is tagged with whichever name its author reached for, so the
/// table has to answer `js` and `*.py` -> `javascript` and `python` as well as
/// the other way around; without these cells the only route back from a name
/// to the id you install under is `lumis languages show`, which is no help
/// while reading the docs site. Joined the way that command prints them.
fn name_list_cell(values: &[&str]) -> String {
    if values.is_empty() {
        return "—".to_string();
    }
    values.join(", ")
}

/// Languages that a language's injections query names, and whether it also takes
/// a language from the document, such as a Markdown fence's info string.
///
/// Read from the processed query, where `; inherits:` is already flattened, so
/// tsx lists what it gets from typescript and ecma. Names resolve to catalog ids
/// and the language itself is left out. A name outside the catalog is dropped:
/// no package could supply it.
fn injected_languages(query: &str, own: &str) -> (Vec<&'static str>, bool) {
    // Parsed with the query grammar rather than the target language's, which
    // `crates/dev` does not build. Comments are syntax here, so a commented-out
    // injection is not counted. Pattern 0 is a `#set!` naming the language,
    // pattern 1 an `#eq?` or `#any-of?` pinning a captured one to fixed names,
    // pattern 2 any capture that takes the language from the document.
    static PATTERNS: std::sync::LazyLock<tree_sitter::Query> = std::sync::LazyLock::new(|| {
        tree_sitter::Query::new(
            &tree_sitter_tsquery::LANGUAGE.into(),
            r#"
            (predicate
              name: (identifier) @_set (#eq? @_set "set")
              type: (predicate_type) @_bang (#eq? @_bang "!")
              parameters: (parameters
                . (identifier) @_key (#eq? @_key "injection.language")
                . (string (string_content) @fixed)))

            (predicate
              name: (identifier) @_test (#any-of? @_test "eq" "any-of")
              type: (predicate_type) @_question (#eq? @_question "?")
              parameters: (parameters
                . (capture name: (identifier) @_key (#eq? @_key "injection.language"))
                (string (string_content) @fixed)))

            (capture
              name: (identifier) @captured
              (#any-of? @captured "injection.language" "injection.filename"))
            "#,
        )
        .expect("valid query")
    });

    let mut parser = tree_sitter::Parser::new();
    parser
        .set_language(&tree_sitter_tsquery::LANGUAGE.into())
        .expect("query grammar loads");
    let tree = parser.parse(query, None).expect("query parses");
    let fixed = PATTERNS.capture_index_for_name("fixed").expect("capture");
    let captured = PATTERNS
        .capture_index_for_name("captured")
        .expect("capture");

    let mut ids = Vec::new();
    let mut pinned = HashSet::new();
    let mut from_document = HashSet::new();
    let mut cursor = tree_sitter::QueryCursor::new();
    let mut matches = cursor.matches(&PATTERNS, tree.root_node(), query.as_bytes());
    while let Some(found) = tree_sitter::StreamingIterator::next(&mut matches) {
        for node in found.nodes_for_capture_index(fixed) {
            if found.pattern_index == 1 {
                pinned.insert(top_level_pattern(node));
            }
            if let Some(entry) = lumis_wasm_runtime::catalog::find(&query[node.byte_range()]) {
                ids.push(entry.id);
            }
        }
        for node in found.nodes_for_capture_index(captured) {
            let in_predicate = node
                .parent()
                .and_then(|capture| capture.parent())
                .is_some_and(|parent| parent.kind() == "parameters");
            if !in_predicate {
                from_document.insert(top_level_pattern(node));
            }
        }
    }
    ids.retain(|id| *id != own);
    ids.sort_unstable();
    ids.dedup();
    (ids, from_document.difference(&pinned).next().is_some())
}

/// The id of the pattern `node` belongs to: the query's top-level child above it.
fn top_level_pattern(mut node: tree_sitter::Node<'_>) -> usize {
    while let Some(parent) = node.parent() {
        if parent.parent().is_none() {
            break;
        }
        node = parent;
    }
    node.id()
}

/// The table of what each language can inject, for a project choosing which
/// parser packages to install alongside it.
fn injections_section(toml: &LanguagesToml) -> Vec<String> {
    let mut lines = vec![
        String::new(),
        "## Injections".to_string(),
        String::new(),
        "A language can highlight another inside it, such as CSS in an HTML `<style>`.".to_string(),
        "Each needs its own parser installed, or that block stays plain. **Injects** lists"
            .to_string(),
        "the languages a query always names; **From the document** means it also takes a"
            .to_string(),
        "language from the source, such as a Markdown fence's info string, so any language"
            .to_string(),
        "can appear. Languages that inject nothing are not listed.".to_string(),
        String::new(),
        "| Language | Injects | From the document |".to_string(),
        "|----------|---------|-------------------|".to_string(),
    ];

    for (lang, info) in &toml.parsers {
        let query = fs::read_to_string(format!(
            "queries/processed/{}/injections.scm",
            query_source_name(lang, info)
        ))
        .unwrap_or_default();
        let (ids, from_document) = injected_languages(&query, lang);
        if ids.is_empty() && !from_document {
            continue;
        }
        let from_document = if from_document { "yes" } else { "no" };
        lines.push(format!(
            "| {lang} | {} | {from_document} |",
            name_list_cell(&ids)
        ));
    }

    lines
}

/// The globs that name a bare extension, e.g. `*.rs`.
///
/// `Language::extensions` in `lumis-core` selects them the same way, so the
/// column and `lumis languages show` cannot disagree about which globs count.
fn extension_globs(globs: &[String]) -> Vec<&str> {
    globs
        .iter()
        .map(String::as_str)
        .filter(|glob| glob.starts_with("*."))
        .collect()
}

fn gen_languages_md() -> Result<()> {
    let toml = read_languages_toml()?;
    let sizes = parser_sizes_for(&supported_tree_sitter_series()?)?;

    let mut table_lines = vec![
        "| Language | Aliases | Extensions | Parser | Vendored | Version / Rev | Queries | npm | Hex | Size | Memory |"
            .to_string(),
        "|----------|---------|------------|--------|----------|---------------|---------|-----|-----|------|--------|"
            .to_string(),
    ];

    for (lang, info) in &toml.parsers {
        let aliases: Vec<&str> = info.aliases.iter().map(String::as_str).collect();
        let aliases_col = name_list_cell(&aliases);
        let extensions_col = name_list_cell(&extension_globs(&info.globs));
        let git = info.git.as_deref().unwrap_or("");
        let rev = info.rev.as_deref().unwrap_or("");
        let short_rev = &rev[..7.min(rev.len())];
        let repo_path = git
            .trim_start_matches("https://github.com/")
            .trim_end_matches(".git");

        let (vendored, version_col, parser_link) = if let Some(ref crate_name) = info.crate_field {
            let v = info.version.as_deref().unwrap_or("?");
            (
                "no",
                format!("`{v}`"),
                format!("[{crate_name}](https://crates.io/crates/{crate_name}/{v})"),
            )
        } else {
            (
                "yes",
                format!("`{short_rev}`"),
                format!("[tree-sitter-{lang}](https://github.com/{repo_path}/tree/{rev})"),
            )
        };

        // One build, two registries: the npm package and the Hex package below
        // carry the same parser, so a row naming only one hides half of where
        // it can be installed from.
        let default_wasm_name = format!("tree-sitter-{lang}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
        let wasm_suffix = wasm_package_suffix(wasm_name);
        let npm_col = format!(
            "[@lumis-sh/wasm-{wasm_suffix}](https://www.npmjs.com/package/@lumis-sh/wasm-{wasm_suffix})"
        );
        let hex_app = hex_app_name(wasm_name);
        let hex_col = format!("[{hex_app}](https://hex.pm/packages/{hex_app})");

        let query_source = query_source_name(lang, info);
        let query_col = if has_local_override_query(query_source) {
            "local override".to_string()
        } else {
            let qi = resolve_query_source(&toml.queries, query_source);
            let query_repo_path = qi
                .git
                .trim_start_matches("https://github.com/")
                .trim_end_matches(".git");
            let query_repo_name = query_repo_path
                .rsplit('/')
                .next()
                .unwrap_or(query_repo_path);
            let query_short_rev = &qi.rev[..7.min(qi.rev.len())];
            format!(
                "[{query_repo_name}](https://github.com/{query_repo_path}/tree/{}) `{query_short_rev}`",
                qi.rev
            )
        };

        let (size_col, memory_col) = match sizes.get(wasm_name) {
            Some(measured) => (human_bytes(measured.wasm), human_bytes(measured.memory)),
            None => ("—".to_string(), "—".to_string()),
        };

        table_lines.push(format!(
            "| {lang} | {aliases_col} | {extensions_col} | {parser_link} | {vendored} | {version_col} | {query_col} | {npm_col} | {hex_col} | {size_col} | {memory_col} |"
        ));
    }

    table_lines.extend(injections_section(&toml));

    if !toml.bundles.is_empty() {
        table_lines.push(String::new());
        table_lines.push("## Bundles".to_string());
        table_lines.push(String::new());
        table_lines.push("| Bundle | Languages |".to_string());
        table_lines.push("|--------|-----------|".to_string());

        let preferred_order = ["common", "web", "web-extra", "system", "backend", "full"];
        let mut bundle_names: Vec<_> = preferred_order
            .iter()
            .filter(|name| toml.bundles.contains_key(**name))
            .copied()
            .collect();
        bundle_names.extend(
            toml.bundles
                .keys()
                .map(String::as_str)
                .filter(|name| !preferred_order.contains(name)),
        );

        for bundle_name in bundle_names {
            let bundle = toml
                .bundles
                .get(bundle_name)
                .with_context(|| format!("missing bundle '{bundle_name}'"))?;
            let parser_names = match &bundle.parsers {
                BundleParsers::List(parsers) => parsers.clone(),
                BundleParsers::All(value) => {
                    if value != "all" {
                        bail!("unsupported bundle parsers value for '{bundle_name}': {value}");
                    }
                    toml.parsers
                        .keys()
                        .filter(|name| !bundle.exclude.contains(name))
                        .cloned()
                        .collect()
                }
            };
            let languages_col =
                name_list_cell(&parser_names.iter().map(String::as_str).collect::<Vec<_>>());
            table_lines.push(format!("| {bundle_name} | {languages_col} |"));
        }
    }

    let note = vec![
        "**Size** is the `.wasm` file unpacked. **Memory** is what loading that parser".to_string(),
        "reserves in the Tree-sitter WASM store, which every language in a process shares"
            .to_string(),
        format!(
            "and which is capped at {}. Nothing is ever reclaimed from it, so Memory — not",
            human_bytes(lumis_wasm_runtime::WASM_STORE_MEMORY_LIMIT)
        ),
        "Size, and not the number of languages — is what a preload list has to stay under."
            .to_string(),
        "The store spends that cap on more than parsers — it also holds a lexer, a".to_string(),
        "serialization buffer, and the heap it allocates from while parsing — so leave".to_string(),
        "headroom rather than preloading up to the number.".to_string(),
        String::new(),
        "Neither column is what you download. A package manager fetches the parser gzipped,"
            .to_string(),
        "which is several times smaller. Installing a parser is cheap; loading one is what"
            .to_string(),
        "spends the budget.".to_string(),
        String::new(),
    ];

    let mut languages_md = vec![
        "# Supported Languages".to_string(),
        String::new(),
        "> This file is auto-generated by `mise run docs-gen-languages-md`. Do not edit."
            .to_string(),
        String::new(),
    ];
    languages_md.extend(note.clone());
    languages_md.extend(table_lines.clone());

    fs::write("LANGUAGES.md", languages_md.join("\n") + "\n")?;

    // The docs page was a hand-kept copy of this table and had drifted: eight
    // languages short, on query revisions two updates old. Generated from the
    // same rows, it cannot fall behind again.
    let mut docs_md = vec![
        "---".to_string(),
        "title: Language catalog".to_string(),
        "description: Every language Lumis supports, with its parser source, query source, and parser packages on npm and Hex.".to_string(),
        "keywords:".to_string(),
        "  - lumis languages".to_string(),
        "  - tree-sitter parsers".to_string(),
        "  - wasm packages".to_string(),
        "---".to_string(),
        String::new(),
        "Every name in this table is a name you can highlight with, or hand to a preload"
            .to_string(),
        "call — see [Languages](/languages) for when to do which.".to_string(),
        String::new(),
        "Source: [`LANGUAGES.md`](https://github.com/leandrocp/lumis/blob/main/LANGUAGES.md)."
            .to_string(),
        String::new(),
    ];
    docs_md.extend(note);
    docs_md.extend(table_lines);

    fs::write(
        "docs/content/reference/languages.md",
        docs_md.join("\n") + "\n",
    )?;
    println!("Generated LANGUAGES.md and docs/content/reference/languages.md");
    Ok(())
}

/// Parser ids in the order languages.toml declares them.
fn parser_order(document: &toml_edit::DocumentMut) -> Result<Vec<String>> {
    Ok(document["parsers"]
        .as_table()
        .context("languages.toml must contain a parsers table")?
        .iter()
        .map(|(id, _)| id.to_string())
        .collect())
}

/// The languages `bundle` groups. `exclude` only applies to `"all"`: an explicit
/// list already says what it wants.
fn bundle_language_ids(name: &str, bundle: &BundleInfo, order: &[String]) -> Result<Vec<String>> {
    match &bundle.parsers {
        BundleParsers::List(ids) => Ok(ids.clone()),
        BundleParsers::All(value) if value == "all" => Ok(order
            .iter()
            .filter(|id| !bundle.exclude.contains(id))
            .cloned()
            .collect()),
        BundleParsers::All(value) => {
            bail!("unsupported bundle parsers value for '{name}': {value}")
        }
    }
}

/// Fail when a capped bundle's members reserve more store memory than its cap.
///
/// Members share a parser package (`ejs` and `erb` are both
/// `tree-sitter-embedded-template`), which loads once, so each package counts
/// once. A member not in `sizes` has not been published and measured yet; it
/// is named rather than counted, so the total is a floor and `mise run
/// wasm-sizes` is what closes the gap.
fn check_bundle_memory(
    toml: &LanguagesToml,
    order: &[String],
    sizes: &BTreeMap<String, ParserSizes>,
) -> Result<()> {
    for (name, bundle) in &toml.bundles {
        let Some(max_mb) = bundle.max_memory_mb else {
            continue;
        };
        let mut packages = BTreeMap::new();
        let mut unmeasured = Vec::new();
        for id in bundle_language_ids(name, bundle, order)? {
            let info = toml
                .parsers
                .get(&id)
                .with_context(|| format!("bundle '{name}' references unknown parser '{id}'"))?;
            let wasm_name = info
                .wasm_name
                .clone()
                .unwrap_or_else(|| format!("tree-sitter-{id}"));
            match sizes.get(&wasm_name) {
                Some(measured) => {
                    packages.insert(wasm_name, measured.memory);
                }
                None => unmeasured.push(id),
            }
        }
        let total: u64 = packages.values().sum();
        let max = max_mb * 1024 * 1024;
        ensure!(
            total <= max,
            "bundle '{name}' reserves {} of Wasm store memory, over its max_memory_mb of {}; \
             leave parsers out of it in languages.toml",
            human_bytes(total),
            human_bytes(max)
        );
        if !unmeasured.is_empty() {
            println!(
                "bundle '{name}': {} of {} measured; not measured yet: {}",
                human_bytes(total),
                human_bytes(max),
                unmeasured.join(", ")
            );
        }
    }
    Ok(())
}

fn gen_language_catalog(check: bool) -> Result<()> {
    let toml = read_languages_toml()?;
    let parser_order = parser_order(&read_languages_toml_edit()?)?;
    let path = "crates/lumis-wasm-runtime/src/catalog.rs";
    let package_version_range = supported_tree_sitter_series()?;
    check_bundle_memory(
        &toml,
        &parser_order,
        &parser_sizes_for(&package_version_range)?,
    )?;
    let output = render_language_catalog(
        &toml.parsers,
        &parser_order,
        &toml.bundles,
        &package_version_range,
    )?;

    let java = java_catalog::render_lang(&toml.parsers)?;

    for (path, output) in [(path, output), (java_catalog::LANG, java)] {
        if check {
            let current = fs::read_to_string(path)
                .with_context(|| format!("failed to read generated catalog at {path}"))?;
            if current != output {
                bail!("{path} is stale; run `mise run langs-gen-catalog`");
            }
            println!("Verified {path}");
        } else {
            fs::write(path, output)?;
            println!("Generated {path}");
        }
    }
    Ok(())
}

fn render_language_catalog(
    parsers: &BTreeMap<String, ParserInfo>,
    parser_order: &[String],
    bundles: &BTreeMap<String, BundleInfo>,
    package_version_range: &str,
) -> Result<String> {
    let mut lines = vec![
        "// Auto-generated from languages.toml by `mise run langs-gen-catalog`.".to_string(),
        "// Do not edit manually.".to_string(),
        String::new(),
        "define_catalog! {".to_string(),
        format!("    package_version_range: {package_version_range:?},"),
        "    languages: {".to_string(),
    ];

    for id in parser_order {
        let info = parsers
            .get(id)
            .with_context(|| format!("missing parser metadata for '{id}'"))?;
        let default_wasm_name = format!("tree-sitter-{id}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
        let package_name = format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name));
        let aliases = info
            .aliases
            .iter()
            .map(|alias| format!("{alias:?}"))
            .collect::<Vec<_>>()
            .join(", ");
        lines.extend([
            format!("        {id:?} => {{"),
            format!("            aliases: [{aliases}],"),
            format!("            package_name: {package_name:?}"),
            "        },".to_string(),
        ]);
    }

    lines.push("    },".to_string());
    lines.push("    bundles: {".to_string());

    for (bundle_name, bundle) in bundles {
        let rendered = bundle_language_ids(bundle_name, bundle, parser_order)?
            .iter()
            .map(|name| format!("{name:?}"))
            .collect::<Vec<_>>()
            .join(", ");
        lines.push(format!("        {bundle_name:?} => [{rendered}],"));
    }

    lines.push("    },".to_string());
    lines.push("}".to_string());
    lines.push(String::new());
    Ok(lines.join("\n"))
}

struct WasmBuildContext<'a> {
    tmp: &'a str,
    out_dir: &'a Path,
    log_dir: &'a Path,
    toolchain: &'a str,
    wasi_sdk: &'a dyn Fn() -> Result<PathBuf>,
    rebuild: bool,
}

fn build_parser_wasm(
    context: &WasmBuildContext<'_>,
    parser_name: &str,
    wasm_name: &str,
    info: &ParserInfo,
    git: &str,
) -> Result<bool> {
    let rev = info.rev.as_deref().unwrap_or("HEAD");
    let wasm_file = context.out_dir.join(format!("{wasm_name}.wasm"));
    let build_id_file = context.out_dir.join(format!("{wasm_name}.build-id"));
    let build_id = wasm_build_id(
        git,
        rev,
        info.location.as_deref(),
        info.generate,
        info.split_lexer,
        info.compact_tables,
        context.toolchain,
    );

    if !context.rebuild && cached_parser_is_current(&wasm_file, &build_id_file, &build_id) {
        println!("-> Reusing {wasm_name} built from {rev}");
        return Ok(true);
    }

    // A restored `.wasm` that this revision no longer describes has to go
    // before the rebuild, not after it. `stage-wasm` and `test:queries`
    // both take whatever file is present, so leaving the old one behind
    // would let a parser that failed to build be staged, or have its
    // queries checked against the grammar it replaced.
    let _ = fs::remove_file(&build_id_file);
    let _ = fs::remove_file(&wasm_file);

    // Fetched here, not up front, so a run that reuses every parser downloads nothing.
    let wasi_sdk = (context.wasi_sdk)()?;
    let clone_dir = format!("{}/tree-sitter-{parser_name}", context.tmp);
    println!("-> Building WASM for {parser_name} ...");
    println!("* cloning {git}");
    let _ = run_cmd_ok(&format!("git clone --depth 1 {git} {clone_dir}"));
    println!("* checking out {rev}");
    let _ = run_cmd_ok(&format!(
        "cd {clone_dir} && git fetch --depth 1 origin {rev} && git checkout {rev}"
    ));

    let repo_dir = if let Some(ref location) = info.location {
        format!("{clone_dir}/{location}")
    } else {
        clone_dir.clone()
    };
    let metadata_dir = clone_dir.clone();
    let tree_sitter_json = Path::new(&repo_dir).join("tree-sitter.json");
    let has_grammar_source = Path::new(&repo_dir).join("grammar.js").exists()
        || Path::new(&repo_dir).join("grammar.json").exists();
    let has_package_json = Path::new(&repo_dir).join("package.json").exists()
        || Path::new(&metadata_dir).join("package.json").exists();
    let has_package_lock = Path::new(&repo_dir).join("package-lock.json").exists()
        || Path::new(&metadata_dir).join("package-lock.json").exists();

    if has_package_json || tree_sitter_json.exists() {
        println!("* writing tree-sitter.json metadata");
        write_tree_sitter_json(parser_name, &repo_dir, &metadata_dir, info)?;
    }
    if info.generate.unwrap_or(has_grammar_source) {
        if has_package_json {
            install_npm_dependencies(&repo_dir, &metadata_dir, has_package_lock);
        }
        println!("* generating parser sources in {repo_dir}");
        let _ = run_cmd_ok(&format!("cd {repo_dir} && tree-sitter generate"));
    }

    let wasm_path = wasm_file.display();
    let build_log = context.log_dir.join(format!("{wasm_name}.log"));
    println!("* building wasm in {repo_dir}");
    println!("* build log: {}", build_log.display());
    let rewritten = rewrite_parser(&Path::new(&repo_dir).join("src/parser.c"), info);
    let built =
        rewritten.and_then(|()| build_repo_wasm(&repo_dir, &wasm_file, &build_log, &wasi_sdk));
    let succeeded = if let Err(error) = built {
        println!("  ERROR: failed to build {parser_name}: {error:#}");
        false
    } else {
        fs::write(&build_id_file, &build_id)?;
        println!("{wasm_path}");
        true
    };

    let _ = run_cmd_ok(&format!("rm -rf {clone_dir}"));
    Ok(succeeded)
}

/// Applies the changes `languages.toml` asks for to a generated parser.
fn rewrite_parser(parser_c: &Path, info: &ParserInfo) -> Result<()> {
    if info.split_lexer {
        split_lexer::split_file(parser_c)?;
    }
    if info.compact_tables {
        compact_tables::compact_file(parser_c)?;
    }
    Ok(())
}

fn install_npm_dependencies(repo_dir: &str, metadata_dir: &str, has_package_lock: bool) {
    let install_dir = if Path::new(repo_dir).join("package.json").exists() {
        repo_dir
    } else {
        metadata_dir
    };
    println!("* installing npm dependencies in {install_dir}");
    // `npm ci` refuses to run when a grammar repository ships a
    // `package-lock.json` that has drifted from its `package.json`, which
    // several upstream grammars do. Fall back to `npm install` so the parser
    // stays buildable instead of silently generating without dependencies.
    let ci_failed = has_package_lock
        && run_cmd_ok(&format!("cd {install_dir} && npm ci --ignore-scripts")).is_err();
    if ci_failed {
        println!("  npm ci failed, retrying with npm install");
    }
    if ci_failed || !has_package_lock {
        let _ = run_cmd_ok(&format!("cd {install_dir} && npm install --ignore-scripts"));
    }
}

fn build_wasm(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let tmp = tmpdir()?;
    let cwd = std::env::current_dir()?;
    let out_dir = cwd.join("tmp/wasm/build");
    let log_dir = cwd.join("tmp/wasm/logs");
    fs::create_dir_all(&out_dir)?;
    fs::create_dir_all(&log_dir)?;
    let mut built_wasm_names = HashSet::new();
    let mut failed = Vec::new();
    let toolchain = wasm_toolchain_id();
    let context = WasmBuildContext {
        tmp: &tmp,
        out_dir: &out_dir,
        log_dir: &log_dir,
        toolchain: &toolchain,
        wasi_sdk: &wasi_sdk::ensure,
        rebuild: std::env::var("LUMIS_WASM_REBUILD").ok().as_deref() == Some("1"),
    };

    for (parser_name, info) in &toml.parsers {
        let Some(ref git) = info.git else { continue };
        let default_wasm_name = format!("tree-sitter-{parser_name}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);

        if !name.is_empty() && parser_name != name && wasm_name != name {
            continue;
        }
        if !built_wasm_names.insert(wasm_name.to_string()) {
            continue;
        }
        if !build_parser_wasm(&context, parser_name, wasm_name, info, git)? {
            failed.push(parser_name.clone());
        }
    }

    let _ = run_cmd_ok(&format!("rm -rf {tmp}"));

    // Reported once at the end rather than by returning early, so building the
    // whole corpus still attempts every parser and names all the failures
    // instead of stopping at the first.
    if !failed.is_empty() {
        bail!("failed to build: {}", failed.join(", "));
    }

    Ok(())
}

/// `lumis` with every statically linked grammar, compiled for `wasm32-wasip1-threads`,
/// where a host that cannot run Wasmtime, such as a BEAM running as Wasm, links it.
fn check_wasi() -> Result<()> {
    const TARGET: &str = "wasm32-wasip1-threads";
    let sdk = wasi_sdk::ensure()?;
    let sysroot = sdk.join("share/wasi-sysroot");
    let cflags = format!(
        "--target={TARGET} --sysroot={} -pthread -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_MMAN",
        sysroot.display()
    );
    let status = Command::new("cargo")
        .args(["check", "--locked", "-p", "lumis", "--no-default-features"])
        .args(["--features", "all-languages", "--target", TARGET])
        .env("CC_wasm32_wasip1_threads", sdk.join("bin/clang"))
        .env("CXX_wasm32_wasip1_threads", sdk.join("bin/clang++"))
        .env("AR_wasm32_wasip1_threads", sdk.join("bin/llvm-ar"))
        .env("CFLAGS_wasm32_wasip1_threads", &cflags)
        .env(
            "CXXFLAGS_wasm32_wasip1_threads",
            format!("{cflags} -fno-exceptions"),
        )
        .status()?;
    ensure!(status.success(), "lumis does not compile for {TARGET}");
    Ok(())
}

/// The Tree-sitter CLI and the WASI SDK it compiles with.
fn wasm_toolchain_id() -> String {
    let cli = run_cmd("tree-sitter --version").unwrap_or_default();
    format!("{cli}\nwasi-sdk {}", wasi_sdk::VERSION)
}

fn wasm_build_id(
    git: &str,
    rev: &str,
    location: Option<&str>,
    generate: Option<bool>,
    split_lexer: bool,
    compact_tables: bool,
    toolchain: &str,
) -> String {
    format!(
        "{git}\n{rev}\n{}\n{generate:?}\n{split_lexer}\n{compact_tables}\n{toolchain}\n",
        location.unwrap_or("")
    )
}

/// A recorded build id says the inputs still match; the magic number says the
/// bytes survived being cached. Neither alone is enough to skip a build.
fn cached_parser_is_current(wasm_file: &Path, build_id_file: &Path, build_id: &str) -> bool {
    fs::read(wasm_file).is_ok_and(|bytes| bytes.starts_with(b"\0asm"))
        && fs::read_to_string(build_id_file).is_ok_and(|cached| cached == build_id)
}

fn build_repo_wasm(
    repo_dir: &str,
    wasm_file: &Path,
    build_log: &Path,
    wasi_sdk: &Path,
) -> Result<()> {
    build_repo_wasm_with("tree-sitter", repo_dir, wasm_file, build_log, wasi_sdk)
}

/// Takes the compiler as an argument so a test can supply one whose exit status
/// it chooses. Asserting on a missing `tree-sitter` instead would pass for the
/// wrong reason on any machine without the CLI installed.
fn build_repo_wasm_with(
    tree_sitter: &str,
    repo_dir: &str,
    wasm_file: &Path,
    build_log: &Path,
    wasi_sdk: &Path,
) -> Result<()> {
    // Printed before the build rather than logged after it: a grammar large
    // enough to exhaust the runner takes the process down with it, and this
    // line is then the only evidence the build ever started.
    println!("[cmd] tree-sitter build --wasm -o {}", wasm_file.display());

    let started = Instant::now();
    let output = Command::new(tree_sitter)
        .current_dir(repo_dir)
        .args(["build", "--wasm", "-o"])
        .arg(wasm_file)
        .env("TREE_SITTER_WASI_SDK_PATH", wasi_sdk)
        .output()
        .with_context(|| format!("failed to run tree-sitter build in {repo_dir}"))?;

    let mut tail = String::from_utf8_lossy(&output.stdout).into_owned();
    tail.push_str(&String::from_utf8_lossy(&output.stderr));
    let _ = writeln!(tail, "[end] {:.1}s", started.elapsed().as_secs_f64());

    fs::write(
        build_log,
        format!(
            "[cmd] tree-sitter build --wasm -o {}\n{tail}",
            wasm_file.display()
        ),
    )
    .with_context(|| format!("failed to write {}", build_log.display()))?;
    print!("{tail}");

    if !output.status.success() {
        // `tree-sitter build --wasm` writes the output before it checks the
        // scanner's imports, so a parser it rejects is still on disk, and
        // `test:queries` would load it as if it had built.
        let _ = fs::remove_file(wasm_file);
        bail!("tree-sitter build failed in {repo_dir}");
    }

    Ok(())
}

fn write_tree_sitter_json(
    parser_name: &str,
    build_dir: &str,
    metadata_dir: &str,
    info: &ParserInfo,
) -> Result<()> {
    let package_path = if Path::new(build_dir).join("package.json").exists() {
        Path::new(build_dir).join("package.json")
    } else {
        Path::new(metadata_dir).join("package.json")
    };
    let package = read_json_if_present(&package_path)?;
    let existing = read_json_if_present(&Path::new(build_dir).join("tree-sitter.json"))?;
    let (package, existing) = (package.as_ref(), existing.as_ref());
    let location = info.location.as_deref();
    let grammar = grammar_at(existing, "grammars", location);
    let package_grammar = grammar_at(package, "tree-sitter", location);
    let metadata = existing.and_then(|value| value.get("metadata"));

    let grammar_name =
        synthesized_grammar_name(parser_name, package, grammar, package_grammar, info);
    let grammar_path = info
        .location
        .clone()
        .or_else(|| string_field(grammar, "path").map(ToOwned::to_owned))
        .unwrap_or_else(|| ".".to_string());
    let scope = first_string([grammar, package_grammar], "scope")
        .map_or_else(|| format!("source.{grammar_name}"), ToOwned::to_owned);
    let file_types = [grammar, package_grammar]
        .into_iter()
        .find_map(|value| array_field(value, "file-types"))
        .unwrap_or_else(|| glob_extensions(&info.globs));
    let repository = declared_repository(metadata, package)
        .unwrap_or_else(|| info.git.clone().unwrap_or_default());
    let version = first_string([metadata, package], "version").map_or_else(
        || info.version.clone().unwrap_or_default(),
        ToOwned::to_owned,
    );
    let license = first_string([metadata, package], "license").unwrap_or("UNKNOWN");
    let description = first_string([metadata, package], "description").unwrap_or("");
    let external_files = scanner_files(build_dir, &grammar_path);
    let bindings = existing
        .and_then(|value| value.get("bindings"))
        .cloned()
        .unwrap_or_else(|| json!({ "c": true }));
    let camelcase = string_field(grammar, "camelcase")
        .map_or_else(|| to_camel_case(parser_name), ToOwned::to_owned);

    let tree_sitter_json = json!({
        "grammars": [
            {
                "name": grammar_name,
                "camelcase": camelcase,
                "scope": scope,
                "path": grammar_path,
                "file-types": file_types,
                "external-files": external_files,
            }
        ],
        "metadata": {
            "version": version,
            "license": license,
            "description": description,
            "authors": [],
            "links": {
                "repository": github_url(repository),
            }
        },
        "bindings": bindings,
    });

    let output_path = Path::new(build_dir).join("tree-sitter.json");
    fs::write(
        &output_path,
        serde_json::to_string_pretty(&tree_sitter_json)
            .context("failed to serialize synthesized tree-sitter.json")?,
    )
    .with_context(|| format!("failed to write {}", output_path.display()))?;

    Ok(())
}

fn read_json_if_present(path: &Path) -> Result<Option<Value>> {
    if !path.exists() {
        return Ok(None);
    }
    let text =
        fs::read_to_string(path).with_context(|| format!("failed to read {}", path.display()))?;
    let value = serde_json::from_str(&text)
        .with_context(|| format!("failed to parse {}", path.display()))?;
    Ok(Some(value))
}

/// The grammar under `key` whose `path` is `location`, or the first one when
/// the parser names no location.
fn grammar_at<'a>(
    document: Option<&'a Value>,
    key: &str,
    location: Option<&str>,
) -> Option<&'a Value> {
    let grammars = document?.get(key)?.as_array()?;
    match location {
        Some(location) => grammars
            .iter()
            .find(|grammar| string_field(Some(grammar), "path").unwrap_or(".") == location),
        None => grammars.first(),
    }
}

fn string_field<'a>(value: Option<&'a Value>, key: &str) -> Option<&'a str> {
    value?.get(key)?.as_str()
}

/// `key` from the first of `values` that has it as a string.
fn first_string<'a>(values: [Option<&'a Value>; 2], key: &str) -> Option<&'a str> {
    values
        .into_iter()
        .find_map(|value| string_field(value, key))
}

fn array_field(value: Option<&Value>, key: &str) -> Option<Vec<Value>> {
    value?.get(key)?.as_array().cloned()
}

fn synthesized_grammar_name(
    parser_name: &str,
    package: Option<&Value>,
    grammar: Option<&Value>,
    package_grammar: Option<&Value>,
    info: &ParserInfo,
) -> String {
    let package_name = string_field(package, "name").unwrap_or(parser_name);
    first_string([grammar, package_grammar], "name")
        .unwrap_or_else(|| {
            if info.location.is_some() {
                parser_name
            } else {
                package_name
                    .strip_prefix("tree-sitter-")
                    .unwrap_or(package_name)
            }
        })
        .replace('_', "-")
}

fn glob_extensions(globs: &[String]) -> Vec<Value> {
    globs
        .iter()
        .filter_map(|glob| {
            glob.strip_prefix("*.")
                .map(|ext| Value::String(ext.to_string()))
        })
        .collect()
}

/// The repository a `tree-sitter.json` or `package.json` names, in that order.
fn declared_repository(metadata: Option<&Value>, package: Option<&Value>) -> Option<String> {
    let links = metadata.and_then(|value| value.get("links"));
    if let Some(url) = string_field(links, "repository") {
        return Some(url.to_owned());
    }
    match package?.get("repository")? {
        Value::String(url) => Some(url.clone()),
        Value::Object(repository) => repository
            .get("url")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
        _ => None,
    }
}

fn github_url(repository: String) -> String {
    if let Some(repo) = repository.strip_prefix("git@github.com:") {
        format!("https://github.com/{}", repo.trim_end_matches(".git"))
    } else if repository.contains('/') && !repository.contains("://") {
        format!("https://github.com/{}", repository.trim_end_matches(".git"))
    } else {
        repository
    }
}

fn scanner_files(build_dir: &str, grammar_path: &str) -> Vec<Value> {
    let grammar_dir = Path::new(build_dir).join(grammar_path);
    [
        "src/scanner.c",
        "src/scanner.cc",
        "src/scanner.cpp",
        "src/scanner.h",
    ]
    .into_iter()
    .filter(|scanner| grammar_dir.join(scanner).exists())
    .map(|scanner| {
        if grammar_path == "." {
            Value::String(scanner.to_string())
        } else {
            Value::String(format!("{grammar_path}/{scanner}"))
        }
    })
    .collect()
}

fn to_camel_case(value: &str) -> String {
    value
        .split(['-', '_'])
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            let mut out = String::new();
            if let Some(first) = chars.next() {
                out.push(first.to_ascii_uppercase());
                out.extend(chars);
            }
            out
        })
        .collect()
}

fn tree_sitter_cli_minor(version: &str) -> Result<String> {
    let mut parts = version.trim().split('.');
    let major = parts
        .next()
        .filter(|part| !part.is_empty())
        .context("tree-sitter version is missing major component")?;
    let minor = parts
        .next()
        .filter(|part| !part.is_empty())
        .context("tree-sitter version is missing minor component")?;
    Ok(format!("{major}.{minor}"))
}

fn next_wasm_npm_version(pkg_name: &str, ts_cli: &str) -> Result<String> {
    let output = Command::new("npm")
        .args(["view", pkg_name, "versions", "--json"])
        .output()
        .with_context(|| format!("failed to inspect published versions for {pkg_name}"))?;

    let versions = if output.status.success() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        parse_npm_versions_json(&stdout)?
    } else {
        Vec::new()
    };

    let prefix = format!("{ts_cli}.");
    let next_patch = versions
        .iter()
        .filter_map(|version| version.strip_prefix(&prefix))
        .filter_map(|patch| patch.parse::<u64>().ok())
        .max()
        .map_or(0, |patch| patch + 1);

    Ok(format!("{ts_cli}.{next_patch}"))
}

fn parse_npm_versions_json(input: &str) -> Result<Vec<String>> {
    let value: Value = serde_json::from_str(input.trim()).context("invalid npm versions JSON")?;
    match value {
        Value::Array(items) => Ok(items
            .into_iter()
            .filter_map(|item| item.as_str().map(ToOwned::to_owned))
            .collect()),
        Value::String(version) => Ok(vec![version]),
        _ => Ok(Vec::new()),
    }
}

/// A language package as `lumis.json` and the package entry publish it.
///
/// Runtimes released before Lumis stopped reading `definitionHash` and
/// `parser.size` still require both, and they take any package in their
/// Tree-sitter series. Drop them with the next series, which those runtimes
/// refuse anyway.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublishedLanguagePackage {
    package_name: String,
    version: String,
    definition_hash: String,
    parser: PublishedParser,
    languages: PackagedLanguages,
}

#[derive(Serialize)]
struct PublishedParser {
    #[serde(flatten)]
    metadata: ParserMetadata,
    size: usize,
}

impl PublishedLanguagePackage {
    fn new(package: &LanguagePackage, definition_hash: &str, parser_size: usize) -> Self {
        Self {
            package_name: package.package_name.clone(),
            version: package.version.clone(),
            definition_hash: definition_hash.to_string(),
            parser: PublishedParser {
                metadata: package.parser.clone(),
                size: parser_size,
            },
            languages: package.languages.clone(),
        }
    }
}

fn stage_wasm(name: &str, version: Option<&str>, queries_version: Option<&str>) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;

    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
    let pkg_name = format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name));

    let wasm_file = format!("tmp/wasm/build/{wasm_name}.wasm");
    if !Path::new(&wasm_file).exists() {
        bail!("ERROR: {wasm_file} not found. Run 'mise run wasm-build {wasm_name}' first.");
    }

    let out = format!("tmp/wasm/publish/{wasm_name}");
    prepare_publish_dir(&out, &wasm_file, wasm_name)?;

    let ts_cli_version = run_cmd("tree-sitter --version")
        .unwrap_or_default()
        .replace("tree-sitter ", "");
    let ts_cli_minor = tree_sitter_cli_minor(&ts_cli_version)?;
    let npm_version = match version {
        Some(version) => version.to_string(),
        None => next_wasm_npm_version(&pkg_name, &ts_cli_minor)?,
    };

    let wasm_bytes = fs::read(&wasm_file)?;
    let (language_package, definition_hash) =
        staged_language_package(&toml, info, wasm_name, &npm_version, &wasm_bytes)?;
    let published =
        PublishedLanguagePackage::new(&language_package, &definition_hash, wasm_bytes.len());
    let queries_version = if let Some(version) = queries_version {
        version.to_string()
    } else {
        let packument = fetch_packument(&registry_agent(), queries_package::NPM_PACKAGE)?;
        queries_package::first_release_with(
            packument.as_ref(),
            &ts_cli_minor,
            language_package.languages.keys(),
        )
    };
    let entry = package_entry(
        &toml,
        wasm_name,
        &language_package,
        &published,
        &ts_cli_minor,
        &queries_version,
    )?;
    let languages_text = language_package
        .languages
        .keys()
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");

    let readme = render_template(
        "templates/wasm/README.md.template",
        &[
            ("wasm_name", wasm_name),
            ("pkg_name", &pkg_name),
            ("hex_package", &hex_app_name(wasm_name)),
            ("languages_text", &languages_text),
            ("git_url", info.git.as_deref().unwrap_or("")),
            ("rev", info.rev.as_deref().unwrap_or("")),
            (
                "upstream_version",
                info.version.as_deref().unwrap_or("0.1.0"),
            ),
            ("npm_version", &npm_version),
            ("tree_sitter_cli_version", &ts_cli_version),
            ("tree_sitter_cli", &ts_cli_minor),
            ("import_line", &entry.import_line),
            ("first_language", &entry.first_language),
        ],
    )?;
    let pkg = render_template(
        "templates/wasm/package.json.template",
        &[
            ("pkg_name", &pkg_name),
            ("npm_version", &npm_version),
            ("languages_text", &languages_text),
            ("tree_sitter_cli", &ts_cli_minor),
            ("wasm_name", wasm_name),
            ("definition_hash", &definition_hash),
            ("lumis_range", LUMIS_READS_PACKAGE_FORMAT),
            ("package_format", &PACKAGE_FORMAT_VERSION.to_string()),
            ("dependencies", &serde_json::to_string(&entry.dependencies)?),
        ],
    )?;
    for (file, contents) in [
        (
            "lumis.json",
            format!("{}\n", serde_json::to_string_pretty(&published)?),
        ),
        ("index.js", entry.js),
        ("index.workerd.js", entry.workerd_js),
        ("index.edge.js", entry.edge_js),
        ("language-package.js", entry.language_package_js),
        ("index.d.ts", entry.dts),
        ("README.md", readme),
        ("package.json", pkg),
    ] {
        fs::write(format!("{out}/{file}"), contents)?;
    }

    stage_local_copy(&wasm_file, &language_package, &published)?;
    Ok(())
}

/// An empty `out` holding the license and the parser, for the rest to join.
fn prepare_publish_dir(out: &str, wasm_file: &str, wasm_name: &str) -> Result<()> {
    let _ = fs::remove_dir_all(out);
    fs::create_dir_all(out)?;
    let mut license = fs::read_to_string("templates/wasm/LICENSE")?;
    let parser_license = Path::new("crates/lumis/vendored_parsers")
        .join(wasm_name)
        .join("LICENSE");
    if parser_license.try_exists()? {
        license.push('\n');
        license.push_str(&fs::read_to_string(parser_license)?);
    }
    fs::write(format!("{out}/LICENSE"), license)?;
    fs::copy(wasm_file, format!("{out}/{wasm_name}.wasm"))?;
    Ok(())
}

/// The `languages.toml` parser that `name` names, by parser or WASM artifact.
fn find_parser<'a>(toml: &'a LanguagesToml, name: &str) -> Result<(&'a String, &'a ParserInfo)> {
    toml.parsers
        .iter()
        .find(|(parser_name, info)| {
            let default_wasm_name = format!("tree-sitter-{parser_name}");
            let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
            parser_name.as_str() == name || wasm_name == name
        })
        .with_context(|| format!("Unknown parser or wasm artifact: {name}"))
}

/// The language package a parser build publishes, and its definition hash.
fn staged_language_package(
    toml: &LanguagesToml,
    info: &ParserInfo,
    wasm_name: &str,
    npm_version: &str,
    wasm: &[u8],
) -> Result<(LanguagePackage, String)> {
    let languages = packaged_languages(toml, wasm_name)?;
    let definition_hash = language_definition_hash(toml, wasm_name, &languages)?;
    let package = LanguagePackage {
        package_name: format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name)),
        version: npm_version.to_string(),
        parser: ParserMetadata {
            name: wasm_name.to_string(),
            grammar_name: wasm_grammar_name(wasm)?,
            upstream_version: info.version.clone(),
            revision: info.rev.clone(),
            sha256: sha256_hex(wasm),
        },
        languages,
    };
    package.validate()?;
    Ok((package, definition_hash))
}

/// A copy of the staged package in a store directory the local runtimes read.
fn stage_local_copy(
    wasm_file: &str,
    package: &LanguagePackage,
    published: &PublishedLanguagePackage,
) -> Result<()> {
    let store = "tmp/wasm/local";
    let local = format!("{store}/parsers");
    fs::create_dir_all(&local)?;
    let suffix = wasm_package_suffix(&package.parser.name);
    fs::write(
        format!("{local}/{suffix}.lumis.json"),
        serde_json::to_vec(published)?,
    )?;
    fs::copy(wasm_file, format!("{local}/{}", parser_filename(package)))?;

    println!("Staged in tmp/wasm/publish/{}", package.parser.name);
    println!("Runtime-ready copy in {local} as {}", package.version);
    println!("Use it with: export LUMIS_DATA_DIR=$PWD/{store}");
    Ok(())
}

/// Lay the committed parser fixtures out the way a published package would be,
/// so every runtime's tests exercise the real resolve, verify and load path
/// without a network.
fn stage_test_parsers(out: &Path) -> Result<()> {
    const FIXTURES: &str = "fixtures/test-parsers";

    let toml = read_languages_toml()?;
    let fixture_version = lumis_wasm_runtime::lowest_compatible_package_version();
    let parsers = out.join("parsers");
    fs::create_dir_all(&parsers)?;

    let mut staged = 0usize;
    for entry in fs::read_dir(FIXTURES)? {
        let path = entry?.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("wasm") {
            continue;
        }
        let wasm_name = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .with_context(|| format!("unreadable fixture name: {}", path.display()))?
            .to_string();

        let wasm = fs::read(&path)?;
        let languages = packaged_languages(&toml, &wasm_name)?;
        let package = LanguagePackage {
            package_name: format!("@lumis-sh/wasm-{}", wasm_package_suffix(&wasm_name)),
            version: fixture_version.clone(),
            parser: ParserMetadata {
                name: wasm_name.clone(),
                grammar_name: wasm_grammar_name(&wasm)?,
                upstream_version: None,
                revision: None,
                sha256: sha256_hex(&wasm),
            },
            languages,
        };
        package.validate()?;

        fs::write(
            parsers.join(format!("{}.lumis.json", wasm_package_suffix(&wasm_name))),
            serde_json::to_vec(&package)?,
        )?;
        fs::write(parsers.join(parser_filename(&package)), &wasm)?;
        staged += 1;
    }

    if staged == 0 {
        bail!("no parser fixtures found in {FIXTURES}");
    }
    println!("{}", out.display());
    Ok(())
}

/// The languages one parser package ships, by id.
type PackagedLanguages = BTreeMap<String, PackagedLanguage>;

fn packaged_languages(toml: &LanguagesToml, wasm_name: &str) -> Result<PackagedLanguages> {
    let default_brackets =
        fs::read_to_string("queries/processed/default/brackets.scm").unwrap_or_default();
    let mut languages = BTreeMap::new();

    for (id, info) in &toml.parsers {
        let default_name = format!("tree-sitter-{id}");
        if info.wasm_name.as_deref().unwrap_or(&default_name) != wasm_name {
            continue;
        }

        let query_name = info.query_name.as_deref().unwrap_or(id);
        let query = |kind: &str| {
            fs::read_to_string(format!("queries/processed/{query_name}/{kind}.scm"))
                .unwrap_or_default()
        };
        let brackets = {
            let language_brackets = query("brackets");
            if language_brackets.is_empty() {
                default_brackets.clone()
            } else {
                language_brackets
            }
        };

        languages.insert(
            id.clone(),
            PackagedLanguage {
                aliases: info.aliases.clone(),
                highlights: query("highlights"),
                injections: query("injections"),
                locals: query("locals"),
                brackets,
                outline: query("outline"),
            },
        );
    }

    if languages.is_empty() {
        bail!("no languages use WASM parser '{wasm_name}'");
    }
    Ok(languages)
}

fn language_definition_hash(
    toml: &LanguagesToml,
    wasm_name: &str,
    languages: &PackagedLanguages,
) -> Result<String> {
    use sha2::{Digest, Sha256};

    let revisions = toml
        .parsers
        .iter()
        .filter_map(|(id, info)| {
            let default_name = format!("tree-sitter-{id}");
            (info.wasm_name.as_deref().unwrap_or(&default_name) == wasm_name)
                .then_some(info.rev.as_deref().unwrap_or(""))
        })
        .collect::<HashSet<_>>();
    if revisions.len() != 1 {
        bail!("WASM parser '{wasm_name}' must have one shared parser revision");
    }

    let mut digest = Sha256::new();
    hash_definition_field(&mut digest, b"lumis-language-package-v3");
    hash_definition_field(&mut digest, wasm_name.as_bytes());
    hash_definition_field(
        &mut digest,
        revisions.into_iter().next().unwrap_or_default().as_bytes(),
    );
    for (id, language) in languages {
        hash_definition_field(&mut digest, id.as_bytes());
        let mut aliases = language.aliases.clone();
        aliases.sort();
        for alias in aliases {
            hash_definition_field(&mut digest, alias.as_bytes());
        }
        hash_definition_field(&mut digest, language.highlights.as_bytes());
        hash_definition_field(&mut digest, language.injections.as_bytes());
        hash_definition_field(&mut digest, language.locals.as_bytes());
        hash_definition_field(&mut digest, language.brackets.as_bytes());
        // Most languages have none, and keep the hash they were published under.
        if !language.outline.is_empty() {
            hash_definition_field(&mut digest, b"outline");
            hash_definition_field(&mut digest, language.outline.as_bytes());
        }

        // Preserve published hashes for parsers that still use generation.
        if toml.parsers.get(id).and_then(|info| info.generate) == Some(false) {
            hash_definition_field(&mut digest, b"generate=false");
        }
        if toml.parsers.get(id).is_some_and(|info| info.split_lexer) {
            hash_definition_field(&mut digest, b"split_lexer=true");
        }
        if toml.parsers.get(id).is_some_and(|info| info.compact_tables) {
            hash_definition_field(&mut digest, b"compact_tables=true");
        }

        // A required grammar is a dependency of the package, by the package
        // that ships it, so changing either is a new package. Only hashed when
        // there is one, so every package that requires nothing keeps the hash
        // it was published under.
        let requires = toml
            .parsers
            .get(id)
            .map(|info| info.requires.as_slice())
            .unwrap_or_default();
        if !requires.is_empty() {
            hash_definition_field(&mut digest, b"requires");
            for required in requires {
                hash_definition_field(&mut digest, required.as_bytes());
                hash_definition_field(
                    &mut digest,
                    required_package(toml, id, required)?.as_bytes(),
                );
            }
        }
    }
    Ok(lower_hex(&digest.finalize()))
}

fn hash_definition_field(digest: &mut sha2::Sha256, value: &[u8]) {
    use sha2::Digest;

    digest.update((value.len() as u64).to_be_bytes());
    digest.update(value);
}

fn wasm_grammar_name(wasm: &[u8]) -> Result<String> {
    lumis_wasm_runtime::grammar_name(wasm)
        .context("WASM parser must export exactly one tree_sitter_* language symbol")
}

fn sha256_hex(bytes: &[u8]) -> String {
    lumis_wasm_runtime::sha256_hex(bytes)
}

fn lower_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";

    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        output.push(HEX[(byte >> 4) as usize] as char);
        output.push(HEX[(byte & 0x0f) as usize] as char);
    }
    output
}

fn wasm_meta(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;

    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);

    println!("wasm_name={wasm_name}");
    println!("hex_app={}", hex_app_name(wasm_name));
    Ok(())
}

const PARSER_SIZES_PATH: &str = "parser-sizes.json";

/// Downloading a parser is mostly transfer rather than round trip, so this is
/// lower than the packument concurrency: 113 parsers are about 160 MB.
const PARSER_DOWNLOAD_CONCURRENCY: usize = 8;

/// What one published parser costs a user, at each of the three points it
/// matters.
///
/// Three different numbers that get conflated. `download` is what npm or Hex
/// transfers, `wasm` is what unpacking leaves on disk, and `memory` is what
/// loading reserves in the Tree-sitter WASM store — the only one bounded by the
/// 128 MB every language in a process shares.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct ParserSizes {
    version: String,
    download: u64,
    wasm: u64,
    memory: u64,
}

/// The checked-in measurements, keyed by parser WASM name.
///
/// `gen-languages-md` runs from a checkout with no network and no emscripten, so
/// the numbers cannot be measured where they are rendered. They are measured off
/// the published packages here and committed, the same way the catalog and the
/// query files are.
#[derive(Debug, serde::Serialize, serde::Deserialize)]
struct ParserSizesFile {
    #[serde(rename = "$comment")]
    comment: Vec<String>,
    series: String,
    parsers: BTreeMap<String, ParserSizes>,
}

fn parser_sizes_comment() -> Vec<String> {
    [
        "Measured from the published parser packages by `mise run wasm-sizes`.",
        "Do not edit.",
        "",
        "`download` is the gzipped npm tarball, `wasm` is the parser file it",
        "unpacks to, and `memory` is what that parser reserves in a Tree-sitter",
        "WASM store, read from its `dylink.0` section. Every language a process",
        "loads shares one 128 MB store and none of it is reclaimed, so `memory`",
        "is the number a preload list has to stay under. It is neither of the",
        "other two.",
        "",
        "`gen-languages-md` renders these into LANGUAGES.md and the docs table.",
        "Refresh after parsers are republished. A published version is immutable,",
        "so the refresh downloads only the parsers whose version moved, and a",
        "parser missing here renders as an em dash rather than failing the",
        "generator.",
    ]
    .iter()
    .map(|line| (*line).to_string())
    .collect()
}

/// The measurements on disk, or `None` when none have been taken.
///
/// Absent is not the same as unreadable, and only the first may answer "nothing
/// measured yet". Treating a permission error or invalid UTF-8 as an empty file
/// would let a filtered `wasm-sizes` run write back only the parser it measured,
/// silently dropping every other measurement in the file it could not read.
fn read_parser_sizes() -> Result<Option<ParserSizesFile>> {
    let text = match fs::read_to_string(PARSER_SIZES_PATH) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(error).with_context(|| format!("failed to read {PARSER_SIZES_PATH}"))
        }
    };
    let file = serde_json::from_str(&text)
        .with_context(|| format!("failed to parse {PARSER_SIZES_PATH}"))?;
    Ok(Some(file))
}

/// The measurements that describe `series`, and nothing from another one.
///
/// A series move republishes every parser, so measurements taken in the
/// previous one describe packages nobody resolves any more. Rendering them
/// under the new series would be worse than rendering nothing.
fn parser_sizes_for(series: &str) -> Result<BTreeMap<String, ParserSizes>> {
    Ok(measurements_for(series, read_parser_sizes()?))
}

fn measurements_for(series: &str, file: Option<ParserSizesFile>) -> BTreeMap<String, ParserSizes> {
    file.filter(|file| file.series == series)
        .map(|file| file.parsers)
        .unwrap_or_default()
}

/// One parser to download, and the published release to download it from.
struct MeasureTarget {
    wasm_name: String,
    package: String,
    version: String,
    tarball: String,
}

/// The measurements a run may keep, or an error if keeping them would mislead.
///
/// A series move republishes the whole catalog, so measurements from the
/// previous one are all stale at once. Dropping them on a full sweep is right —
/// every parser is about to be remeasured anyway — but doing it under a filter
/// would write one fresh parser and quietly discard the rest, so that
/// combination asks for the full sweep instead.
fn measurements_to_keep(series: &str, filter: &str) -> Result<BTreeMap<String, ParserSizes>> {
    match read_parser_sizes()? {
        Some(file) if file.series == series => Ok(file.parsers),
        Some(file) => {
            ensure!(
                filter.is_empty(),
                "{PARSER_SIZES_PATH} was measured for Tree-sitter {}, but mise.toml now pins \
                 {series}. Every parser republishes on a series move, so remeasure them all: \
                 `mise run wasm-sizes`",
                file.series
            );
            Ok(BTreeMap::new())
        }
        None => Ok(BTreeMap::new()),
    }
}

/// The npm package of every parser `filter` selects, keyed by WASM name.
fn parser_packages(toml: &LanguagesToml, filter: &str) -> Result<BTreeMap<String, String>> {
    let mut wanted = BTreeMap::new();
    for (parser_name, info) in &toml.parsers {
        if !filter.is_empty() && filter != parser_name {
            continue;
        }
        let default_wasm_name = format!("tree-sitter-{parser_name}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
        wanted.insert(
            wasm_name.to_string(),
            format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name)),
        );
    }
    ensure!(
        !wanted.is_empty(),
        "no parser in languages.toml matches '{filter}'"
    );
    Ok(wanted)
}

/// What still has to be downloaded, and how many parsers were already current.
fn plan_measurements(
    wanted: &BTreeMap<String, String>,
    series: &str,
    known: &BTreeMap<String, ParserSizes>,
    force: bool,
) -> Result<(Vec<MeasureTarget>, usize)> {
    let packages: Vec<String> = wanted.values().cloned().collect();
    let packuments = fetch_packuments(&packages);

    let mut targets = Vec::new();
    let mut current = 0;
    for ((wasm_name, package), packument) in wanted.keys().zip(&packages).zip(packuments) {
        let packument =
            packument?.with_context(|| format!("{package} is not published on npm yet"))?;
        let (version, tarball) = highest_published_in_series(&packument, series)
            .with_context(|| format!("{package} has no {series}.x release on npm"))?;
        if !force && measurement_is_current(known.get(wasm_name), &version) {
            current += 1;
            continue;
        }
        targets.push(MeasureTarget {
            wasm_name: wasm_name.clone(),
            package: package.clone(),
            version,
            tarball,
        });
    }
    Ok((targets, current))
}

/// Download each target and read the three numbers off it, in input order.
fn measure_parsers(targets: &[MeasureTarget]) -> Vec<Result<ParserSizes>> {
    let agent = parser_download_agent();

    parallel_results(PARSER_DOWNLOAD_CONCURRENCY, targets, |target| {
        let MeasureTarget {
            wasm_name,
            package,
            version,
            tarball,
        } = target;
        let download = download_bytes(&agent, tarball)
            .with_context(|| format!("failed to download the {package} tarball"))?;
        let parser_url =
            format!("https://cdn.jsdelivr.net/npm/{package}@{version}/{wasm_name}.wasm");
        let wasm = download_bytes(&agent, &parser_url)
            .with_context(|| format!("failed to download {wasm_name}.wasm"))?;
        let memory = lumis_wasm_runtime::parser_memory_size(&wasm)
            .with_context(|| format!("{wasm_name}.wasm is not a whole parser module"))?;
        println!("-> {wasm_name} {version}");
        Ok(ParserSizes {
            version: version.clone(),
            download: download.len() as u64,
            wasm: wasm.len() as u64,
            memory: u64::from(memory),
        })
    })
}

/// Measure every published parser and rewrite `parser-sizes.json`.
///
/// Downloads only what it has not already measured. A published version is
/// immutable, so a parser whose recorded version is still the newest one cannot
/// have changed, and an unfiltered run after a single parser release costs that
/// one parser rather than the 160 MB catalog. `force` re-downloads regardless,
/// for a file written by an older format.
fn wasm_sizes(filter: &str, force: bool) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let known = measurements_to_keep(&series, filter)?;
    let wanted = parser_packages(&read_languages_toml()?, filter)?;
    let (targets, current) = plan_measurements(&wanted, &series, &known, force)?;

    if targets.is_empty() {
        println!("{current} parser(s) already measured at their published version; nothing to do");
        return Ok(());
    }

    let measured = measure_parsers(&targets);

    let mut parsers = known;
    for (target, sizes) in targets.iter().zip(measured) {
        parsers.insert(target.wasm_name.clone(), sizes?);
    }

    let file = ParserSizesFile {
        comment: parser_sizes_comment(),
        series,
        parsers,
    };
    fs::write(
        PARSER_SIZES_PATH,
        format!("{}\n", serde_json::to_string_pretty(&file)?),
    )?;
    println!(
        "Measured {} parser(s) into {PARSER_SIZES_PATH}, {current} already current",
        targets.len()
    );
    Ok(())
}

/// A parser tarball is up to 23 MB, which the registry timeout is too short for.
const PARSER_DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(300);

fn parser_download_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(PARSER_DOWNLOAD_TIMEOUT))
        .build()
        .into()
}

/// Whether a recorded measurement still describes what is published.
///
/// An npm version is immutable, so the same version is the same bytes and the
/// same numbers. This is what keeps an unfiltered refresh from re-downloading
/// the catalog to learn what it already knows.
fn measurement_is_current(known: Option<&ParserSizes>, published: &str) -> bool {
    known.is_some_and(|had| had.version == published)
}

/// The newest `series.x` release on npm, with the tarball npm would fetch for it.
fn highest_published_in_series(packument: &Value, series: &str) -> Option<(String, String)> {
    let versions = packument.get("versions").and_then(Value::as_object)?;
    versions
        .iter()
        .filter_map(|(version, manifest)| {
            let patch = patch_of(version, series)?;
            let tarball = manifest.get("dist")?.get("tarball")?.as_str()?;
            Some((patch, version.clone(), tarball.to_string()))
        })
        .max_by_key(|(patch, ..)| *patch)
        .map(|(_, version, tarball)| (version, tarball))
}

fn download_bytes(agent: &ureq::Agent, url: &str) -> Result<Vec<u8>> {
    download_at_most(agent, url, u64::MAX)
}

/// The body at `url`, failing on one larger than `limit` bytes.
fn download_at_most(agent: &ureq::Agent, url: &str, limit: u64) -> Result<Vec<u8>> {
    let mut last_error = None;
    for attempt in 0..REGISTRY_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(Duration::from_millis(250 * u64::from(attempt)));
        }
        let read = agent
            .get(url)
            .call()
            .and_then(|mut response| response.body_mut().with_config().limit(limit).read_to_vec());
        match read {
            Ok(body) => return Ok(body),
            Err(err) => last_error = Some(err),
        }
    }
    Err(last_error.expect("a failed attempt records its error"))
        .with_context(|| format!("GET {url}"))
}

/// Run `work` over `items` on up to `concurrency` threads, in input order.
fn parallel_results<Item, Output, Work>(
    concurrency: usize,
    items: &[Item],
    work: Work,
) -> Vec<Result<Output>>
where
    Item: Sync,
    Output: Send,
    Work: Fn(&Item) -> Result<Output> + Sync,
{
    let next = AtomicUsize::new(0);
    let mut done: Vec<(usize, Result<Output>)> = thread::scope(|scope| {
        let workers: Vec<_> = (0..concurrency.clamp(1, items.len().max(1)))
            .map(|_| {
                scope.spawn(|| {
                    let mut mine = Vec::new();
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(index) else {
                            return mine;
                        };
                        mine.push((index, work(item)));
                    }
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| worker.join().expect("download worker panicked"))
            .collect()
    });
    done.sort_by_key(|(index, _)| *index);
    done.into_iter().map(|(_, result)| result).collect()
}

fn wasm_packages() -> Result<()> {
    let toml = read_languages_toml()?;
    let mut packages = BTreeSet::new();
    for (id, info) in &toml.parsers {
        let default_wasm_name = format!("tree-sitter-{id}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
        packages.insert(format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name)));
    }
    // Bundles publish from `wasm-release.yml` too. This list is what
    // `mise run npm-trust` walks, and npm keeps the trusted publisher on the
    // package record: a bundle missing here keeps whichever workflow it was
    // last pointed at, and OIDC publishing from the other one answers 404.
    for bundle in toml.bundles.keys() {
        packages.insert(format!("@lumis-sh/wasm-bundle-{bundle}"));
    }
    packages.insert(queries_package::NPM_PACKAGE.to_string());
    for package in packages {
        println!("{package}");
    }
    Ok(())
}

/// The first `@lumis-sh/lumis` that reads the entry `PACKAGE_FORMAT_VERSION` 4
/// generates. Parser packages name it as an optional peer, so a package manager
/// flags an older Lumis at install rather than a browser failing at run time.
/// The `workerd` and `edge-light` entries of format 5 need a newer one, but only
/// on hosts where no earlier Lumis ran at all.
const LUMIS_READS_PACKAGE_FORMAT: &str = ">=0.9.0";

/// A parser package's JavaScript entry, its declarations, and what else it
/// needs to say about them.
struct PackageEntry {
    js: String,
    /// The entry for Cloudflare Workers, which compile no WebAssembly at run
    /// time and so take the parser as an imported module.
    workerd_js: String,
    /// The entry for Vercel's Edge runtime, which imports a module as `x.wasm?module`.
    edge_js: String,
    /// The language package, which both entries import.
    language_package_js: String,
    dts: String,
    /// Packages of the grammars a language here requires, by version range.
    dependencies: BTreeMap<String, String>,
    /// How the README imports this package's languages.
    import_line: String,
    /// The name the README passes to `createHighlighter`.
    first_language: String,
}

/// The packages holding the grammars this package's languages require, by
/// version range, and which package each required language comes from.
/// The npm package that ships `required`, a grammar `id` requires.
fn required_package(toml: &LanguagesToml, id: &str, required: &str) -> Result<String> {
    let info = toml.parsers.get(required).with_context(|| {
        format!("{id} requires {required}, which languages.toml does not define")
    })?;
    let wasm_name = info
        .wasm_name
        .clone()
        .unwrap_or_else(|| format!("tree-sitter-{required}"));
    Ok(format!(
        "@lumis-sh/wasm-{}",
        wasm_package_suffix(&wasm_name)
    ))
}

fn required_packages(
    toml: &LanguagesToml,
    package_name: &str,
    languages: &PackagedLanguages,
    ts_cli_minor: &str,
) -> Result<(BTreeMap<String, String>, BTreeMap<String, String>)> {
    let mut dependencies = BTreeMap::new();
    let mut required_ids = BTreeMap::new();
    for id in languages.keys() {
        for required in toml
            .parsers
            .get(id)
            .map(|info| info.requires.as_slice())
            .unwrap_or_default()
        {
            let required_package = required_package(toml, id, required)?;
            if required_package == package_name {
                bail!("{id} requires {required}, which ships in the same package");
            }
            dependencies.insert(required_package.clone(), format!("^{ts_cli_minor}.0"));
            required_ids.insert(required.clone(), required_package);
        }
    }
    Ok((dependencies, required_ids))
}

/// One language as a named export: the object `createHighlighter` takes.
fn language_export(
    js: &mut String,
    toml: &LanguagesToml,
    package: &LanguagePackage,
    id: &str,
    aliases: &[String],
) -> Result<()> {
    use std::fmt::Write as _;

    let requires = toml
        .parsers
        .get(id)
        .map(|info| info.requires.clone())
        .unwrap_or_default();
    writeln!(js, "\nexport const {id} = {{")?;
    writeln!(js, "  id: {},", serde_json::to_string(id)?)?;
    writeln!(js, "  aliases: {},", serde_json::to_string(aliases)?)?;
    writeln!(
        js,
        "  packageName: {},",
        serde_json::to_string(&package.package_name)?
    )?;
    writeln!(js, "  wasm,")?;
    writeln!(js, "  languagePackage,")?;
    writeln!(js, "  queries: {id}Queries,")?;
    if !requires.is_empty() {
        writeln!(js, "  requires: [{}],", requires.join(", "))?;
    }
    writeln!(js, "}}")?;
    Ok(())
}

/// The default export, the one language named after the package or its only
/// one, and the languages exported by name alone.
fn split_default(wasm_name: &str, ids: &[String]) -> (Option<String>, Vec<String>) {
    let suffix = wasm_package_suffix(wasm_name);
    let default = if ids.len() == 1 {
        Some(ids[0].clone())
    } else {
        ids.iter().find(|id| id.as_str() == suffix).cloned()
    };
    let named = ids
        .iter()
        .filter(|id| Some(*id) != default.as_ref())
        .cloned()
        .collect();
    (default, named)
}

/// How the README imports this package's languages.
fn readme_import_line(package_name: &str, default: Option<&str>, named: &[String]) -> String {
    let package_name = format!("'{package_name}'");
    match (default, named.is_empty()) {
        (Some(default), true) => format!("import {default} from {package_name}"),
        (Some(default), false) => format!(
            "import {default}, {{ {} }} from {package_name}",
            named.join(", ")
        ),
        (None, _) => format!("import {{ {} }} from {package_name}", named.join(", ")),
    }
}

/// One import per language of `package`: its entry in the queries package,
/// which [`language_export`] names as the language's `queries`.
fn queries_imports(package: &LanguagePackage) -> Result<String> {
    use std::fmt::Write as _;

    let mut imports = String::new();
    for id in package.languages.keys() {
        writeln!(
            imports,
            "import {id}Queries from {}",
            serde_json::to_string(&format!("{}/{id}", queries_package::NPM_PACKAGE))?
        )?;
    }
    Ok(imports)
}

/// Every language in the package as a named export, and as the default the one
/// the package is named after, or its only one. `@lumis-sh/wasm-cmake` default
/// exports `cmake`; `@lumis-sh/wasm-embedded-template`, holding `ejs` and `erb`,
/// has no default.
///
/// The language package is written after rendering: query text can hold
/// anything, and a template placeholder check has no business reading it.
fn package_entry(
    toml: &LanguagesToml,
    wasm_name: &str,
    package: &LanguagePackage,
    published: &PublishedLanguagePackage,
    ts_cli_minor: &str,
    queries_version: &str,
) -> Result<PackageEntry> {
    use std::fmt::Write as _;

    let (mut dependencies, required_ids) = required_packages(
        toml,
        &package.package_name,
        &package.languages,
        ts_cli_minor,
    )?;
    dependencies.insert(
        queries_package::NPM_PACKAGE.to_string(),
        format!("^{queries_version}"),
    );
    let mut imports = queries_imports(package)?;
    for (required, required_package) in &required_ids {
        writeln!(
            imports,
            "import {{ {required} }} from {}",
            serde_json::to_string(required_package)?
        )?;
    }
    imports.push_str("import { languagePackage } from './language-package.js'\n\n");
    let language_package_js = format!(
        "export const languagePackage = {}\n",
        serde_json::to_string_pretty(published)?
    );

    let mut js = String::from("\nexport { languagePackage }\n");
    let mut dts = fs::read_to_string("templates/wasm/index.d.ts.template")?;
    for (id, language) in &package.languages {
        language_export(&mut js, toml, package, id, &language.aliases)?;
        writeln!(dts, "export declare const {id}: Language")?;
    }

    let ids = package.languages.keys().cloned().collect::<Vec<_>>();
    let (default, named) = split_default(wasm_name, &ids);
    if let Some(default) = &default {
        writeln!(js, "\nexport default {default}")?;
        writeln!(dts, "export {{ {default} as default }}")?;
    }

    let entry = |template: &str| -> Result<String> {
        let wasm = render_template(template, &[("wasm_name", wasm_name)])?;
        Ok(format!("{imports}{wasm}{js}"))
    };
    Ok(PackageEntry {
        js: entry("templates/wasm/index.js.template")?,
        workerd_js: entry("templates/wasm/index.workerd.js.template")?,
        edge_js: entry("templates/wasm/index.edge.js.template")?,
        language_package_js,
        dts,
        dependencies,
        import_line: readme_import_line(&package.package_name, default.as_deref(), &named),
        first_language: default.unwrap_or_else(|| ids[0].clone()),
    })
}

/// Bumped when a package's contents change in a way its definition hash does
/// not see, so every parser is published to npm again. 4: the JavaScript entry
/// exports the language with its language package, so importing it is enough
/// anywhere. 5: `workerd` and `edge-light` entries import the parser as a
/// module, for Cloudflare Workers and Vercel's Edge runtime. 6: each language
/// carries the entry its package imports from `@lumis-sh/queries`, so a bundler
/// or a CDN ships the queries that package has when the page is built.
///
/// A bump republishes the `.wasm` bytes npm already has: a parser whose
/// definition is on npm is staged from that version's parser (`from_npm` in
/// the plan), not compiled. So a bump does not deliver a compiler change, a
/// new tree-sitter CLI or WASI SDK.
///
/// Hex does not see it: Hex is current while its newest release ships the
/// definition. A compiler change, or a format change that reaches the Hex
/// package, needs a new definition, which raising the
/// `lumis-language-package-v3` tag in `language_definition_hash` gives every
/// parser on both registries.
const PACKAGE_FORMAT_VERSION: u32 = 6;

const REGISTRY_CONCURRENCY: usize = 16;

const REGISTRY_ATTEMPTS: u32 = 3;

const REGISTRY_TIMEOUT: Duration = Duration::from_secs(30);

/// The `major.minor` series published packages are versioned within.
///
/// Read from the `mise.toml` pin rather than the installed CLI, so this answers
/// the same question on a machine that has no tree-sitter installed. A pin that
/// is not a version — `latest`, which `mise use tree-sitter@latest` writes —
/// is rejected, because it silently produced package versions like `latest.1`.
fn supported_tree_sitter_series() -> Result<String> {
    let mise: toml::Value =
        toml::from_str(&fs::read_to_string("mise.toml").context("could not read mise.toml")?)?;
    let pin = mise
        .get("tools")
        .and_then(|tools| tools.get("tree-sitter"))
        .context("mise.toml does not pin tree-sitter")?;
    let pin = pin
        .as_str()
        .context("mise.toml's tree-sitter pin must be a version string such as \"0.26\"")?;
    tree_sitter_series(pin)
}

fn tree_sitter_series(pin: &str) -> Result<String> {
    let version = lenient_semver::parse(pin).map_err(|error| {
        anyhow::anyhow!(
            "mise.toml pins tree-sitter = {pin:?}; it must be a version such as \"0.26\" so the \
             published package series can be derived from it: {error}"
        )
    })?;
    Ok(format!("{}.{}", version.major, version.minor))
}

/// The full packument carries every version's `package.json`, so one request
/// answers what `npm view` needs one call per version to answer.
///
/// Unlike `npm view`, this reads npmjs.org rather than whatever registry npm is
/// configured for. Both release workflows pin that host explicitly and every
/// `@lumis-sh/wasm-*` package is public, so a mirror or private registry is out
/// of scope here.
fn fetch_packument(agent: &ureq::Agent, pkg: &str) -> Result<Option<Value>> {
    let url = format!("https://registry.npmjs.org/{pkg}");
    let mut last_error = None;

    for attempt in 0..REGISTRY_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(Duration::from_millis(250 * u64::from(attempt)));
        }
        // `call` returns once the headers arrive, so a reset or truncated body
        // surfaces from the read and is just as transient as a failed connect.
        let read = agent
            .get(&url)
            .call()
            .and_then(|mut response| response.body_mut().read_to_string());
        match read {
            Ok(body) => {
                let packument = serde_json::from_str(&body)
                    .with_context(|| format!("invalid packument for {pkg}"))?;
                return Ok(Some(packument));
            }
            Err(ureq::Error::StatusCode(404)) => return Ok(None),
            Err(err) => last_error = Some(err),
        }
    }

    Err(last_error.expect("a failed attempt records its error"))
        .with_context(|| format!("failed to query {pkg} on the npm registry"))
}

/// Results come back in the order the packages were given.
fn fetch_packuments(packages: &[String]) -> Vec<Result<Option<Value>>> {
    fetch_each(packages, |agent, pkg| fetch_packument(agent, pkg))
}

fn registry_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(REGISTRY_TIMEOUT))
        .build()
        .into()
}

/// Each request is almost entirely round trip, so the whole catalog is worth
/// fetching at once. Results come back in the order the items were given.
fn fetch_each<T: Sync, R: Send>(
    items: &[T],
    fetch: impl Fn(&ureq::Agent, &T) -> R + Sync,
) -> Vec<R> {
    let agent = registry_agent();
    let next = AtomicUsize::new(0);
    let mut fetched: Vec<(usize, R)> = thread::scope(|scope| {
        let workers: Vec<_> = (0..REGISTRY_CONCURRENCY.min(items.len()))
            .map(|_| {
                scope.spawn(|| {
                    let mut done = Vec::new();
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(index) else {
                            return done;
                        };
                        done.push((index, fetch(&agent, item)));
                    }
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| worker.join().expect("registry worker panicked"))
            .collect()
    });
    fetched.sort_by_key(|(index, _)| *index);
    fetched.into_iter().map(|(_, result)| result).collect()
}

/// Whether some published version in the current series already carries this
/// exact language definition.
fn published_for_definition(packument: &Value, expected: &str, series: &str) -> bool {
    let Some(versions) = packument.get("versions").and_then(Value::as_object) else {
        return false;
    };
    let prefix = format!("{series}.");
    versions.iter().any(|(version, manifest)| {
        version.starts_with(&prefix)
            && manifest
                .get("lumis")
                .is_some_and(|meta| definition_matches(meta, expected, series))
    })
}

/// Packages published before the v3 format carry no `definitionHash`, so they
/// never match and are always rebuilt.
fn definition_matches(meta: &Value, expected: &str, series: &str) -> bool {
    meta.get("definitionHash").and_then(Value::as_str) == Some(expected)
        && meta.get("treeSitter").and_then(Value::as_str) == Some(series)
        && meta.get("formatVersion").and_then(Value::as_u64) == Some(PACKAGE_FORMAT_VERSION.into())
}

/// What `wasm-release-plan` prints.
#[derive(Debug, serde::Serialize)]
struct ReleasePlan {
    parsers: Vec<ReleasePlanEntry>,
    /// Each npm package and version that [`ReleaseCandidate::awaits_queries`]
    /// holds back.
    awaiting_queries: Vec<String>,
}

/// What a parser resolves to, and where it is missing.
#[derive(Debug, serde::Serialize)]
struct ReleasePlanEntry {
    wasm_name: String,
    npm_package: String,
    hex_package: String,
    version: String,
    npm: bool,
    hex: bool,
    /// Hex already publishes this version, so npm is staged from its parser:
    /// a rebuild need not reproduce it.
    from_hex: bool,
    /// The npm version that already publishes this parser, queries and
    /// languages under another package format. npm is staged from that
    /// version's parser, for the same reason.
    from_npm: Option<String>,
}

/// Plan a release for every parser matching `filter`.
///
/// The version comes from the definition, not from a counter. A definition
/// already published keeps the version it was published under, so a registry
/// that is behind receives that exact version rather than a fresh one — which
/// is what stops "publish the missing half" from turning into "release a new
/// version of something that did not change". Only a definition nothing has
/// seen takes the next patch, and that is computed from both registries so
/// neither can hand out a version the other already used.
///
/// # Errors
/// Fails when the catalog cannot be read or a registry cannot be reached.
fn wasm_release_plan(filter: &str) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let toml = read_languages_toml()?;
    let queries = fetch_packument(&registry_agent(), queries_package::NPM_PACKAGE)?;
    let candidates = release_candidates(&toml, filter, |languages| {
        queries_package::ships(queries.as_ref(), &series, languages)
    })?;

    let npm_packages: Vec<String> = candidates
        .iter()
        .map(|candidate| candidate.npm_package.clone())
        .collect();
    let packuments = fetch_packuments(&npm_packages);
    let registry = hex_registry()?;
    let hex_releases = fetch_hex_releases(&candidates, &registry, &series);
    let candidates = with_other_queries(&toml, candidates, &packuments, &hex_releases, &series)?;
    let hex_definitions = hex_releases
        .into_iter()
        .map(|release| Ok(release?.and_then(|release| release.definition_hash)))
        .collect();

    let plan = plan_parsers(candidates, packuments, hex_definitions, &registry, &series)?;

    println!("{}", serde_json::to_string(&plan)?);
    Ok(())
}

/// The parsers a filter names, empty when it names none.
fn filter_parsers(filter: &str) -> HashSet<&str> {
    filter
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect()
}

/// A parser the plan considers, and what decides where it stands.
struct ReleaseCandidate {
    wasm_name: String,
    npm_package: String,
    /// Its `definitionHash`: the parser, queries and languages it ships, and
    /// the grammars they require.
    definition: String,
    /// The `definitionHash` of each published release that [`ships_parser`]
    /// says holds this parser with other queries: the newest on npm and the
    /// newest on Hex. A registry whose release carries one is current, so a
    /// query change alone publishes no parser. The queries package carries it.
    with_other_queries: Vec<String>,
    /// No `@lumis-sh/queries` release ships every language this parser's npm
    /// package loads: its own, whose files it imports, and the ones they
    /// require, which it imports by name from their packages. Until a release
    /// has them all the package cannot be installed or its import fails, so
    /// the parser is not published. Hex waits with npm: a parser job stages
    /// Hex from the package npm gets, or from the one npm has.
    awaits_queries: bool,
}

/// `ids` and every language they require, however deep: the languages an npm
/// parser package that ships `ids` loads.
fn with_required<'a>(
    toml: &LanguagesToml,
    ids: impl IntoIterator<Item = &'a String>,
) -> BTreeSet<String> {
    let mut languages = BTreeSet::new();
    let mut pending: Vec<&String> = ids.into_iter().collect();
    while let Some(id) = pending.pop() {
        if languages.insert(id.clone()) {
            pending.extend(
                toml.parsers
                    .get(id)
                    .into_iter()
                    .flat_map(|info| &info.requires),
            );
        }
    }
    languages
}

/// Every parser matching `filter`, with the npm package and definition hash
/// that decide where it stands. `queries_ship` says whether a
/// `@lumis-sh/queries` release ships every language a parser's package loads.
fn release_candidates(
    toml: &LanguagesToml,
    filter: &str,
    queries_ship: impl Fn(&BTreeSet<String>) -> bool,
) -> Result<Vec<ReleaseCandidate>> {
    let wanted = filter_parsers(filter);

    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    for (id, info) in &toml.parsers {
        let default_name = format!("tree-sitter-{id}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_name);
        if !wanted.is_empty() && !wanted.contains(id.as_str()) && !wanted.contains(wasm_name) {
            continue;
        }
        if !seen.insert(wasm_name.to_string()) {
            continue;
        }

        let languages = packaged_languages(toml, wasm_name)?;
        candidates.push(ReleaseCandidate {
            wasm_name: wasm_name.to_string(),
            definition: language_definition_hash(toml, wasm_name, &languages)?,
            with_other_queries: Vec::new(),
            awaits_queries: !queries_ship(&with_required(toml, languages.keys())),
            npm_package: format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name)),
        });
    }
    Ok(candidates)
}

/// What a published parser package says of itself in its `lumis.json`: the
/// `definitionHash` it was published under, and the languages it ships with
/// their queries.
#[derive(Debug, Default)]
struct PublishedDefinition {
    /// `None` for a package staged before packages carried one.
    definition_hash: Option<String>,
    languages: PackagedLanguages,
}

/// Read a published `lumis.json`. Languages this checkout cannot read are
/// another format's, and count as none: such a package is no release of a
/// parser here.
fn published_definition(manifest: &[u8]) -> Result<PublishedDefinition> {
    let manifest: Value = serde_json::from_slice(manifest).context("invalid lumis.json")?;
    Ok(PublishedDefinition {
        definition_hash: manifest
            .get("definitionHash")
            .and_then(Value::as_str)
            .map(str::to_string),
        languages: manifest
            .get("languages")
            .and_then(|languages| serde_json::from_value(languages.clone()).ok())
            .unwrap_or_default(),
    })
}

/// The `definitionHash` this checkout gives a parser when its queries are the
/// ones `shipped` holds. It covers everything a definition does but the query
/// text: the grammar revision, the languages and their aliases, the grammars
/// they require and how the parser is built. `None` when `shipped` lacks one
/// of the parser's languages.
fn definition_with_queries(
    toml: &LanguagesToml,
    wasm_name: &str,
    shipped: &PackagedLanguages,
) -> Result<Option<String>> {
    let mut languages = BTreeMap::new();
    for (id, info) in &toml.parsers {
        let default_name = format!("tree-sitter-{id}");
        if info.wasm_name.as_deref().unwrap_or(&default_name) != wasm_name {
            continue;
        }
        let Some(shipped) = shipped.get(id) else {
            return Ok(None);
        };
        languages.insert(
            id.clone(),
            PackagedLanguage {
                aliases: info.aliases.clone(),
                ..shipped.clone()
            },
        );
    }
    language_definition_hash(toml, wasm_name, &languages).map(Some)
}

/// Whether a published package holds this checkout's parser, whatever its
/// queries say: the hash it was published under is the one this checkout
/// computes from the package's own queries. A package that ships a language
/// this checkout dropped fails too, since its hash covers that language.
fn ships_parser(
    toml: &LanguagesToml,
    wasm_name: &str,
    published: &PublishedDefinition,
) -> Result<bool> {
    let Some(hash) = &published.definition_hash else {
        return Ok(false);
    };
    Ok(definition_with_queries(toml, wasm_name, &published.languages)?.as_ref() == Some(hash))
}

/// Give each candidate the definitions its newest npm and Hex releases carry
/// when they hold its parser with other queries.
///
/// Hex's release is already read. npm's packument has the hash alone, so the
/// release's tarball is read too, unless Hex's release settled that hash.
fn with_other_queries(
    toml: &LanguagesToml,
    candidates: Vec<ReleaseCandidate>,
    packuments: &[Result<Option<Value>>],
    hex_releases: &[Result<Option<PublishedDefinition>>],
    series: &str,
) -> Result<Vec<ReleaseCandidate>> {
    let downloads = parser_download_agent();
    let published: Vec<_> = candidates
        .iter()
        .zip(packuments)
        .zip(hex_releases)
        .collect();
    let found = fetch_each(&published, |_, ((candidate, packument), hex_release)| {
        let mut definitions = Vec::new();
        if let Ok(Some(release)) = hex_release {
            if ships_parser(toml, &candidate.wasm_name, release)? {
                definitions.extend(release.definition_hash.clone());
            }
        }
        if let Ok(Some(packument)) = packument {
            let npm = NpmRelease::newest(packument, series)
                .filter(|npm| npm.definition != candidate.definition)
                .filter(|npm| !definitions.iter().any(|known| known == npm.definition));
            if let Some(npm) = npm {
                if ships_parser(toml, &candidate.wasm_name, &npm.published(&downloads)?)? {
                    definitions.push(npm.definition.to_string());
                }
            }
        }
        definitions.retain(|definition| *definition != candidate.definition);
        Ok(definitions)
    });
    candidates
        .into_iter()
        .zip(found)
        .map(|(candidate, definitions): (_, Result<Vec<String>>)| {
            Ok(ReleaseCandidate {
                with_other_queries: definitions?,
                ..candidate
            })
        })
        .collect()
}

/// The newest release of a parser package on npm, as its packument lists it.
struct NpmRelease<'a> {
    version: String,
    definition: &'a str,
    dist: &'a Value,
}

impl<'a> NpmRelease<'a> {
    /// `None` when npm has no release in `series`, or its newest one was
    /// staged before packages carried a `definitionHash`.
    fn newest(packument: &'a Value, series: &str) -> Option<Self> {
        let version = newest_version(packument, series, |_| true)?;
        let release = packument.get("versions")?.get(&version)?;
        Some(Self {
            definition: release.pointer("/lumis/definitionHash")?.as_str()?,
            dist: release.get("dist")?,
            version,
        })
    }

    /// What the release's tarball holds, downloaded from the address the
    /// packument names.
    fn published(&self, downloads: &ureq::Agent) -> Result<PublishedDefinition> {
        let url = self
            .dist
            .get("tarball")
            .and_then(Value::as_str)
            .with_context(|| format!("npm names no tarball for {}", self.version))?;
        self.definition_in(&download_at_most(downloads, url, NPM_PARSER_LIMIT)?)
    }

    /// The languages in `tarball`, once it is the tarball the registry
    /// recorded, under the hash the packument lists: that hash is the one a
    /// plan looks a version up by.
    fn definition_in(&self, tarball: &[u8]) -> Result<PublishedDefinition> {
        verify_npm_integrity(tarball, self.dist.get("integrity").and_then(Value::as_str))?;
        Ok(PublishedDefinition {
            definition_hash: Some(self.definition.to_string()),
            ..npm_tarball_definition(tarball)?
        })
    }
}

/// What the `lumis.json` in an npm parser tarball says the package holds. A
/// package with no `lumis.json`, or with one that is not JSON, holds no
/// language: it is no release of a parser here, so the parser is published
/// rather than the plan stopped.
fn npm_tarball_definition(tarball: &[u8]) -> Result<PublishedDefinition> {
    let manifest = npm_package_files(tarball, |path| path == "package/lumis.json")?
        .remove("package/lumis.json");
    Ok(manifest
        .and_then(|manifest| published_definition(&manifest).ok())
        .unwrap_or_default())
}

/// The parsers a registry is missing, and the version each resolves to.
///
/// Each registry is asked about itself: npm's packument for npm, and the
/// newest Hex release's own `lumis.json` for Hex. Answering for Hex from npm
/// read a release npm failed to publish as unpublished, so Hex received the
/// same definition again under a fresh patch on every run until npm had it.
///
/// Hex is only missing a parser whose newest release ships another definition.
/// A format change that reaches npm alone gives npm a new version and leaves
/// Hex where it is: publishing a release with nothing new in it would cost
/// everyone who updates their deps for no reason.
///
/// A release that holds the parser with other queries ships the definition
/// too, on either registry: [`ReleaseCandidate::with_other_queries`] lists its
/// hash. The newest release that carries any of them is the one a project
/// already has.
///
/// A parser npm is missing publishes nowhere while
/// [`ReleaseCandidate::awaits_queries`]. The first plan after the queries
/// release publishes it.
fn plan_parsers(
    candidates: Vec<ReleaseCandidate>,
    packuments: Vec<Result<Option<Value>>>,
    hex_definitions: Vec<Result<Option<String>>>,
    registry: &HashMap<String, Vec<String>>,
    series: &str,
) -> Result<ReleasePlan> {
    let mut parsers = Vec::new();
    let mut awaiting_queries = Vec::new();
    for ((candidate, packument), hex_definition) in
        candidates.into_iter().zip(packuments).zip(hex_definitions)
    {
        let packument = packument?;
        let ReleaseCandidate {
            wasm_name,
            npm_package,
            definition,
            with_other_queries,
            awaits_queries,
        } = candidate;
        let definitions: Vec<&str> = std::iter::once(definition.as_str())
            .chain(with_other_queries.iter().map(String::as_str))
            .collect();
        let newest_for = |packument: &Value, find: fn(&Value, &str, &str) -> Option<String>| {
            let versions: Vec<String> = definitions
                .iter()
                .filter_map(|definition| find(packument, definition, series))
                .collect();
            newest_in_series(&versions, series)
        };
        let hex_package = hex_app_name(&wasm_name);
        let hex = registry.get(&hex_package).cloned().unwrap_or_default();
        let hex_current = hex_definition?
            .as_deref()
            .is_some_and(|shipped| definitions.contains(&shipped));
        let on_npm = |version: &str| {
            packument
                .as_ref()
                .and_then(|p| p.get("versions"))
                .and_then(Value::as_object)
                .is_some_and(|versions| versions.contains_key(version))
        };

        let version = packument
            .as_ref()
            .and_then(|p| newest_for(p, version_for_definition))
            // Published already: the registry that has it fixes the version,
            // and the other gets the same one.
            .or_else(|| {
                newest_in_series(&hex, series).filter(|newest| hex_current && !on_npm(newest))
            })
            .unwrap_or_else(|| next_patch(series, packument.as_ref(), &hex));

        let npm_needed = !on_npm(&version);
        let hex_needed = !hex_current && !hex.contains(&version);
        if npm_needed && awaits_queries {
            awaiting_queries.push(format!("{npm_package} {version}"));
            continue;
        }

        if npm_needed || hex_needed {
            let from_hex = npm_needed && hex.contains(&version);
            let from_npm = packument
                .as_ref()
                .filter(|_| npm_needed && !from_hex)
                .and_then(|p| newest_for(p, version_for_parser));
            parsers.push(ReleasePlanEntry {
                wasm_name,
                npm_package,
                hex_package,
                from_hex,
                from_npm,
                version,
                npm: npm_needed,
                hex: hex_needed,
            });
        }
    }
    Ok(ReleasePlan {
        parsers,
        awaiting_queries,
    })
}

/// The newest of `versions` in `series`: the release a project updating its
/// deps would get.
fn newest_in_series(versions: &[String], series: &str) -> Option<String> {
    versions
        .iter()
        .filter(|version| patch_of(version, series).is_some())
        .max_by_key(|version| patch_of(version, series))
        .cloned()
}

/// What each candidate's newest Hex release ships, or `None` when Hex has no
/// release in `series`. Results come back in candidate order.
fn fetch_hex_releases(
    candidates: &[ReleaseCandidate],
    registry: &HashMap<String, Vec<String>>,
    series: &str,
) -> Vec<Result<Option<PublishedDefinition>>> {
    let releases: Vec<Option<(String, String)>> = candidates
        .iter()
        .map(|candidate| {
            let app = hex_app_name(&candidate.wasm_name);
            let newest = newest_in_series(registry.get(&app)?, series)?;
            Some((app, newest))
        })
        .collect();
    fetch_each(&releases, |agent, release| match release {
        Some((app, version)) => fetch_hex_definition(agent, app, version).map(Some),
        None => Ok(None),
    })
}

/// What a Hex release ships, from its `priv/parsers/*.lumis.json`.
///
/// Read from the tarball because nothing else Hex serves carries it: the
/// registry has versions and dependencies, and the API has neither and
/// rate-limits. `repo.hex.pm` is a CDN, so a hundred tarballs cost bandwidth and
/// nothing else.
fn fetch_hex_definition(
    agent: &ureq::Agent,
    app: &str,
    version: &str,
) -> Result<PublishedDefinition> {
    read_hex_package(agent, app, version, hex_package_definition)
}

/// Read the Hex package `app` publishes at `version` with `read`, retrying
/// like a packument fetch.
fn read_hex_package<T>(
    agent: &ureq::Agent,
    app: &str,
    version: &str,
    read: impl Fn(&mut dyn std::io::Read) -> Result<T>,
) -> Result<T> {
    let url = format!("https://repo.hex.pm/tarballs/{app}-{version}.tar");
    let mut last_error = None;

    for attempt in 0..REGISTRY_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(Duration::from_millis(250 * u64::from(attempt)));
        }
        match agent.get(&url).call() {
            Ok(mut response) => match read(&mut response.body_mut().as_reader()) {
                Ok(read) => return Ok(read),
                Err(err) => last_error = Some(err),
            },
            Err(err) => last_error = Some(err.into()),
        }
    }

    Err(last_error.expect("a failed attempt records its error"))
        .with_context(|| format!("failed to read {app} {version} from Hex"))
}

/// What the `lumis.json` in a Hex package says the package holds.
fn hex_package_definition(package: &mut dyn std::io::Read) -> Result<PublishedDefinition> {
    let files = hex_parser_files(package, |path| path.ends_with(".lumis.json"))?;
    let manifest = files
        .values()
        .next()
        .context("the Hex package ships no lumis.json")?;
    published_definition(manifest)
}

/// The parser a Hex package ships, checked against the `lumis.json` beside it.
fn hex_package_parser(wasm_name: &str, package: &mut dyn std::io::Read) -> Result<Vec<u8>> {
    let files = hex_parser_files(package, |path| {
        Path::new(path)
            .extension()
            .is_some_and(|e| e == "json" || e == "wasm")
    })?;
    let file = |extension: &str| {
        files
            .iter()
            .find(|(path, _)| path.ends_with(extension))
            .map(|(_, bytes)| bytes)
            .with_context(|| format!("the Hex package ships no {extension}"))
    };
    let manifest: LanguagePackage =
        serde_json::from_slice(file(".lumis.json")?).context("invalid lumis.json")?;
    let wasm = file(".wasm")?;
    verify_staged_parser(wasm_name, wasm, &manifest)?;
    Ok(wasm.clone())
}

/// The files under `priv/parsers/` in a Hex package that `wanted` accepts, by
/// path.
fn hex_parser_files(
    package: &mut dyn std::io::Read,
    wanted: impl Fn(&str) -> bool,
) -> Result<BTreeMap<String, Vec<u8>>> {
    hex_package_files(package, |path| {
        path.starts_with("priv/parsers/") && wanted(path)
    })
}

/// The files in a Hex package that `wanted` accepts, by path. A Hex package is
/// a tar holding another, `contents.tar.gz`.
fn hex_package_files(
    package: &mut dyn std::io::Read,
    wanted: impl Fn(&str) -> bool,
) -> Result<BTreeMap<String, Vec<u8>>> {
    let mut package = tar::Archive::new(package);
    for entry in package.entries()? {
        let entry = entry?;
        if entry.path()?.as_os_str() != "contents.tar.gz" {
            continue;
        }

        let mut files = BTreeMap::new();
        let mut contents = tar::Archive::new(flate2::read::GzDecoder::new(entry));
        for file in contents.entries()? {
            let mut file = file?;
            let path = file.path()?.to_string_lossy().into_owned();
            if wanted(&path) {
                let mut bytes = Vec::new();
                file.read_to_end(&mut bytes)?;
                files.insert(path, bytes);
            }
        }
        return Ok(files);
    }
    bail!("the Hex package has no contents.tar.gz")
}

/// Put the parser Hex publishes at `version` where `build-wasm` writes one, so
/// npm can be staged from Hex's bytes rather than a rebuild that may not
/// reproduce them.
fn fetch_hex_wasm(name: &str, version: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;
    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);

    let wasm = read_hex_package(
        &registry_agent(),
        &hex_app_name(wasm_name),
        version,
        |package| hex_package_parser(wasm_name, package),
    )?;
    place_fetched_parser(Path::new("tmp/wasm/build"), wasm_name, &wasm)
}

/// Write a published parser where `build-wasm` writes one.
///
/// The `.build-id` beside a parser says which toolchain compiled it here. Left
/// in place, it would let a later `build-wasm` report the registry's bytes as
/// its own build, so it goes before the parser is replaced.
fn place_fetched_parser(dir: &Path, wasm_name: &str, wasm: &[u8]) -> Result<()> {
    fs::create_dir_all(dir)?;
    match fs::remove_file(dir.join(format!("{wasm_name}.build-id"))) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => return Err(err.into()),
        _ => {}
    }
    fs::write(dir.join(format!("{wasm_name}.wasm")), wasm)?;
    Ok(())
}

/// The most a reused npm tarball, or one file read out of it, may hold. The
/// largest parser in `parser-sizes.json` is under 24 MB.
const NPM_PARSER_LIMIT: u64 = 64 * 1024 * 1024;

/// What this checkout says a parser package holds.
struct PinnedParser<'a> {
    wasm_name: &'a str,
    /// The `rev` `languages.toml` pins, which `build-wasm` would compile.
    revision: Option<&'a str>,
    /// The `definitionHash` this checkout gives the parser with a package's
    /// own queries, as [`definition_with_queries`] computes it.
    definition: &'a dyn Fn(&PackagedLanguages) -> Result<Option<String>>,
}

/// A tarball's Subresource Integrity string, as npm records one in
/// `dist.integrity`.
fn sha512_integrity(tarball: &[u8]) -> String {
    use base64::prelude::{Engine as _, BASE64_STANDARD};
    use sha2::{Digest, Sha512};

    format!("sha512-{}", BASE64_STANDARD.encode(Sha512::digest(tarball)))
}

/// Fail unless `tarball` is the file the registry recorded when the version
/// was published. `recorded` is the packument's `dist.integrity`.
fn verify_npm_integrity(tarball: &[u8], recorded: Option<&str>) -> Result<()> {
    let recorded = recorded
        .and_then(|integrity| {
            integrity
                .split_ascii_whitespace()
                .find(|hash| hash.starts_with("sha512-"))
        })
        .context("the registry records no sha512 integrity for this version")?;
    let downloaded = sha512_integrity(tarball);
    ensure!(
        downloaded == recorded,
        "the tarball is not the one the registry recorded\n  \
         registry   {recorded}\n  downloaded {downloaded}"
    );
    Ok(())
}

/// The files in an npm tarball whose path `wanted` accepts. The tarball is a
/// gzipped tar with everything under `package/`. They are read into memory;
/// nothing is extracted.
fn npm_package_files(
    tarball: &[u8],
    wanted: impl Fn(&str) -> bool,
) -> Result<BTreeMap<String, Vec<u8>>> {
    let mut files = BTreeMap::new();
    let mut contents = tar::Archive::new(flate2::read::GzDecoder::new(tarball));
    for file in contents.entries()? {
        let mut file = file?;
        let path = file.path()?.to_string_lossy().into_owned();
        if !wanted(&path) {
            continue;
        }
        ensure!(
            file.size() <= NPM_PARSER_LIMIT,
            "{path} is {} bytes, over the {NPM_PARSER_LIMIT} byte limit",
            file.size()
        );
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        files.insert(path, bytes);
    }
    Ok(files)
}

/// What an npm parser package ships: its `lumis.json`, its `package.json` and
/// its parser, which is checked against the `lumis.json` beside it.
struct NpmParserPackage {
    manifest: LanguagePackage,
    entry: Value,
    wasm: Vec<u8>,
}

fn read_npm_parser_package(wasm_name: &str, tarball: &[u8]) -> Result<NpmParserPackage> {
    let manifest_path = "package/lumis.json";
    let entry_path = "package/package.json";
    let wasm_path = format!("package/{wasm_name}.wasm");
    let mut files = npm_package_files(tarball, |path| {
        [manifest_path, entry_path, wasm_path.as_str()].contains(&path)
    })?;
    let mut file = |path: &str| {
        files
            .remove(path)
            .with_context(|| format!("the npm package ships no {path}"))
    };
    let manifest: LanguagePackage =
        serde_json::from_slice(&file(manifest_path)?).context("invalid lumis.json")?;
    let entry: Value =
        serde_json::from_slice(&file(entry_path)?).context("invalid package.json")?;
    let wasm = file(&wasm_path)?;
    verify_staged_parser(wasm_name, &wasm, &manifest)?;
    Ok(NpmParserPackage {
        manifest,
        entry,
        wasm,
    })
}

/// The parser an npm package ships, checked against the `lumis.json` beside it
/// and against what this checkout pins.
fn npm_package_parser(pinned: &PinnedParser<'_>, tarball: &[u8]) -> Result<Vec<u8>> {
    let package = read_npm_parser_package(pinned.wasm_name, tarball)?;
    verify_pinned_parser(pinned, &package.manifest, &package.entry)?;
    Ok(package.wasm)
}

/// Fail unless a published package holds the grammar revision and the
/// definition this checkout pins, whatever its queries are: only then is its
/// `.wasm` the parser `build-wasm` would compile here.
fn verify_pinned_parser(
    pinned: &PinnedParser<'_>,
    manifest: &LanguagePackage,
    entry: &Value,
) -> Result<()> {
    let revision = manifest.parser.revision.as_deref();
    ensure!(
        revision == pinned.revision,
        "the npm package was built from another grammar revision\n  \
         languages.toml {}\n  npm package    {}",
        pinned.revision.unwrap_or("none"),
        revision.unwrap_or("none")
    );
    let definition = entry
        .pointer("/lumis/definitionHash")
        .and_then(Value::as_str);
    let pinned_definition = (pinned.definition)(&manifest.languages)?;
    ensure!(
        definition.is_some() && definition == pinned_definition.as_deref(),
        "the npm package ships another definition, apart from its queries\n  \
         this checkout {}\n  npm package   {}",
        pinned_definition.as_deref().unwrap_or("none"),
        definition.unwrap_or("none")
    );
    Ok(())
}

/// The parser in `tarball`, once the tarball is the one the registry recorded
/// and its package is the one this checkout pins.
fn verified_npm_parser(
    pinned: &PinnedParser<'_>,
    integrity: Option<&str>,
    tarball: &[u8],
) -> Result<Vec<u8>> {
    verify_npm_integrity(tarball, integrity)?;
    npm_package_parser(pinned, tarball)
}

/// Put the parser npm publishes at `version` where `build-wasm` writes one, so
/// a release that changes only the package around a parser ships the bytes
/// its users already have rather than a rebuild that may not reproduce them.
///
/// The tarball's address and integrity are read from the packument, which is
/// where the registry says what it published. `version` is not trusted to name
/// this parser: a version that ships another grammar revision or another
/// definition fails.
fn fetch_npm_wasm(name: &str, version: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;
    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
    let npm_package = format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name));
    let definition =
        |shipped: &PackagedLanguages| definition_with_queries(&toml, wasm_name, shipped);
    let pinned = PinnedParser {
        wasm_name,
        revision: info.rev.as_deref(),
        definition: &definition,
    };

    let agent = registry_agent();
    let packument = fetch_packument(&agent, &npm_package)?
        .with_context(|| format!("{npm_package} is not on npm"))?;
    let dist = packument
        .pointer(&format!("/versions/{version}/dist"))
        .with_context(|| format!("npm has no {npm_package}@{version}"))?;
    let url = dist
        .get("tarball")
        .and_then(Value::as_str)
        .with_context(|| format!("npm names no tarball for {npm_package}@{version}"))?;

    let tarball = download_at_most(&parser_download_agent(), url, NPM_PARSER_LIMIT)?;
    let integrity = dist.get("integrity").and_then(Value::as_str);
    let wasm = verified_npm_parser(&pinned, integrity, &tarball)
        .with_context(|| format!("cannot reuse the parser of {npm_package}@{version}"))?;
    place_fetched_parser(Path::new("tmp/wasm/build"), wasm_name, &wasm)
}

/// Put the parser of the newest npm release where `build-wasm` writes one,
/// when that release was built from the grammar revision `languages.toml`
/// pins, and print its version. That is the parser a project that updated its
/// dependencies runs, so a queries release is checked against it rather than
/// against a rebuild.
///
/// Prints nothing and writes nothing when npm has no release, or its newest
/// one was built from another revision: the pin moved and its parser is not
/// out yet, so the caller builds it. Unlike [`fetch_npm_wasm`] the release may
/// ship other queries than this checkout, since those are what is being
/// replaced.
fn fetch_released_wasm(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;
    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
    let npm_package = format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name));
    let series = supported_tree_sitter_series()?;

    let Some(packument) = fetch_packument(&registry_agent(), &npm_package)? else {
        return Ok(());
    };
    let Some(version) = newest_version(&packument, &series, |manifest| {
        manifest.get("deprecated").is_none()
    }) else {
        return Ok(());
    };
    let dist = packument
        .pointer(&format!("/versions/{version}/dist"))
        .with_context(|| format!("npm names no tarball for {npm_package}@{version}"))?;
    let url = dist
        .get("tarball")
        .and_then(Value::as_str)
        .with_context(|| format!("npm names no tarball for {npm_package}@{version}"))?;

    let tarball = download_at_most(&parser_download_agent(), url, NPM_PARSER_LIMIT)?;
    verify_npm_integrity(&tarball, dist.get("integrity").and_then(Value::as_str))
        .with_context(|| format!("cannot use the parser of {npm_package}@{version}"))?;
    let package = read_npm_parser_package(wasm_name, &tarball)
        .with_context(|| format!("cannot use the parser of {npm_package}@{version}"))?;
    if !released_from_pinned_revision(&package.manifest, info.rev.as_deref()) {
        return Ok(());
    }
    place_fetched_parser(Path::new("tmp/wasm/build"), wasm_name, &package.wasm)?;
    println!("{version}");
    Ok(())
}

/// Whether a published parser package was built from `pinned`, the grammar
/// revision `languages.toml` names. A package or a pin without a revision
/// vouches for nothing.
fn released_from_pinned_revision(manifest: &LanguagePackage, pinned: Option<&str>) -> bool {
    pinned.is_some() && manifest.parser.revision.as_deref() == pinned
}

/// Each bundle's latest release on each registry. Only `release-prepare` writes
/// it, so merging a bundle's release pull request is what decides its version.
const BUNDLE_RECORD: &str = "wasm-bundles.json";

/// `wasm-bundles.json`, by registry and then bundle.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
struct BundleRecord {
    npm: BTreeMap<String, BundleRelease>,
    hex: BTreeMap<String, BundleRelease>,
}

/// What a bundle went out as on one registry. It has no bytes, so its
/// dependencies, and on npm its format, are its identity.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct BundleRelease {
    version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bundle_format: Option<u64>,
    dependencies: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BundleRegistry {
    Npm,
    Hex,
}

impl std::fmt::Display for BundleRegistry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Npm => "npm",
            Self::Hex => "Hex",
        })
    }
}

/// A bundle's release package on one registry: `npm-wasm-bundle-<bundle>` or
/// `hex-wasm-bundle-<bundle>`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct BundlePackage {
    registry: BundleRegistry,
    bundle: String,
}

impl BundlePackage {
    fn parse(package: &str) -> Result<Self> {
        let (registry, bundle) = if let Some(bundle) = package.strip_prefix("npm-wasm-bundle-") {
            (BundleRegistry::Npm, bundle)
        } else if let Some(bundle) = package.strip_prefix("hex-wasm-bundle-") {
            (BundleRegistry::Hex, bundle)
        } else {
            bail!("{package} is not a bundle release package");
        };
        ensure!(!bundle.is_empty(), "{package} names no bundle");
        Ok(Self {
            registry,
            bundle: bundle.to_string(),
        })
    }

    /// The name the registry knows it by.
    fn registry_name(&self) -> String {
        match self.registry {
            BundleRegistry::Npm => bundle_package(&self.bundle),
            BundleRegistry::Hex => bundle_app(&self.bundle),
        }
    }

    fn releases<'a>(&self, record: &'a BundleRecord) -> &'a BTreeMap<String, BundleRelease> {
        match self.registry {
            BundleRegistry::Npm => &record.npm,
            BundleRegistry::Hex => &record.hex,
        }
    }

    fn recorded<'a>(&self, record: &'a BundleRecord) -> Option<&'a BundleRelease> {
        self.releases(record).get(&self.bundle)
    }

    fn definition<'a>(&self, bundles: &'a [Bundle]) -> Result<&'a Bundle> {
        bundles
            .iter()
            .find(|bundle| bundle.name == self.bundle)
            .with_context(|| format!("languages.toml declares no {} bundle", self.bundle))
    }
}

fn read_bundle_record() -> Result<BundleRecord> {
    let text = fs::read_to_string(BUNDLE_RECORD)
        .with_context(|| format!("could not read {BUNDLE_RECORD}"))?;
    serde_json::from_str(&text).with_context(|| format!("invalid {BUNDLE_RECORD}"))
}

fn bundle_package(name: &str) -> String {
    format!("@lumis-sh/wasm-bundle-{name}")
}

fn bundle_app(name: &str) -> String {
    format!("lumis_wasm_bundle_{}", name.replace('-', "_"))
}

/// The version `package` releases next, or `None` while its bundle is what its
/// registry last got. Past the record and every version that registry has, so
/// a release never reuses one: one patch, or the next breaking version when a
/// member the record has is gone, since `^0.1` and `~> 0.1.6` would otherwise
/// take the smaller bundle unasked.
fn next_bundle_version(
    package: &BundlePackage,
    record: &BundleRecord,
    bundles: &[Bundle],
    published: &[String],
) -> Result<Option<semver::Version>> {
    let recorded = package.recorded(record);
    let mut drops_member = false;
    if let Some(release) = recorded {
        let next = package
            .definition(bundles)?
            .release(package.registry, &release.version);
        if next == *release {
            return Ok(None);
        }
        drops_member = release
            .dependencies
            .keys()
            .any(|member| !next.dependencies.contains_key(member));
    }
    let highest = recorded
        .map(|release| &release.version)
        .into_iter()
        .chain(published)
        .filter_map(|version| semver::Version::parse(version).ok())
        .max();
    Ok(Some(highest.map_or(
        semver::Version::new(0, 1, 0),
        |version| match (drops_member, version.major) {
            (false, _) => semver::Version::new(version.major, version.minor, version.patch + 1),
            (true, 0) => semver::Version::new(0, version.minor + 1, 0),
            (true, major) => semver::Version::new(major + 1, 0, 0),
        },
    )))
}

/// The record after releasing `package` at `version`. Every other entry stays.
fn prepare_bundle_record(
    record: &BundleRecord,
    package: &BundlePackage,
    bundles: &[Bundle],
    version: &str,
) -> Result<BundleRecord> {
    let bundle = package.definition(bundles)?;
    if let Some(release) = package.recorded(record) {
        if bundle.released_as(package.registry, release) {
            bail!(
                "{} has not changed since {BUNDLE_RECORD} recorded {}",
                package.registry_name(),
                release.version
            );
        }
    }
    let mut prepared = record.clone();
    let releases = match package.registry {
        BundleRegistry::Npm => &mut prepared.npm,
        BundleRegistry::Hex => &mut prepared.hex,
    };
    releases.insert(
        package.bundle.clone(),
        bundle.release(package.registry, version),
    );
    Ok(prepared)
}

/// Members of `release` that `registry` has no version of within the range it
/// requires. `published` maps each member to that registry's versions of it.
fn unpublished_members(
    registry: BundleRegistry,
    release: &BundleRelease,
    published: &HashMap<String, Vec<String>>,
) -> Result<Vec<String>> {
    let mut missing = Vec::new();
    for (member, range) in &release.dependencies {
        let requirement = match registry {
            BundleRegistry::Npm => semver::VersionReq::parse(range).map_err(anyhow::Error::from),
            BundleRegistry::Hex => hex_version_req(range),
        }
        .with_context(|| format!("{member} requires {range}, which this cannot read"))?;
        let satisfied = published
            .get(member)
            .into_iter()
            .flatten()
            .filter_map(|version| semver::Version::parse(version).ok())
            .any(|version| requirement.matches(&version));
        if !satisfied {
            missing.push(format!("{member} {range}"));
        }
    }
    Ok(missing)
}

/// What a requirement [`hex_requirement`] writes means, as a semver range.
fn hex_version_req(requirement: &str) -> Result<semver::VersionReq> {
    let range = if let Some(version) = requirement.strip_prefix("~> ") {
        let parsed = semver::Version::parse(version)?;
        format!(">={version}, <{}.{}.0", parsed.major, parsed.minor + 1)
    } else if let Some(version) = requirement.strip_prefix("== ") {
        format!("={version}")
    } else if let Some((lower, upper)) = requirement
        .strip_prefix(">= ")
        .and_then(|bounds| bounds.split_once(" and < "))
    {
        format!(">={lower}, <{upper}")
    } else {
        bail!("{requirement} is not a Hex requirement this can read");
    };
    Ok(semver::VersionReq::parse(&range)?)
}

/// Whether the tag of `package` at `version` still has to publish. Fails while
/// a member is missing on its registry, or the bundle no longer matches the
/// release this commit records.
fn bundle_publishes(
    package: &BundlePackage,
    version: &str,
    record: &BundleRecord,
    bundles: &[Bundle],
    published: &[String],
    members: &HashMap<String, Vec<String>>,
) -> Result<bool> {
    let name = package.registry_name();
    let release = package
        .recorded(record)
        .filter(|release| release.version == version)
        .with_context(|| format!("{BUNDLE_RECORD} does not record {name} at {version}"))?;
    if published.iter().any(|published| published == version) {
        return Ok(false);
    }
    ensure!(
        package
            .definition(bundles)?
            .released_as(package.registry, release),
        "{name} changed after {version} was prepared, so it is not published; \
         the next release pull request takes it"
    );
    let missing = unpublished_members(package.registry, release, members)?;
    ensure!(
        missing.is_empty(),
        "{name} {version} requires members {} does not have yet:\n  {}",
        package.registry,
        missing.join("\n  ")
    );
    Ok(true)
}

/// Every version `registry` has of each named package.
fn registry_versions(
    registry: BundleRegistry,
    names: &[String],
) -> Result<HashMap<String, Vec<String>>> {
    match registry {
        BundleRegistry::Npm => Ok(names.iter().cloned().zip(npm_versions(names)?).collect()),
        BundleRegistry::Hex => {
            let mut hex = hex_registry()?;
            Ok(names
                .iter()
                .map(|name| (name.clone(), hex.remove(name).unwrap_or_default()))
                .collect())
        }
    }
}

/// Every version npm has of each package, in the order given.
fn npm_versions(packages: &[String]) -> Result<Vec<Vec<String>>> {
    packages
        .iter()
        .zip(fetch_packuments(packages))
        .map(|(package, packument)| {
            let packument = packument.with_context(|| format!("could not read {package}"))?;
            Ok(packument
                .as_ref()
                .and_then(|packument| packument.get("versions"))
                .and_then(Value::as_object)
                .map(|versions| versions.keys().cloned().collect())
                .unwrap_or_default())
        })
        .collect()
}

/// The versions `package` itself has on its registry.
fn bundle_versions(package: &BundlePackage) -> Result<Vec<String>> {
    let name = package.registry_name();
    Ok(
        registry_versions(package.registry, std::slice::from_ref(&name))?
            .remove(&name)
            .unwrap_or_default(),
    )
}

fn wasm_bundle_plan(package: &str) -> Result<()> {
    let package = BundlePackage::parse(package)?;
    let next = next_bundle_version(
        &package,
        &read_bundle_record()?,
        &bundles()?,
        &bundle_versions(&package)?,
    )?;
    if let Some(next) = next {
        eprintln!(
            "{} differs from its recorded release",
            package.registry_name()
        );
        println!("{next}");
    }
    Ok(())
}

fn wasm_bundle_prepare(package: &str, version: &semver::Version) -> Result<()> {
    let record = prepare_bundle_record(
        &read_bundle_record()?,
        &BundlePackage::parse(package)?,
        &bundles()?,
        &version.to_string(),
    )?;
    fs::write(BUNDLE_RECORD, serde_json::to_string_pretty(&record)? + "\n")?;
    Ok(())
}

/// Fail until every member of `package`'s recorded release is on its registry.
fn wasm_bundle_check(package: &str) -> Result<()> {
    let package = BundlePackage::parse(package)?;
    let record = read_bundle_record()?;
    let name = package.registry_name();
    let release = package
        .recorded(&record)
        .with_context(|| format!("{BUNDLE_RECORD} records no {name}"))?;
    let members: Vec<String> = release.dependencies.keys().cloned().collect();
    let missing = unpublished_members(
        package.registry,
        release,
        &registry_versions(package.registry, &members)?,
    )?;
    ensure!(
        missing.is_empty(),
        "{name} {} requires members {} does not have yet:\n  {}",
        release.version,
        package.registry,
        missing.join("\n  ")
    );
    println!(
        "Every member of {name} {} is on {}",
        release.version, package.registry
    );
    Ok(())
}

/// Print, as JSON, whether the tag of `package` at `version` publishes.
fn wasm_bundle_publish_plan(package: &str, version: &str) -> Result<()> {
    let package = BundlePackage::parse(package)?;
    let record = read_bundle_record()?;
    let members: Vec<String> = package
        .recorded(&record)
        .map(|release| release.dependencies.keys().cloned().collect())
        .unwrap_or_default();
    let publish = bundle_publishes(
        &package,
        version,
        &record,
        &bundles()?,
        &bundle_versions(&package)?,
        &registry_versions(package.registry, &members)?,
    )?;
    if !publish {
        eprintln!(
            "{} {version} is already on {}",
            package.registry_name(),
            package.registry
        );
    }
    println!(
        "{}",
        json!({
            "bundle": package.bundle,
            "app": bundle_app(&package.bundle),
            "publish": publish,
        })
    );
    Ok(())
}

/// Where `stage-npm-bundle` writes the npm packages.
///
/// Bundles are not committed. They carry no code of their own — a manifest, an
/// import list and a README, all derivable from languages.toml — so a copy in
/// the tree would be a second source of truth that goes stale whenever
/// membership changes without someone bumping a version by hand.
const NPM_BUNDLE_STAGE: &str = "tmp/wasm/npm";

/// `lumis.bundleFormat`, raised when what an npm bundle's entry exports changes
/// so every npm bundle releases again. Hex ships no entry, so it has no format.
/// 3: the bundle carries its module URL so Node can find its dependencies from
/// any working directory.
const NPM_BUNDLE_FORMAT: u64 = 3;

/// The first Lumis that reads a bundle's default export.
const LUMIS_READS_BUNDLE: &str = ">=0.9.0";

/// A bundle as languages.toml declares it, at the series mise.toml pins. Each
/// registry's package is written from this, and neither reads the other's.
struct Bundle {
    name: String,
    format: u64,
    series: String,
    /// What the npm entry exports, in declaration order.
    languages: Vec<BundleLanguage>,
}

struct BundleLanguage {
    id: String,
    aliases: Vec<String>,
    wasm_name: String,
}

impl Bundle {
    /// What releasing this bundle at `version` puts on `registry`.
    fn release(&self, registry: BundleRegistry, version: &str) -> BundleRelease {
        let members = self
            .languages
            .iter()
            .map(|language| language.wasm_name.as_str())
            .collect::<BTreeSet<_>>();
        let series = &self.series;
        let (bundle_format, dependencies) = match registry {
            BundleRegistry::Npm => (
                Some(self.format),
                members
                    .into_iter()
                    .map(|wasm_name| (npm_package_name(wasm_name), format!("^{series}.0")))
                    .collect(),
            ),
            BundleRegistry::Hex => (
                None,
                members
                    .into_iter()
                    .map(|wasm_name| (hex_app_name(wasm_name), format!("~> {series}.0")))
                    .collect(),
            ),
        };
        BundleRelease {
            version: version.to_string(),
            bundle_format,
            dependencies,
        }
    }

    fn released_as(&self, registry: BundleRegistry, release: &BundleRelease) -> bool {
        self.release(registry, &release.version) == *release
    }
}

fn bundle_description(name: &str) -> String {
    format!("Lumis WASM {name} language bundle")
}

fn bundles() -> Result<Vec<Bundle>> {
    let toml = read_languages_toml()?;
    let order = parser_order(&read_languages_toml_edit()?)?;
    let series = supported_tree_sitter_series()?;
    toml.bundles
        .iter()
        .map(|(name, bundle)| {
            let languages = bundle_language_ids(name, bundle, &order)?
                .into_iter()
                .map(|id| {
                    let info = toml.parsers.get(&id).with_context(|| {
                        format!("bundle '{name}' references unknown parser '{id}'")
                    })?;
                    Ok(BundleLanguage {
                        wasm_name: info
                            .wasm_name
                            .clone()
                            .unwrap_or_else(|| format!("tree-sitter-{id}")),
                        aliases: info.aliases.clone(),
                        id,
                    })
                })
                .collect::<Result<_>>()?;
            Ok(Bundle {
                name: name.clone(),
                format: NPM_BUNDLE_FORMAT,
                series: series.clone(),
                languages,
            })
        })
        .collect()
}

fn find_bundle(name: &str) -> Result<Bundle> {
    bundles()?
        .into_iter()
        .find(|bundle| bundle.name == name)
        .with_context(|| format!("languages.toml declares no {name} bundle"))
}

/// The version `registry` last released `bundle` at, which the tag being
/// published is. A bundle never released stages as 0.0.0, which nothing
/// publishes because the plan requires a recorded release.
fn recorded_bundle_version(registry: BundleRegistry, bundle: &str) -> Result<String> {
    let record = read_bundle_record()?;
    let releases = match registry {
        BundleRegistry::Npm => &record.npm,
        BundleRegistry::Hex => &record.hex,
    };
    Ok(releases
        .get(bundle)
        .map_or_else(|| "0.0.0".to_string(), |release| release.version.clone()))
}

/// `web-extra` as `webExtra`, the name the README imports the bundle as.
fn bundle_variable(name: &str) -> String {
    let mut parts = name.split('-');
    let first = parts.next().unwrap_or_default().to_string();
    parts.fold(first, |mut variable, part| {
        let mut chars = part.chars();
        if let Some(initial) = chars.next() {
            variable.extend(initial.to_uppercase());
            variable.push_str(chars.as_str());
        }
        variable
    })
}

fn npm_package_name(wasm_name: &str) -> String {
    format!("@lumis-sh/wasm-{}", wasm_package_suffix(wasm_name))
}

/// Write the npm package of every bundle, or only of `only`, under `out`.
fn stage_npm_bundles(only: Option<&str>, out: &Path) -> Result<()> {
    let bundles = match only {
        Some(name) => vec![find_bundle(name)?],
        None => bundles()?,
    };
    for bundle in &bundles {
        let version = recorded_bundle_version(BundleRegistry::Npm, &bundle.name)?;
        stage_npm_bundle(bundle, &version, out)?;
    }
    Ok(())
}

fn stage_npm_bundle(bundle: &Bundle, version: &str, out: &Path) -> Result<()> {
    let dir = out.join(format!("wasm-bundle-{}", bundle.name));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir)?;

    let entries = bundle
        .languages
        .iter()
        .map(|language| {
            let id = serde_json::to_string(&language.id)?;
            Ok(format!(
                "  {id}: lazy({id}, {}, () => import({}).then((m) => m[{id}])),",
                serde_json::to_string(&language.aliases)?,
                serde_json::to_string(&npm_package_name(&language.wasm_name))?,
            ))
        })
        .collect::<Result<Vec<_>>>()?
        .join("\n");
    let release = bundle.release(BundleRegistry::Npm, version);
    let package_name = bundle_package(&bundle.name);
    let package = render_template(
        "templates/wasm/bundle.package.json.template",
        &[
            ("package_name", &package_name),
            ("version", version),
            ("description", &bundle_description(&bundle.name)),
            ("bundle_format", &bundle.format.to_string()),
            ("lumis_range", LUMIS_READS_BUNDLE),
            (
                "dependencies",
                &serde_json::to_string(&release.dependencies)?,
            ),
        ],
    )?;
    let readme = render_template(
        "templates/wasm/npm.bundle.README.md.template",
        &[
            ("package_name", &package_name),
            ("bundle_name", &bundle.name),
            ("variable", &bundle_variable(&bundle.name)),
        ],
    )?;
    for (file, contents) in [
        (
            "index.js",
            render_template(
                "templates/wasm/bundle.index.js.template",
                &[("entries", &entries)],
            )?,
        ),
        (
            "index.d.ts",
            render_template("templates/wasm/bundle.index.d.ts.template", &[])?,
        ),
        ("package.json", package),
        ("README.md", readme),
    ] {
        fs::write(dir.join(file), contents)?;
    }
    println!("{package_name} {version} -> {}", dir.display());
    Ok(())
}

/// The version a definition was published under on npm, if it was.
fn version_for_definition(packument: &Value, expected: &str, series: &str) -> Option<String> {
    newest_version(packument, series, |manifest| {
        manifest
            .get("lumis")
            .is_some_and(|meta| definition_matches(meta, expected, series))
    })
}

/// The newest npm version that ships a definition's parser, whatever package
/// format it was published in. The definition hash covers the grammar
/// revision, so that version's `.wasm` is this parser. A deprecated version is
/// one its publisher warns against installing, so its parser is not reused.
fn version_for_parser(packument: &Value, expected: &str, series: &str) -> Option<String> {
    newest_version(packument, series, |manifest| {
        manifest.get("deprecated").is_none()
            && manifest.get("lumis").is_some_and(|meta| {
                meta.get("definitionHash").and_then(Value::as_str) == Some(expected)
                    && meta.get("treeSitter").and_then(Value::as_str) == Some(series)
            })
    })
}

/// The newest release in `series` whose manifest `matches` accepts. A
/// prerelease such as `0.26.3-rc.1` is not a release.
fn newest_version(
    packument: &Value,
    series: &str,
    matches: impl Fn(&Value) -> bool,
) -> Option<String> {
    let versions = packument.get("versions")?.as_object()?;
    versions
        .iter()
        .filter(|(_, manifest)| matches(manifest))
        .filter_map(|(version, _)| Some((patch_of(version, series)?, version)))
        .max_by_key(|(patch, _)| *patch)
        .map(|(_, version)| version.clone())
}

/// The next free patch in `series`, above whatever either registry has used.
///
/// Both, so a version cannot be handed out that one registry already holds —
/// which would make the two disagree about what that version contains.
fn next_patch(series: &str, packument: Option<&Value>, hex: &[String]) -> String {
    let highest = |versions: Box<dyn Iterator<Item = String>>| {
        versions.filter_map(|v| patch_of(&v, series)).max()
    };

    let npm_max = packument
        .and_then(|p| p.get("versions"))
        .and_then(Value::as_object)
        .and_then(|versions| highest(Box::new(versions.keys().cloned())));
    let hex_max = highest(Box::new(hex.iter().cloned()));

    let next = npm_max.max(hex_max).map_or(0, |patch| patch + 1);
    format!("{series}.{next}")
}

fn patch_of(version: &str, series: &str) -> Option<u64> {
    version
        .strip_prefix(&format!("{series}."))
        .and_then(|patch| patch.parse().ok())
}

/// Every package on Hex and the versions it has published.
///
/// Fetched once per plan, however many parsers it covers: this is the whole
/// registry, so asking about ten parsers and asking about all of them are the
/// same single request. The per-package API cannot be used for this — it
/// rate-limits at a hundred a minute, so a hundred and thirteen lookups fail
/// partway through, and somewhere different each run.
///
/// The response is a gzipped, signed protobuf. Only two fields are read — the
/// payload out of the envelope, and name plus versions out of each package —
/// so this decodes them directly instead of taking a protobuf dependency for
/// four field numbers. The signature is not checked: this decides whether to
/// attempt a publish, and Hex rejects a duplicate regardless of what we
/// believed here.
fn hex_registry() -> Result<HashMap<String, Vec<String>>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(REGISTRY_TIMEOUT))
        .build()
        .into();

    let mut last_error = None;
    for attempt in 0..REGISTRY_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(Duration::from_millis(250 * u64::from(attempt)));
        }
        let read = agent
            .get("https://repo.hex.pm/versions")
            .call()
            .and_then(|mut response| response.body_mut().read_to_vec());
        match read {
            Ok(body) => return decode_hex_registry(&body),
            Err(err) => last_error = Some(err),
        }
    }

    bail!(
        "could not read the Hex registry: {}",
        last_error.expect("a failed attempt records its error")
    )
}

fn decode_hex_registry(gzipped: &[u8]) -> Result<HashMap<String, Vec<String>>> {
    let mut payload = Vec::new();
    flate2::read::GzDecoder::new(gzipped)
        .read_to_end(&mut payload)
        .context("the Hex registry was not gzip")?;

    // Signed { payload = 1, signature = 2 }
    let signed = protobuf_field(&payload, 1).context("the Hex registry carried no payload")?;
    // Versions { packages = 1 }
    let mut registry = HashMap::new();
    for package in protobuf_fields(signed, 1) {
        // Package { name = 1, versions = 2 }
        let Some(name) = protobuf_field(package, 1) else {
            continue;
        };
        let name = String::from_utf8_lossy(name).into_owned();
        let versions = protobuf_fields(package, 2)
            .map(|v| String::from_utf8_lossy(v).into_owned())
            .collect();
        registry.insert(name, versions);
    }
    Ok(registry)
}

/// Every length-delimited value of `field` in a protobuf message.
fn protobuf_fields(message: &[u8], field: u64) -> impl Iterator<Item = &[u8]> {
    let mut at = 0;
    std::iter::from_fn(move || {
        while at < message.len() {
            let (key, next) = protobuf_varint(message, at)?;
            at = next;
            let (number, wire) = (key >> 3, key & 7);
            match wire {
                2 => {
                    let (len, next) = protobuf_varint(message, at)?;
                    let len = usize::try_from(len).ok()?;
                    at = next;
                    let value = message.get(at..at + len)?;
                    at += len;
                    if number == field {
                        return Some(value);
                    }
                }
                0 => {
                    let (_, next) = protobuf_varint(message, at)?;
                    at = next;
                }
                _ => return None,
            }
        }
        None
    })
}

fn protobuf_field(message: &[u8], field: u64) -> Option<&[u8]> {
    protobuf_fields(message, field).next()
}

fn protobuf_varint(bytes: &[u8], mut at: usize) -> Option<(u64, usize)> {
    let (mut value, mut shift) = (0u64, 0u32);
    loop {
        let byte = *bytes.get(at)?;
        at += 1;
        value |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some((value, at));
        }
        shift += 7;
        if shift > 63 {
            return None;
        }
    }
}

/// Parsers whose published package no longer matches `languages.toml`.
fn wasm_needed(filter: &str, force: &str) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let toml = read_languages_toml()?;
    let force = matches!(
        force.to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "on"
    );
    let wanted: HashSet<&str> = filter
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();

    let mut revisions: BTreeMap<String, &str> = BTreeMap::new();
    for (id, info) in &toml.parsers {
        let default_name = format!("tree-sitter-{id}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_name);
        let revision = info.rev.as_deref().unwrap_or("");
        if let Some(previous) = revisions.insert(wasm_name.to_string(), revision) {
            if previous != revision {
                bail!("{wasm_name} is shared by different revisions: {previous} and {revision}");
            }
        }
    }

    let mut candidates = Vec::new();
    let mut seen = HashSet::new();
    for (id, info) in &toml.parsers {
        let default_name = format!("tree-sitter-{id}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_name);
        if !wanted.is_empty() && !wanted.contains(id.as_str()) && !wanted.contains(wasm_name) {
            continue;
        }
        if seen.insert(wasm_name.to_string()) {
            candidates.push(wasm_name.to_string());
        }
    }

    if force {
        println!("{}", candidates.join(" "));
        return Ok(());
    }

    let mut checks = Vec::with_capacity(candidates.len());
    for wasm_name in candidates {
        let languages = packaged_languages(&toml, &wasm_name)?;
        checks.push(ReleaseCandidate {
            definition: language_definition_hash(&toml, &wasm_name, &languages)?,
            with_other_queries: Vec::new(),
            awaits_queries: false,
            npm_package: format!("@lumis-sh/wasm-{}", wasm_package_suffix(&wasm_name)),
            wasm_name,
        });
    }

    let packages: Vec<String> = checks.iter().map(|c| c.npm_package.clone()).collect();
    let packuments = fetch_packuments(&packages);
    let no_hex: Vec<_> = checks.iter().map(|_| Ok(None)).collect();
    let checks = with_other_queries(&toml, checks, &packuments, &no_hex, &series)?;

    let mut needed = Vec::new();
    for (candidate, packument) in checks.iter().zip(packuments) {
        let packument = packument?;
        let published = std::iter::once(&candidate.definition)
            .chain(&candidate.with_other_queries)
            .any(|definition| {
                packument
                    .as_ref()
                    .is_some_and(|p| published_for_definition(p, definition, &series))
            });
        if !published {
            eprintln!(
                "Need to publish {} for {}",
                candidate.npm_package, candidate.definition
            );
            needed.push(candidate.wasm_name.clone());
        }
    }

    println!("{}", needed.join(" "));
    Ok(())
}

/// Write the Hex package for `name` from the npm package `stage_wasm` staged.
///
/// Deliberately reads `tmp/wasm/publish/<wasm>/`, the directory npm publishes,
/// rather than rebuilding or re-deriving anything. One build produces one
/// parser, and both registries receive that exact file — so "the Hex package
/// and the npm package agree" is a property of the pipeline rather than
/// something to verify after the fact. The digest check below is belt and
/// braces: it fails if the two ever stop being the same bytes.
///
/// # Errors
/// Fails when the npm package has not been staged, or when the parser does not
/// match the digest its own manifest declares.
fn stage_hex_wasm(name: &str) -> Result<()> {
    let toml = read_languages_toml()?;
    let (parser_name, info) = find_parser(&toml, name)?;

    let default_wasm_name = format!("tree-sitter-{parser_name}");
    let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_wasm_name);
    let suffix = wasm_package_suffix(wasm_name);

    let npm = format!("tmp/wasm/publish/{wasm_name}");
    let manifest_path = format!("{npm}/lumis.json");
    if !Path::new(&manifest_path).exists() {
        bail!(
            "ERROR: {manifest_path} not found. Run 'mise run wasm-publish-prepare {wasm_name}' first."
        );
    }

    let manifest_bytes = fs::read(&manifest_path)?;
    let package: LanguagePackage = serde_json::from_slice(&manifest_bytes)?;
    let wasm_bytes = fs::read(format!("{npm}/{wasm_name}.wasm"))?;

    verify_staged_parser(wasm_name, &wasm_bytes, &package)?;

    let app_name = hex_app_name(wasm_name);
    let module_name = elixir_module_name(&app_name);

    let out = format!("tmp/wasm/hex/{app_name}");
    let _ = fs::remove_dir_all(&out);
    let parsers = format!("{out}/priv/parsers");
    fs::create_dir_all(&parsers)?;

    // The layout `Lumis.Packages` reads: the manifest under the package suffix,
    // and the parser under the content-addressed name the store resolves.
    fs::write(format!("{parsers}/{suffix}.lumis.json"), &manifest_bytes)?;
    fs::write(
        format!("{parsers}/{}", parser_filename(&package)),
        &wasm_bytes,
    )?;

    fs::copy(format!("{npm}/LICENSE"), format!("{out}/LICENSE"))?;

    let languages_text = package
        .languages
        .keys()
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    write_hex_mix(
        &out,
        &npm,
        (&module_name, &app_name),
        &package,
        &languages_text,
        info.git.as_deref().unwrap_or(""),
    )?;

    // Its own README rather than npm's: that one is titled with the npm package
    // name and sends the reader to a CDN, neither of which helps someone
    // looking at this on hex.pm.
    let readme = render_template(
        "templates/wasm/hex.README.md.template",
        &[
            ("app_name", &app_name),
            (
                "hex_requirement",
                &hex_series_requirement(&package.version)?,
            ),
            ("lumis_requirement", &elixir_lumis_requirement()?),
            ("languages_text", &languages_text),
            ("git_url", info.git.as_deref().unwrap_or("")),
            ("upstream_version", info.version.as_deref().unwrap_or("")),
            ("rev", info.rev.as_deref().unwrap_or("")),
            (
                "tree_sitter_cli_version",
                &run_cmd("tree-sitter --version")
                    .unwrap_or_default()
                    .replace("tree-sitter ", ""),
            ),
        ],
    )?;
    fs::write(format!("{out}/README.md"), readme)?;

    println!("{app_name} {} -> {out}", package.version);
    Ok(())
}

/// Write the Hex meta-package for a bundle at the version `wasm-bundles.json`
/// records for Hex.
///
/// No bytes. `bundle_full` would be on the order of 100 MB as a single package
/// and is a few hundred bytes as a list of dependencies.
///
/// # Errors
/// Fails when languages.toml declares no such bundle, or its description is one
/// Hex would refuse.
fn stage_hex_bundle(name: &str) -> Result<()> {
    let bundle = find_bundle(name)?;
    let version = recorded_bundle_version(BundleRegistry::Hex, name)?;
    let app_name = bundle_app(name);
    let description = bundle_description(name);
    check_hex_description(&app_name, &description)?;

    let members = bundle.release(BundleRegistry::Hex, &version).dependencies;
    let deps = members
        .iter()
        .map(|(app, requirement)| format!("      {{:{app}, \"{requirement}\"}}"))
        .collect::<Vec<_>>()
        .join(",\n");
    let languages_text = members
        .keys()
        .map(|app| app.trim_start_matches("lumis_wasm_"))
        .collect::<Vec<_>>()
        .join(", ");

    let out = format!("tmp/wasm/hex/{app_name}");
    let _ = fs::remove_dir_all(&out);
    fs::create_dir_all(&out)?;

    fs::copy("templates/wasm/LICENSE", format!("{out}/LICENSE"))?;

    let readme = render_template(
        "templates/wasm/hex.bundle.README.md.template",
        &[
            ("app_name", &app_name),
            ("hex_requirement", &hex_series_requirement(&version)?),
            ("lumis_requirement", &elixir_lumis_requirement()?),
            ("languages_text", &languages_text),
        ],
    )?;
    fs::write(format!("{out}/README.md"), readme)?;

    let mix = render_template(
        "templates/wasm/bundle.mix.exs.template",
        &[
            ("module_name", &elixir_module_name(&app_name)),
            ("app_name", &app_name),
            ("hex_version", &version),
            ("description", &description),
            ("deps", &deps),
        ],
    )?;
    fs::write(format!("{out}/mix.exs"), mix)?;

    println!("{app_name} {version} -> {out} ({} members)", members.len());
    Ok(())
}

/// What Hex refuses to build a package over.
const HEX_DESCRIPTION_LIMIT: usize = 300;

/// Refuse a description Hex will refuse, while the manifest is still in reach.
///
/// Hex enforces this at `mix hex.publish`, which in a release runs on a runner
/// after every parser has already been published — `lumis_wasm_bundle_full` hit
/// it at 865 characters and stopped there, with the registry half moved. Read
/// here it is a staging error naming the file to edit.
///
/// # Errors
/// Fails on a description over [`HEX_DESCRIPTION_LIMIT`] characters.
fn check_hex_description(manifest: &str, description: &str) -> Result<()> {
    let length = description.chars().count();
    ensure!(
        length <= HEX_DESCRIPTION_LIMIT,
        "{manifest} has a {length}-character description, and Hex stops the \
         package build over {HEX_DESCRIPTION_LIMIT}"
    );
    Ok(())
}

/// The `lumis_wasm_*` dependencies meaning what an npm parser package's
/// `@lumis-sh/wasm-*` ones mean: the grammars its languages require.
///
/// Sorted, because the generated `mix.exs` is read by people and a JSON object's
/// order is not something to inherit.
///
/// # Errors
/// Fails on a dependency that no parser package produces, or on a requirement
/// [`hex_requirement`] cannot translate.
fn hex_dependencies(
    dependencies: &serde_json::Map<String, serde_json::Value>,
) -> Result<Vec<(String, String)>> {
    let mut members = Vec::new();
    for (package_name, requirement) in dependencies {
        let requirement = requirement
            .as_str()
            .with_context(|| format!("{package_name} has no version requirement"))?;
        members.push((hex_member_app(package_name)?, hex_requirement(requirement)?));
    }
    members.sort();
    Ok(members)
}

/// The Hex application of a bundle member: `@lumis-sh/wasm-c-sharp` is
/// `lumis_wasm_c_sharp`.
fn hex_member_app(package_name: &str) -> Result<String> {
    let suffix = package_name
        .strip_prefix("@lumis-sh/wasm-")
        .with_context(|| format!("{package_name} is not a parser package"))?;
    Ok(format!("lumis_wasm_{}", suffix.replace('-', "_")))
}

/// A parser package's `mix.exs`, depending on what its npm counterpart does.
fn write_hex_mix(
    out: &str,
    npm: &str,
    (module_name, app_name): (&str, &str),
    package: &LanguagePackage,
    languages_text: &str,
    git_url: &str,
) -> Result<()> {
    let mix = render_template(
        "templates/wasm/mix.exs.template",
        &[
            ("module_name", module_name),
            ("app_name", app_name),
            ("hex_version", &package.version),
            ("languages_text", languages_text),
            ("git_url", git_url),
            ("deps", &staged_mix_deps(npm)?),
        ],
    )?;
    fs::write(format!("{out}/mix.exs"), mix)?;
    Ok(())
}

/// The Hex dependencies of the parser package staged for npm in `npm`: the
/// grammars its languages require, read off the same `package.json`, so both
/// registries bring the same companions.
///
/// Not the queries package. The npm parser package imports its entry from it;
/// on Hex, `lumis` reads `lumis_queries` itself and a parser package holds no
/// code that could.
fn staged_mix_deps(npm: &str) -> Result<String> {
    let package: serde_json::Value =
        serde_json::from_slice(&fs::read(format!("{npm}/package.json"))?)?;
    let mut dependencies = package
        .get("dependencies")
        .and_then(serde_json::Value::as_object)
        .cloned()
        .unwrap_or_default();
    dependencies.remove(queries_package::NPM_PACKAGE);
    Ok(mix_deps(&hex_dependencies(&dependencies)?))
}

/// The inside of a parser package's `deps` list: nothing when it needs nothing.
fn mix_deps(dependencies: &[(String, String)]) -> String {
    if dependencies.is_empty() {
        return String::new();
    }
    let lines = dependencies
        .iter()
        .map(|(app, requirement)| format!("      {{:{app}, \"{requirement}\"}}"))
        .collect::<Vec<_>>()
        .join(",\n");
    format!("\n{lines}\n    ")
}

/// The Hex requirement meaning what an npm one means.
///
/// Not a rewrite of the prefix: the two spell overlapping but different things,
/// and `~> 1.2.3` silently narrows `^1.2.3` from "below 2.0.0" to "below
/// 1.3.0". They coincide only below 1.0, which is where every parser is today
/// and is exactly why this would have gone unnoticed until it mattered.
///
/// # Errors
/// Fails on a requirement with no equivalent, rather than publishing a bundle
/// that means something the npm one does not.
fn hex_requirement(npm: &str) -> Result<String> {
    let exact = |version: &str| -> Result<(u64, u64, u64)> {
        let mut parts = version.split('.');
        let mut next = || -> Result<u64> {
            parts
                .next()
                .and_then(|part| part.parse().ok())
                .with_context(|| format!("{npm} is not a version this can translate"))
        };
        let parsed = (next()?, next()?, next()?);
        if parts.next().is_some() {
            bail!("{npm} is not a version this can translate");
        }
        Ok(parsed)
    };

    if let Some(version) = npm.strip_prefix('^') {
        let (major, minor, patch) = exact(version)?;

        // npm moves the breaking digit left as the version approaches zero, and
        // `~>` does not follow it, so each case needs its own bounds.
        if major == 0 && minor == 0 {
            // `^0.0.3` is patch-locked; `~> 0.0.3` would run to 0.1.0.
            return Ok(format!(">= {version} and < 0.0.{}", patch + 1));
        }
        if major == 0 {
            // `^0.26.0` and `~> 0.26.0` both stop below 0.27.0.
            return Ok(format!("~> {version}"));
        }
        // `~>` with three parts stops below X.(Y+1).0, so adding an upper bound
        // to it narrows rather than widens: the two intersect at the lower one.
        Ok(format!(">= {version} and < {}.0.0", major + 1))
    } else if let Some(version) = npm.strip_prefix('~') {
        exact(version)?;
        Ok(format!("~> {version}"))
    } else {
        // Bare in npm is exact, and `~>` is not.
        exact(npm)?;
        Ok(format!("== {npm}"))
    }
}

/// `lumis_wasm_json` as `LumisWasmJson`.
fn elixir_module_name(app_name: &str) -> String {
    app_name
        .split('_')
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect()
}

/// Fail unless `bytes` are the parser the manifest beside them describes.
///
/// The guarantee the Hex package rests on: it is staged from what npm ships, so
/// a mismatch means the two came from different builds and one of them is not
/// the artifact that was reviewed.
fn verify_staged_parser(wasm_name: &str, bytes: &[u8], package: &LanguagePackage) -> Result<()> {
    let actual = sha256_hex(bytes);
    if actual != package.parser.sha256 {
        bail!(
            "ERROR: {wasm_name}.wasm does not match the manifest staged beside it\n  \
             manifest {}\n  file     {actual}",
            package.parser.sha256
        );
    }
    Ok(())
}

/// The Hex application name for a parser.
///
/// Hex application names are atoms: lowercase with underscores, so a package
/// like `embedded-template` cannot keep its hyphen.
fn hex_app_name(wasm_name: &str) -> String {
    format!(
        "lumis_wasm_{}",
        wasm_package_suffix(wasm_name).replace('-', "_")
    )
}

fn wasm_package_suffix(wasm_name: &str) -> &str {
    wasm_name.strip_prefix("tree-sitter-").unwrap_or(wasm_name)
}

/// Fill a template's `{placeholder}` tokens, failing on one left unfilled.
///
/// These files are rendered only while publishing, so a typo or a placeholder
/// added to a template and nowhere else reaches hex.pm and npm as literal
/// `{hex_requirement}` in a README nobody reads again.
///
/// # Errors
/// Fails when the template cannot be read, or when the rendered output still
/// holds a `{lower_snake_case}` token.
fn render_template(path: &str, values: &[(&str, &str)]) -> Result<String> {
    let mut rendered = fs::read_to_string(path)?;
    for (key, value) in values {
        rendered = rendered.replace(&format!("{{{key}}}"), value);
    }
    if let Some(name) = leftover_placeholder(&rendered) {
        bail!("{path} has no value for {{{name}}}");
    }
    Ok(rendered)
}

/// The first `{lower_snake_case}` token in `rendered`, if any.
///
/// Every other brace these templates carry — Elixir's `%{}` and `{:dep, "..."}`,
/// JSON objects — holds something outside that alphabet, so it is left alone.
fn leftover_placeholder(rendered: &str) -> Option<&str> {
    let mut rest = rendered;
    while let Some(open) = rest.find('{') {
        rest = &rest[open + 1..];
        let close = rest.find('}')?;
        let name = &rest[..close];
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_lowercase() || c == '_') {
            return Some(name);
        }
    }
    None
}

/// The Hex requirement for a package of `version`, bounded to its own series.
///
/// Three components rather than the two a reader expects from `~> 0.26`, which
/// in Hex runs to 1.0.0. A parser package's minor is its Tree-sitter series, and
/// `lumis_wasm_runtime` refuses to load a package outside the one series it was
/// built for, so the looser requirement lets Mix resolve a parser that then
/// fails at highlight time. `~> 0.26.0` is the range the runtime accepts,
/// spelled in Hex.
///
/// # Errors
/// Fails on a version whose major and minor are not numbers.
fn hex_series_requirement(version: &str) -> Result<String> {
    let mut parts = version.split('.');
    let mut number = || -> Result<u64> {
        parts
            .next()
            .and_then(|part| part.parse().ok())
            .with_context(|| format!("{version} is not a version a requirement can be built from"))
    };
    let (major, minor) = (number()?, number()?);
    Ok(format!("{major}.{minor}.0"))
}

/// The `lumis` requirement a generated README installs alongside a parser.
///
/// Read from the Elixir package in this repository rather than written into the
/// templates, so the install snippet on ~120 published packages does not have to
/// be remembered when Lumis releases a minor.
///
/// # Errors
/// Fails when `mix.exs` no longer carries a `@version` attribute, rather than
/// publishing a README that names a version nobody has.
fn elixir_lumis_requirement() -> Result<String> {
    let path = "packages/elixir/lumis/mix.exs";
    let mix = fs::read_to_string(path)?;
    let version = mix
        .split_once("@version \"")
        .and_then(|(_, rest)| rest.split_once('"'))
        .map(|(version, _)| version)
        .with_context(|| format!("{path} has no @version attribute"))?;
    let mut parts = version.split('.');
    let mut number = || -> Result<u64> {
        parts
            .next()
            .and_then(|part| part.parse().ok())
            .with_context(|| format!("{path} declares @version \"{version}\""))
    };
    let (major, minor) = (number()?, number()?);
    Ok(format!("{major}.{minor}"))
}

#[cfg(test)]
mod bundle_release_tests {
    use super::*;

    const C: &str = "@lumis-sh/wasm-c";
    const CSS: &str = "@lumis-sh/wasm-css";
    const HURL: &str = "@lumis-sh/wasm-hurl";

    fn package(name: &str) -> BundlePackage {
        BundlePackage::parse(name).unwrap()
    }

    /// `members` are npm package names; each exports one language of its name.
    fn bundle(name: &str, members: &[&str]) -> Bundle {
        Bundle {
            name: name.to_string(),
            format: 3,
            series: "0.26".to_string(),
            languages: members
                .iter()
                .map(|member| {
                    let id = member.strip_prefix("@lumis-sh/wasm-").unwrap();
                    BundleLanguage {
                        id: id.to_string(),
                        aliases: Vec::new(),
                        wasm_name: format!("tree-sitter-{id}"),
                    }
                })
                .collect(),
        }
    }

    /// Spelled out rather than derived, so a wrong translation is caught here.
    fn npm_release(version: &str, members: &[&str]) -> BundleRelease {
        BundleRelease {
            version: version.to_string(),
            bundle_format: Some(3),
            dependencies: members
                .iter()
                .map(|member| ((*member).to_string(), "^0.26.0".to_string()))
                .collect(),
        }
    }

    /// Spelled out rather than derived, so a wrong translation is caught here.
    fn hex_release(version: &str, apps: &[&str]) -> BundleRelease {
        BundleRelease {
            version: version.to_string(),
            bundle_format: None,
            dependencies: apps
                .iter()
                .map(|app| ((*app).to_string(), "~> 0.26.0".to_string()))
                .collect(),
        }
    }

    fn record(npm: &[(&str, BundleRelease)], hex: &[(&str, BundleRelease)]) -> BundleRecord {
        let entries = |releases: &[(&str, BundleRelease)]| {
            releases
                .iter()
                .map(|(name, release)| ((*name).to_string(), release.clone()))
                .collect()
        };
        BundleRecord {
            npm: entries(npm),
            hex: entries(hex),
        }
    }

    fn versions(list: &[&str]) -> Vec<String> {
        list.iter().map(|version| (*version).to_string()).collect()
    }

    fn next(
        name: &str,
        record: &BundleRecord,
        bundles: &[Bundle],
        published: &[&str],
    ) -> Option<String> {
        next_bundle_version(&package(name), record, bundles, &versions(published))
            .unwrap()
            .map(|version| version.to_string())
    }

    #[test]
    fn package_names_are_registry_then_bundle() {
        assert_eq!(
            package("npm-wasm-bundle-web-extra"),
            BundlePackage {
                registry: BundleRegistry::Npm,
                bundle: "web-extra".to_string()
            }
        );
        assert_eq!(
            package("hex-wasm-bundle-full").registry_name(),
            "lumis_wasm_bundle_full"
        );
        assert!(BundlePackage::parse("npm-lumis").is_err());
    }

    /// The registries are released apart: npm full went out at 0.1.4 while Hex
    /// took 0.1.5 and 0.1.6, so each one's next version is past its own.
    #[test]
    fn each_registry_takes_one_patch_past_its_own_highest_version() {
        let record = record(
            &[("full", npm_release("0.1.4", &[C]))],
            &[("full", hex_release("0.1.6", &["lumis_wasm_c"]))],
        );
        let grown = [bundle("full", &[C, HURL])];

        assert_eq!(
            next("npm-wasm-bundle-full", &record, &grown, &["0.1.3", "0.1.4"]).as_deref(),
            Some("0.1.5")
        );
        assert_eq!(
            next(
                "hex-wasm-bundle-full",
                &record,
                &grown,
                &["0.1.2", "0.1.5", "0.1.6"]
            )
            .as_deref(),
            Some("0.1.7")
        );
        assert_eq!(
            next("npm-wasm-bundle-full", &record, &grown, &["0.1.4", "0.1.8"]).as_deref(),
            Some("0.1.9"),
            "a version the record never saw is still taken"
        );
        assert_eq!(
            next("npm-wasm-bundle-full", &record, &grown, &["0.1.3"]).as_deref(),
            Some("0.1.5"),
            "a merged release that has not published yet still holds its version"
        );
        assert_eq!(
            next(
                "npm-wasm-bundle-web",
                &record,
                &[bundle("web", &[CSS])],
                &[]
            )
            .as_deref(),
            Some("0.1.0")
        );
    }

    /// `^0.1.4` and `~> 0.1.6` would take a smaller bundle as a patch, so a
    /// dropped member moves the breaking digit on both registries.
    #[test]
    fn dropping_a_member_takes_the_next_breaking_version() {
        let record = record(
            &[
                ("full", npm_release("0.1.4", &[C, HURL])),
                ("web", npm_release("1.2.3", &[CSS, C])),
            ],
            &[(
                "full",
                hex_release("0.1.6", &["lumis_wasm_c", "lumis_wasm_hurl"]),
            )],
        );
        let shrunk = [bundle("full", &[C]), bundle("web", &[CSS])];

        assert_eq!(
            next("npm-wasm-bundle-full", &record, &shrunk, &["0.1.5"]).as_deref(),
            Some("0.2.0")
        );
        assert_eq!(
            next("hex-wasm-bundle-full", &record, &shrunk, &[]).as_deref(),
            Some("0.2.0")
        );
        assert_eq!(
            next("npm-wasm-bundle-web", &record, &shrunk, &[]).as_deref(),
            Some("2.0.0")
        );
    }

    /// Ten language merges are one release: a package changes when its bundle
    /// differs from what its registry last got, however many pushes that took.
    #[test]
    fn a_package_changes_only_when_its_registry_would_get_something_else() {
        let record = record(
            &[("full", npm_release("0.1.4", &[C]))],
            &[("full", hex_release("0.1.6", &["lumis_wasm_c"]))],
        );
        let same = [bundle("full", &[C])];
        assert_eq!(next("npm-wasm-bundle-full", &record, &same, &[]), None);
        assert_eq!(
            next("hex-wasm-bundle-full", &record, &same, &[]),
            None,
            "Hex is compared in the requirements it was given"
        );

        let mut reformatted = bundle("full", &[C]);
        reformatted.format = 4;
        let reformatted = [reformatted];
        assert!(next("npm-wasm-bundle-full", &record, &reformatted, &[]).is_some());
        assert_eq!(
            next("hex-wasm-bundle-full", &record, &reformatted, &[]),
            None,
            "the format is what the npm entry exports, which Hex does not ship"
        );

        let mut moved = bundle("full", &[C]);
        moved.series = "0.27".to_string();
        for bundle in [moved, bundle("full", &[C, HURL])] {
            let bundles = [bundle];
            assert!(next("npm-wasm-bundle-full", &record, &bundles, &[]).is_some());
            assert!(next("hex-wasm-bundle-full", &record, &bundles, &[]).is_some());
        }
    }

    #[test]
    fn preparing_records_only_that_package() {
        let record = record(
            &[
                ("full", npm_release("0.1.4", &[C])),
                ("web", npm_release("0.1.3", &[CSS])),
            ],
            &[("full", hex_release("0.1.6", &["lumis_wasm_c"]))],
        );
        let bundles = [bundle("full", &[C, HURL]), bundle("web", &[CSS])];

        let prepared =
            prepare_bundle_record(&record, &package("npm-wasm-bundle-full"), &bundles, "0.1.5")
                .unwrap();
        let mut expected = record.clone();
        expected
            .npm
            .insert("full".to_string(), npm_release("0.1.5", &[C, HURL]));
        assert_eq!(prepared, expected);

        let prepared = prepare_bundle_record(
            &prepared,
            &package("hex-wasm-bundle-full"),
            &bundles,
            "0.1.7",
        )
        .unwrap();
        assert_eq!(
            prepared.hex["full"],
            hex_release("0.1.7", &["lumis_wasm_c", "lumis_wasm_hurl"])
        );
        assert!(prepare_bundle_record(
            &prepared,
            &package("npm-wasm-bundle-full"),
            &bundles,
            "0.1.6"
        )
        .is_err());
    }

    /// A bundle released ahead of its members cannot be installed, so the check
    /// names each member its own registry is missing, and only that registry.
    #[test]
    fn a_member_missing_from_its_registry_fails_the_check() {
        let mut published = HashMap::from([
            (C.to_string(), versions(&["0.26.1"])),
            (HURL.to_string(), versions(&["0.25.3"])),
            ("lumis_wasm_c".to_string(), versions(&["0.26.1"])),
        ]);
        let npm = npm_release("0.1.5", &[C, HURL]);
        let hex = hex_release("0.1.7", &["lumis_wasm_c", "lumis_wasm_hurl"]);

        assert_eq!(
            unpublished_members(BundleRegistry::Npm, &npm, &published).unwrap(),
            ["@lumis-sh/wasm-hurl ^0.26.0"]
        );
        assert_eq!(
            unpublished_members(BundleRegistry::Hex, &hex, &published).unwrap(),
            ["lumis_wasm_hurl ~> 0.26.0"]
        );

        published.insert(HURL.to_string(), versions(&["0.25.3", "0.26.2"]));
        published.insert("lumis_wasm_hurl".to_string(), versions(&["0.27.0"]));
        assert_eq!(
            unpublished_members(BundleRegistry::Npm, &npm, &published).unwrap(),
            [] as [String; 0]
        );
        assert_eq!(
            unpublished_members(BundleRegistry::Hex, &hex, &published).unwrap(),
            ["lumis_wasm_hurl ~> 0.26.0"],
            "0.27.0 is outside ~> 0.26.0"
        );
    }

    /// The Hex check reads the requirements `hex_requirement` writes, so each
    /// has to mean what the npm range it came from means.
    #[test]
    fn a_hex_requirement_means_the_npm_range_it_was_written_from() {
        let candidates = [
            "0.0.3", "0.0.4", "0.26.0", "0.26.9", "0.27.0", "1.2.3", "1.2.9", "1.3.0", "2.0.0",
        ];
        // The semver crate reads a bare version as a caret; npm reads it as exact.
        for (npm, meaning) in [
            ("^0.0.3", "^0.0.3"),
            ("^0.26.0", "^0.26.0"),
            ("^1.2.3", "^1.2.3"),
            ("~1.2.3", "~1.2.3"),
            ("1.2.3", "=1.2.3"),
        ] {
            let npm_range = semver::VersionReq::parse(meaning).unwrap();
            let hex_range = hex_version_req(&hex_requirement(npm).unwrap()).unwrap();
            for candidate in candidates {
                let version = semver::Version::parse(candidate).unwrap();
                assert_eq!(
                    hex_range.matches(&version),
                    npm_range.matches(&version),
                    "{npm} and {candidate}"
                );
            }
        }
    }

    /// Merging a release whose check is still red must not publish ahead of its
    /// members, and a re-run once they are out publishes only what is missing.
    #[test]
    fn the_tag_publishes_only_a_current_release_whose_members_are_out() {
        let record = record(
            &[("full", npm_release("0.1.5", &[C, HURL]))],
            &[(
                "full",
                hex_release("0.1.7", &["lumis_wasm_c", "lumis_wasm_hurl"]),
            )],
        );
        let bundles = [bundle("full", &[C, HURL])];
        let mut members = HashMap::from([
            (C.to_string(), versions(&["0.26.1"])),
            ("lumis_wasm_c".to_string(), versions(&["0.26.1"])),
            ("lumis_wasm_hurl".to_string(), versions(&["0.26.0"])),
        ]);
        let publishes = |name: &str, version: &str, published: &[&str], members: &_| {
            bundle_publishes(
                &package(name),
                version,
                &record,
                &bundles,
                &versions(published),
                members,
            )
        };

        let error = publishes("npm-wasm-bundle-full", "0.1.5", &["0.1.4"], &members)
            .unwrap_err()
            .to_string();
        assert!(error.contains("@lumis-sh/wasm-hurl ^0.26.0"), "{error}");
        assert!(publishes("hex-wasm-bundle-full", "0.1.7", &["0.1.6"], &members).unwrap());

        members.insert(HURL.to_string(), versions(&["0.26.0"]));
        assert!(publishes("npm-wasm-bundle-full", "0.1.5", &["0.1.4"], &members).unwrap());
        assert!(!publishes("npm-wasm-bundle-full", "0.1.5", &["0.1.5"], &members).unwrap());
        assert!(publishes("npm-wasm-bundle-full", "0.1.6", &[], &members).is_err());
    }

    /// `main` moved between the pull request's last update and its merge, so this
    /// commit generates members the check never saw.
    #[test]
    fn a_bundle_that_no_longer_matches_its_release_is_not_published() {
        let record = record(&[("full", npm_release("0.1.5", &[C]))], &[]);
        let members = HashMap::from([(C.to_string(), versions(&["0.26.1"]))]);

        let error = bundle_publishes(
            &package("npm-wasm-bundle-full"),
            "0.1.5",
            &record,
            &[bundle("full", &[C, HURL])],
            &[],
            &members,
        )
        .unwrap_err()
        .to_string();
        assert!(
            error.contains("changed after 0.1.5 was prepared"),
            "{error}"
        );
    }

    /// `release-version` reads the record with jq and `release-prepare` rewrites
    /// it, so it stays in the form that writes, and both registries know every
    /// bundle.
    #[test]
    fn the_committed_record_is_what_prepare_writes() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../wasm-bundles.json");
        let text = fs::read_to_string(path).expect("wasm-bundles.json should be readable");
        let record: BundleRecord =
            serde_json::from_str(&text).expect("wasm-bundles.json should parse");

        assert_eq!(serde_json::to_string_pretty(&record).unwrap() + "\n", text);
        assert_eq!(
            record.npm.keys().collect::<Vec<_>>(),
            record.hex.keys().collect::<Vec<_>>()
        );
        for (name, release) in record.npm.iter().chain(&record.hex) {
            semver::Version::parse(&release.version)
                .unwrap_or_else(|_| panic!("{name} has version {:?}", release.version));
        }
    }
}

#[cfg(test)]
mod hex_wasm_tests {
    use super::*;

    fn packument(versions: &[(&str, &str)]) -> Value {
        json!({
            "versions": versions.iter().map(|(version, hash)| {
                (version.to_string(), json!({
                    "lumis": {
                        "definitionHash": hash,
                        "treeSitter": "0.26",
                        "formatVersion": PACKAGE_FORMAT_VERSION,
                    }
                }))
            }).collect::<serde_json::Map<_, _>>()
        })
    }

    /// The bug this resolution exists to prevent: asking to publish the
    /// registry that is behind used to compute a *new* version, releasing
    /// something that had not changed to the registry that was already current.
    #[test]
    fn a_published_definition_keeps_the_version_it_went_out_under() {
        let published = packument(&[("0.26.2", "old"), ("0.26.3", "current")]);

        assert_eq!(
            version_for_definition(&published, "current", "0.26"),
            Some("0.26.3".to_string()),
            "the definition is already out as 0.26.3, so that is the version"
        );
    }

    #[test]
    fn a_definition_nobody_has_takes_the_next_patch() {
        let published = packument(&[("0.26.2", "old"), ("0.26.3", "older")]);

        assert_eq!(version_for_definition(&published, "new", "0.26"), None);
        assert_eq!(next_patch("0.26", Some(&published), &[]), "0.26.4");
    }

    /// Either registry having used a patch rules it out, or the two would
    /// disagree about what that version contains.
    #[test]
    fn the_next_patch_clears_both_registries() {
        let published = packument(&[("0.26.3", "a")]);
        let hex = vec!["0.26.1".to_string(), "0.26.9".to_string()];

        assert_eq!(next_patch("0.26", Some(&published), &hex), "0.26.10");
        assert_eq!(next_patch("0.26", None, &hex), "0.26.10");
        assert_eq!(next_patch("0.26", None, &[]), "0.26.0");
    }

    #[test]
    fn separators_alone_do_not_filter() {
        assert!(filter_parsers("").is_empty());
        assert!(filter_parsers(" , ").is_empty());
        assert_eq!(filter_parsers(" json , elixir ").len(), 2);
    }

    /// What npm holds for one parser version: its definition and format.
    fn parser_version(definition: &str, format: u32) -> Value {
        json!({
            "lumis": {
                "definitionHash": definition,
                "treeSitter": "0.26",
                "formatVersion": format,
            },
        })
    }

    /// Plans one parser, `@lumis-sh/wasm-markdown`, against npm and Hex as
    /// given, where `hex_definition` is what Hex's newest release ships.
    fn plan_markdown(
        npm: Value,
        hex: &[&str],
        hex_definition: Option<&str>,
        definition: &str,
    ) -> Vec<ReleasePlanEntry> {
        plan_markdown_with_other_queries(npm, hex, hex_definition, definition, &[])
    }

    /// As [`plan_markdown`], where `with_other_queries` are the definitions of
    /// published releases that hold this parser with other queries.
    fn plan_markdown_with_other_queries(
        npm: Value,
        hex: &[&str],
        hex_definition: Option<&str>,
        definition: &str,
        with_other_queries: &[&str],
    ) -> Vec<ReleasePlanEntry> {
        plan_markdown_candidate(
            npm,
            hex,
            hex_definition,
            definition,
            with_other_queries,
            false,
        )
        .parsers
    }

    /// As [`plan_markdown_with_other_queries`], where `awaits_queries` says no
    /// queries release ships the parser's languages yet.
    fn plan_markdown_candidate(
        npm: Value,
        hex: &[&str],
        hex_definition: Option<&str>,
        definition: &str,
        with_other_queries: &[&str],
        awaits_queries: bool,
    ) -> ReleasePlan {
        let candidate = ReleaseCandidate {
            wasm_name: "tree-sitter-markdown".to_string(),
            npm_package: "@lumis-sh/wasm-markdown".to_string(),
            definition: definition.to_string(),
            with_other_queries: with_other_queries.iter().map(ToString::to_string).collect(),
            awaits_queries,
        };
        let registry = HashMap::from([(
            "lumis_wasm_markdown".to_string(),
            hex.iter().map(|v| (*v).to_string()).collect(),
        )]);
        plan_parsers(
            vec![candidate],
            vec![Ok(Some(packument_of(npm)))],
            vec![Ok(hex_definition.map(str::to_string))],
            &registry,
            "0.26",
        )
        .expect("the plan should resolve")
    }

    fn packument_of(versions: Value) -> Value {
        json!({ "versions": versions })
    }

    /// The npm package of a new language imports a queries file no release
    /// has, so installing it fails until one does. Hex cannot go ahead: a
    /// parser job with nothing for npm stages Hex from the package npm has.
    #[test]
    fn a_parser_no_queries_release_ships_publishes_nowhere_until_one_does() {
        let new = plan_markdown_candidate(json!({}), &[], None, "d", &[], true);
        assert!(new.parsers.is_empty(), "neither registry gets it yet");
        assert_eq!(new.awaiting_queries, ["@lumis-sh/wasm-markdown 0.26.0"]);

        let released = plan_markdown_candidate(json!({}), &[], None, "d", &[], false);
        assert_eq!(released.parsers.len(), 1);
        assert_eq!(released.parsers[0].version, "0.26.0");
        assert!(released.parsers[0].npm);
        assert!(released.parsers[0].hex);
        assert_eq!(released.awaiting_queries, Vec::<String>::new());
    }

    /// A package that gains a language keeps the releases both registries
    /// have until the queries release is out. A package npm is not missing
    /// waits for nothing, so Hex still gets a version npm already has.
    #[test]
    fn a_published_parser_that_gains_a_language_keeps_its_releases_meanwhile() {
        let npm = || json!({ "0.26.3": parser_version("d", PACKAGE_FORMAT_VERSION) });

        let gained = plan_markdown_candidate(npm(), &["0.26.3"], Some("d"), "e", &[], true);
        assert!(gained.parsers.is_empty(), "neither registry gets it yet");
        assert_eq!(gained.awaiting_queries, ["@lumis-sh/wasm-markdown 0.26.4"]);

        let current = plan_markdown_candidate(npm(), &["0.26.3"], Some("d"), "d", &[], true);
        assert!(current.parsers.is_empty(), "npm and Hex both have it");
        assert_eq!(current.awaiting_queries, Vec::<String>::new());

        let hex_behind = plan_markdown_candidate(npm(), &["0.26.2"], Some("c"), "d", &[], true);
        assert_eq!(hex_behind.parsers.len(), 1);
        assert_eq!(hex_behind.parsers[0].version, "0.26.3");
        assert!(hex_behind.parsers[0].hex, "staged from the package npm has");
        assert!(!hex_behind.parsers[0].npm);
        assert_eq!(hex_behind.awaiting_queries, Vec::<String>::new());
    }

    /// A format change that reaches only the npm entry, as `formatVersion` 4
    /// did, must not hand Hex a release with nothing new in it.
    #[test]
    fn an_npm_only_format_change_leaves_hex_alone() {
        let npm = json!({ "0.26.3": parser_version("d", PACKAGE_FORMAT_VERSION - 1) });

        let plan = plan_markdown(npm, &["0.26.3"], Some("d"), "d");

        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].version, "0.26.4");
        assert!(plan[0].npm, "npm takes the new format");
        assert!(
            !plan[0].hex,
            "Hex already ships this parser and these queries"
        );
        assert!(!plan[0].from_hex, "Hex has no 0.26.4 to stage npm from");
        assert_eq!(
            plan[0].from_npm.as_deref(),
            Some("0.26.3"),
            "npm already ships this parser, in the older format"
        );
    }

    /// The newest version that ships the parser is the one its users have. A
    /// version with other queries or another grammar revision is another
    /// definition, and a parser nothing has published has to be built.
    #[test]
    fn a_parser_is_reused_only_from_a_version_that_ships_its_definition() {
        let older_format = PACKAGE_FORMAT_VERSION - 1;
        let npm = json!({
            "0.26.2": parser_version("d", older_format - 1),
            "0.26.3": parser_version("d", older_format),
            "0.26.4": parser_version("other", older_format),
        });
        let plan = plan_markdown(npm, &["0.26.4"], Some("d"), "d");
        assert_eq!(plan[0].version, "0.26.5");
        assert_eq!(plan[0].from_npm.as_deref(), Some("0.26.3"));

        let moved = json!({ "0.26.3": parser_version("d", PACKAGE_FORMAT_VERSION) });
        let plan = plan_markdown(moved, &["0.26.3"], Some("d"), "e");
        assert!(plan[0].npm);
        assert_eq!(plan[0].from_npm, None, "a new definition is built");

        let unpublished = plan_markdown(json!({}), &[], None, "d");
        assert_eq!(unpublished[0].from_npm, None);

        let on_hex = json!({ "0.26.0": parser_version("d", older_format) });
        let plan = plan_markdown(on_hex, &["0.26.0", "0.26.1"], Some("d"), "d");
        assert!(plan[0].from_hex);
        assert_eq!(
            plan[0].from_npm, None,
            "one source: Hex has the version npm is about to get"
        );
    }

    /// A prerelease is not a release, a deprecated version is one its
    /// publisher warns against, and a package published for another
    /// Tree-sitter series is not this one's. A parser left with no version to
    /// take from is built.
    #[test]
    fn a_parser_is_not_reused_from_a_version_nobody_should_install() {
        let older_format = PACKAGE_FORMAT_VERSION - 1;
        let reused = |npm: Value| plan_markdown(npm, &[], None, "d")[0].from_npm.clone();

        let prerelease = json!({ "0.26.3-rc.1": parser_version("d", older_format) });
        assert_eq!(reused(prerelease), None);

        let mut deprecated = parser_version("d", older_format);
        deprecated["deprecated"] = json!("this version ships a broken parser");
        assert_eq!(reused(json!({ "0.26.3": deprecated.clone() })), None);

        let mut another_series = parser_version("d", older_format);
        another_series["lumis"]["treeSitter"] = json!("0.25");
        assert_eq!(reused(json!({ "0.26.3": another_series.clone() })), None);

        let beside_a_release = json!({
            "0.26.2": parser_version("d", older_format),
            "0.26.3": deprecated,
            "0.26.4": another_series,
            "0.26.5-rc.1": parser_version("d", older_format),
        });
        assert_eq!(reused(beside_a_release).as_deref(), Some("0.26.2"));
    }

    /// Once npm has the new format, the parser is settled: planning it again
    /// must not keep offering Hex the version it skipped.
    #[test]
    fn a_skipped_hex_version_stays_skipped() {
        let npm = json!({
            "0.26.3": parser_version("d", PACKAGE_FORMAT_VERSION - 1),
            "0.26.4": parser_version("d", PACKAGE_FORMAT_VERSION),
        });

        assert!(plan_markdown(npm, &["0.26.3"], Some("d"), "d").is_empty());
    }

    #[test]
    fn what_hex_ships_changing_publishes_to_hex() {
        let npm = || json!({ "0.26.3": parser_version("d", PACKAGE_FORMAT_VERSION) });

        let new_definition = plan_markdown(npm(), &["0.26.3"], Some("d"), "e");
        assert!(new_definition[0].hex, "new parser or queries");

        let no_definition = plan_markdown(json!({}), &["0.26.3"], None, "d");
        assert!(
            no_definition[0].hex,
            "staged before packages carried a definition"
        );

        let not_on_hex = plan_markdown(npm(), &[], None, "d");
        assert!(not_on_hex[0].hex, "Hex has no release at all");
    }

    /// npm failed where Hex published, or npm has not caught up with a publish
    /// yet: Hex already ships the definition, so it gets nothing, and npm gets
    /// the version Hex has rather than a fresh one, staged from Hex's parser.
    /// Reading Hex through npm released the same definition to Hex again on
    /// every run.
    #[test]
    fn a_definition_only_hex_has_goes_to_npm_alone() {
        let npm = json!({ "0.26.0": parser_version("c", PACKAGE_FORMAT_VERSION) });

        let plan = plan_markdown(npm, &["0.26.0", "0.26.1"], Some("d"), "d");

        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].version, "0.26.1", "npm receives Hex's version");
        assert!(plan[0].npm);
        assert!(!plan[0].hex, "Hex already ships this definition");
        assert!(plan[0].from_hex, "a rebuild need not reproduce Hex's bytes");
        assert_eq!(plan[0].from_npm, None, "Hex's parser is this exact version");
    }

    /// Both registries hold the parser with the queries it was published
    /// with, and the queries package carries the new ones.
    #[test]
    fn a_query_change_alone_publishes_no_parser() {
        let npm = || json!({ "0.26.3": parser_version("before", PACKAGE_FORMAT_VERSION) });

        let plan = plan_markdown_with_other_queries(
            npm(),
            &["0.26.3"],
            Some("before"),
            "after",
            &["before"],
        );
        assert!(plan.is_empty(), "{plan:?}");

        let grammar_moved = plan_markdown(npm(), &["0.26.3"], Some("before"), "after");
        assert_eq!(grammar_moved.len(), 1, "nothing vouches for `before`");
        assert!(grammar_moved[0].npm && grammar_moved[0].hex);
    }

    /// Each registry is judged by its own release: the one that holds the
    /// parser gets nothing, and the other gets it.
    #[test]
    fn a_registry_that_lacks_the_parser_still_gets_it_after_a_query_change() {
        let npm = json!({ "0.26.3": parser_version("before", PACKAGE_FORMAT_VERSION) });
        let hex_behind = plan_markdown_with_other_queries(
            npm,
            &["0.26.2"],
            Some("older-grammar"),
            "after",
            &["before"],
        );
        assert_eq!(hex_behind[0].version, "0.26.3", "the version npm has");
        assert!(!hex_behind[0].npm);
        assert!(hex_behind[0].hex);

        let npm = json!({ "0.26.0": parser_version("older-grammar", PACKAGE_FORMAT_VERSION) });
        let npm_behind = plan_markdown_with_other_queries(
            npm,
            &["0.26.0", "0.26.1"],
            Some("before"),
            "after",
            &["before"],
        );
        assert_eq!(npm_behind[0].version, "0.26.1", "the version Hex has");
        assert!(npm_behind[0].npm);
        assert!(!npm_behind[0].hex);
        assert!(npm_behind[0].from_hex, "staged from Hex's parser");
    }

    /// A format change after a query change still reuses the parser npm has:
    /// the `.wasm` is the same one, whatever queries were packed beside it.
    #[test]
    fn a_format_change_reuses_a_parser_published_with_other_queries() {
        let older_format = PACKAGE_FORMAT_VERSION - 1;
        let npm = json!({
            "0.26.2": parser_version("after", older_format - 1),
            "0.26.3": parser_version("before", older_format),
        });

        let plan = plan_markdown_with_other_queries(
            npm,
            &["0.26.3"],
            Some("before"),
            "after",
            &["before"],
        );

        assert_eq!(plan[0].version, "0.26.4");
        assert!(plan[0].npm);
        assert!(!plan[0].hex);
        assert_eq!(
            plan[0].from_npm.as_deref(),
            Some("0.26.3"),
            "the newest version with this parser, not the older one with these queries"
        );
    }

    /// Queries that went back to what an older version shipped do not send the
    /// plan back to that version: the newest release with the parser is what a
    /// project has.
    #[test]
    fn the_newest_release_with_the_parser_is_the_current_one() {
        let npm = json!({
            "0.26.3": parser_version("after", PACKAGE_FORMAT_VERSION),
            "0.26.4": parser_version("before", PACKAGE_FORMAT_VERSION),
        });

        let plan = plan_markdown_with_other_queries(
            npm,
            &["0.26.3", "0.26.4"],
            Some("before"),
            "after",
            &["before"],
        );

        assert!(plan.is_empty(), "{plan:?}");
    }

    fn catalog() -> LanguagesToml {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        toml::from_str(&text).expect("languages.toml should parse")
    }

    /// A package as it was published: the hash of the languages it ships.
    fn published(
        toml: &LanguagesToml,
        wasm_name: &str,
        languages: PackagedLanguages,
    ) -> PublishedDefinition {
        PublishedDefinition {
            definition_hash: Some(
                language_definition_hash(toml, wasm_name, &languages).expect("hash"),
            ),
            languages,
        }
    }

    /// Markdown ships two languages and requires a grammar, so every part of a
    /// definition that is not query text is there to change.
    #[test]
    fn a_package_ships_the_parser_when_only_its_queries_differ() {
        fn markdown(toml: &mut LanguagesToml) -> &mut ParserInfo {
            toml.parsers
                .get_mut("markdown")
                .expect("markdown is in the catalog")
        }

        let wasm_name = "tree-sitter-markdown";
        let mut toml = catalog();
        let current = packaged_languages(&toml, wasm_name).expect("languages should load");
        assert!(current.len() > 1, "markdown and mdx share the parser");

        let mut other_queries = current.clone();
        for language in other_queries.values_mut() {
            language.highlights.push_str("\n(paragraph) @spell");
            language.injections.clear();
            language.brackets = "(_) @open".to_string();
        }
        let before = published(&toml, wasm_name, other_queries);
        assert_ne!(
            before.definition_hash,
            published(&toml, wasm_name, current.clone()).definition_hash,
            "the query text is part of the hash"
        );
        assert!(ships_parser(&toml, wasm_name, &before).expect("compared"));

        let mut one_language = current.clone();
        one_language
            .remove("mdx")
            .expect("mdx is a markdown language");
        let fewer = published(&toml, wasm_name, one_language);
        assert!(!ships_parser(&toml, wasm_name, &fewer).expect("compared"));
        assert_eq!(
            definition_with_queries(&toml, wasm_name, &fewer.languages).expect("compared"),
            None
        );

        let mut another_language = current;
        another_language.insert("dropped".to_string(), PackagedLanguage::default());
        let more = published(&toml, wasm_name, another_language);
        assert!(!ships_parser(&toml, wasm_name, &more).expect("compared"));

        let unhashed = PublishedDefinition {
            definition_hash: None,
            ..published(&toml, wasm_name, before.languages.clone())
        };
        assert!(!ships_parser(&toml, wasm_name, &unhashed).expect("compared"));

        markdown(&mut toml).aliases.push("zz-markdown".to_string());
        assert!(
            !ships_parser(&toml, wasm_name, &before).expect("compared"),
            "an alias is the package's, not a query's"
        );
        markdown(&mut toml).aliases.pop();
        assert!(ships_parser(&toml, wasm_name, &before).expect("compared"));

        markdown(&mut toml).requires.clear();
        assert!(
            !ships_parser(&toml, wasm_name, &before).expect("compared"),
            "a required grammar is a dependency of the package"
        );
    }

    /// A package imports each language it requires by name from that
    /// language's package. Published before a queries release ships the
    /// required language, it would import a name the released package lacks.
    #[test]
    fn a_parser_waits_for_the_queries_of_every_language_it_requires() {
        let waiting = |toml: &LanguagesToml, filter: &str, unreleased: &str| -> Vec<String> {
            release_candidates(toml, filter, |languages| !languages.contains(unreleased))
                .expect("candidates")
                .into_iter()
                .filter(|candidate| candidate.awaits_queries)
                .map(|candidate| candidate.wasm_name)
                .collect()
        };
        let mut toml = catalog();
        let all = "css,json,markdown,markdown_inline";

        assert_eq!(waiting(&toml, all, "css"), ["tree-sitter-css"]);
        assert_eq!(
            waiting(&toml, all, "markdown_inline"),
            ["tree-sitter-markdown", "tree-sitter-markdown_inline"],
            "markdown requires markdown_inline"
        );
        assert_eq!(waiting(&toml, all, "json"), ["tree-sitter-json"]);

        toml.parsers
            .get_mut("markdown_inline")
            .expect("markdown_inline is in the catalog")
            .requires = vec!["json".to_string()];
        assert_eq!(
            waiting(&toml, all, "json"),
            [
                "tree-sitter-json",
                "tree-sitter-markdown",
                "tree-sitter-markdown_inline"
            ],
            "markdown requires json through markdown_inline"
        );
        assert_eq!(
            waiting(&toml, "markdown", "json"),
            ["tree-sitter-markdown"],
            "a plan that names one parser still follows what it requires"
        );
    }

    #[test]
    fn a_grammar_revision_that_moved_is_another_parser() {
        let wasm_name = "tree-sitter-css";
        let mut toml = catalog();
        let languages = packaged_languages(&toml, wasm_name).expect("languages should load");
        let before = published(&toml, wasm_name, languages);
        assert!(ships_parser(&toml, wasm_name, &before).expect("compared"));

        toml.parsers
            .get_mut("css")
            .expect("css is in the catalog")
            .rev = Some("0000000000000000000000000000000000000000".to_string());

        assert!(!ships_parser(&toml, wasm_name, &before).expect("compared"));
    }

    #[test]
    fn a_published_definition_is_read_from_a_lumis_json() {
        let manifest = json!({
            "definitionHash": "d",
            "languages": { "css": { "aliases": ["style"], "highlights": "(comment) @comment" } },
        });
        let read = published_definition(manifest.to_string().as_bytes()).expect("read");
        assert_eq!(read.definition_hash.as_deref(), Some("d"));
        assert_eq!(read.languages["css"].highlights, "(comment) @comment");
        assert_eq!(read.languages["css"].aliases, ["style"]);

        let another_format = json!({ "definitionHash": "d", "languages": { "css": "queries" } });
        let read = published_definition(another_format.to_string().as_bytes()).expect("read");
        assert_eq!(read.definition_hash.as_deref(), Some("d"));
        assert!(
            read.languages.is_empty(),
            "languages this checkout cannot read"
        );

        assert!(published_definition(b"not json").is_err());
    }

    #[test]
    fn an_npm_tarball_definition_is_read_from_its_lumis_json() {
        let manifest = json!({ "definitionHash": "d", "languages": {} });
        let tarball = gzip_of(&tar_of(&[
            ("package/package.json", b"{}"),
            ("package/lumis.json", manifest.to_string().as_bytes()),
        ]));
        let read = npm_tarball_definition(&tarball).expect("read");
        assert_eq!(read.definition_hash.as_deref(), Some("d"));

        assert!(npm_tarball_definition(b"not a tarball").is_err());
    }

    /// A release whose manifest is missing or unreadable gets its parser
    /// published again. It must not stop the plan for every other parser.
    #[test]
    fn an_npm_release_with_no_readable_lumis_json_ships_no_parser() {
        let wasm_name = "tree-sitter-css";
        let toml = catalog();
        let languages = packaged_languages(&toml, wasm_name).expect("languages should load");
        let current = published(&toml, wasm_name, languages);
        let hash = current.definition_hash.clone().expect("a hash");
        let manifest = json!({ "languages": current.languages });

        let ships = |files: &[(&str, &[u8])]| {
            let tarball = gzip_of(&tar_of(files));
            let dist = json!({ "integrity": sha512_integrity(&tarball) });
            let release = NpmRelease {
                version: "0.26.3".to_string(),
                definition: &hash,
                dist: &dist,
            };
            let read = release.definition_in(&tarball).expect("read");
            ships_parser(&toml, wasm_name, &read).expect("compared")
        };

        assert!(ships(&[(
            "package/lumis.json",
            manifest.to_string().as_bytes()
        )]));
        assert!(!ships(&[("package/package.json", b"{}")]));
        assert!(!ships(&[("package/lumis.json", b"not json")]));

        let tarball = gzip_of(&tar_of(&[("package/package.json", b"{}")]));
        let dist = json!({ "integrity": sha512_integrity(b"another tarball") });
        let release = NpmRelease {
            version: "0.26.3".to_string(),
            definition: &hash,
            dist: &dist,
        };
        assert!(
            release.definition_in(&tarball).is_err(),
            "a tarball the registry did not record is an error, not a release to replace"
        );
    }

    /// The release whose tarball is read is the newest one in the series, a
    /// prerelease aside, and only when it says which definition it carries.
    #[test]
    fn the_newest_npm_release_is_the_one_read() {
        let mut packument = packument_of(json!({
            "0.25.9": parser_version("another-series", PACKAGE_FORMAT_VERSION),
            "0.26.3": parser_version("older", PACKAGE_FORMAT_VERSION),
            "0.26.10": parser_version("newest", PACKAGE_FORMAT_VERSION - 1),
            "0.26.11-rc.1": parser_version("prerelease", PACKAGE_FORMAT_VERSION),
        }));
        assert!(
            NpmRelease::newest(&packument, "0.26").is_none(),
            "a release with no tarball to read"
        );

        packument["versions"]["0.26.10"]["dist"] = json!({ "tarball": "https://example.test/t" });
        let newest = NpmRelease::newest(&packument, "0.26").expect("a release");
        assert_eq!(newest.version, "0.26.10");
        assert_eq!(newest.definition, "newest");

        packument["versions"]["0.26.10"]["lumis"] = json!({});
        assert!(NpmRelease::newest(&packument, "0.26").is_none());
        assert!(NpmRelease::newest(&packument, "0.27").is_none());
    }

    fn tar_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut tar = tar::Builder::new(Vec::new());
        for (path, bytes) in files {
            let mut header = tar::Header::new_ustar();
            header.set_size(bytes.len() as u64);
            header.set_mode(0o644);
            tar.append_data(&mut header, path, *bytes).unwrap();
        }
        tar.into_inner().unwrap()
    }

    /// A Hex package of `files`: `contents.tar.gz` beside `VERSION`, as
    /// `mix hex.build` writes one.
    fn hex_package_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut contents = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        contents.write_all(&tar_of(files)).unwrap();
        tar_of(&[
            ("VERSION", b"3"),
            ("contents.tar.gz", &contents.finish().unwrap()),
        ])
    }

    #[test]
    fn a_hex_package_definition_is_read_from_its_lumis_json() {
        let package = hex_package_of(&[
            ("mix.exs", b"defmodule LumisWasmMarkdown.MixProject do end"),
            (
                "priv/parsers/markdown.lumis.json",
                br#"{"definitionHash":"d"}"#,
            ),
        ]);

        assert_eq!(
            hex_package_definition(&mut package.as_slice())
                .map(|published| published.definition_hash)
                .unwrap()
                .as_deref(),
            Some("d")
        );
    }

    #[test]
    fn a_hex_parser_must_match_its_lumis_json() {
        let wasm = b"\0asm\x01\0\0\0";
        let package = |sha256: &str| {
            let manifest = json!({
                "packageName": "@lumis-sh/wasm-markdown",
                "version": "0.26.1",
                "parser": {
                    "name": "tree-sitter-markdown",
                    "grammarName": "markdown",
                    "upstreamVersion": "0.5.0",
                    "revision": "abc",
                    "sha256": sha256,
                    "size": wasm.len(),
                },
                "languages": {},
            });
            hex_package_of(&[
                (
                    "priv/parsers/markdown.lumis.json",
                    manifest.to_string().as_bytes(),
                ),
                ("priv/parsers/tree-sitter-markdown.wasm", wasm),
            ])
        };

        let parser = hex_package_parser(
            "tree-sitter-markdown",
            &mut package(&sha256_hex(wasm)).as_slice(),
        );
        assert_eq!(parser.unwrap(), wasm);

        let corrupt = hex_package_parser("tree-sitter-markdown", &mut package("0").as_slice());
        assert!(corrupt.is_err(), "a parser its manifest disowns");
    }

    const NPM_WASM: &[u8] = b"\0asm\x01\0\0\0";

    const PINNED: PinnedParser<'static> = PinnedParser {
        wasm_name: "tree-sitter-markdown",
        revision: Some("revision-pinned"),
        definition: &|_| Ok(Some("definition-pinned".to_string())),
    };

    /// What one `@lumis-sh/wasm-markdown` tarball holds.
    struct NpmPackage<'a> {
        sha256: String,
        revision: &'a str,
        definition: Option<&'a str>,
        wasm_path: &'a str,
    }

    impl NpmPackage<'_> {
        /// The package `PINNED` describes.
        fn pinned() -> Self {
            Self {
                sha256: sha256_hex(NPM_WASM),
                revision: "revision-pinned",
                definition: Some("definition-pinned"),
                wasm_path: "package/tree-sitter-markdown.wasm",
            }
        }

        fn tarball(&self) -> Vec<u8> {
            let manifest = json!({
                "packageName": "@lumis-sh/wasm-markdown",
                "version": "0.26.1",
                "parser": {
                    "name": "tree-sitter-markdown",
                    "grammarName": "markdown",
                    "revision": self.revision,
                    "sha256": self.sha256,
                },
                "languages": {},
            });
            let entry = json!({ "lumis": { "definitionHash": self.definition } });
            gzip_of(&tar_of(&[
                ("package/package.json", entry.to_string().as_bytes()),
                ("package/lumis.json", manifest.to_string().as_bytes()),
                (self.wasm_path, NPM_WASM),
            ]))
        }

        /// Why this package is not reused, with every cause.
        fn refusal(&self) -> String {
            let tarball = self.tarball();
            let recorded = sha512_integrity(&tarball);
            let refused = verified_npm_parser(&PINNED, Some(&recorded), &tarball)
                .expect_err("the package should be refused");
            format!("{refused:#}")
        }
    }

    fn gzip_of(bytes: &[u8]) -> Vec<u8> {
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(bytes).unwrap();
        gz.finish().unwrap()
    }

    #[test]
    fn an_npm_parser_must_match_its_lumis_json() {
        let tarball = NpmPackage::pinned().tarball();
        assert_eq!(npm_package_parser(&PINNED, &tarball).unwrap(), NPM_WASM);

        let disowned = NpmPackage {
            sha256: "0".to_string(),
            ..NpmPackage::pinned()
        }
        .refusal();
        assert!(
            disowned.contains("does not match the manifest"),
            "{disowned}"
        );

        let another_parser = NpmPackage {
            wasm_path: "package/other.wasm",
            ..NpmPackage::pinned()
        }
        .refusal();
        assert!(
            another_parser.contains("ships no package/tree-sitter-markdown.wasm"),
            "{another_parser}"
        );
    }

    /// The SHA-512 of no bytes, as `openssl dgst -sha512 -binary | base64`
    /// prints it.
    #[test]
    fn an_integrity_string_is_spelled_as_npm_spells_it() {
        assert_eq!(
            sha512_integrity(b""),
            "sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg=="
        );
    }

    /// The `sha256` in `lumis.json` comes out of the tarball it vouches for,
    /// so only the registry's record says the tarball is the published one.
    #[test]
    fn a_reused_npm_parser_comes_from_the_tarball_the_registry_recorded() {
        let tarball = NpmPackage::pinned().tarball();
        let recorded = sha512_integrity(&tarball);
        let read = |integrity: Option<&str>| verified_npm_parser(&PINNED, integrity, &tarball);

        assert_eq!(read(Some(&recorded)).unwrap(), NPM_WASM);
        let with_sha1 = format!("sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk= {recorded}");
        assert_eq!(read(Some(&with_sha1)).unwrap(), NPM_WASM);

        let another = sha512_integrity(b"another tarball");
        let refused = format!("{:#}", read(Some(&another)).unwrap_err());
        assert!(
            refused.contains(&format!("registry   {another}"))
                && refused.contains(&format!("downloaded {recorded}")),
            "{refused}"
        );

        for unverifiable in [None, Some(""), Some("sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=")] {
            let refused = format!("{:#}", read(unverifiable).unwrap_err());
            assert!(refused.contains("no sha512 integrity"), "{refused}");
        }
    }

    /// `--version` is whatever the caller passed, so the package has to say it
    /// holds this parser: an older version of the same package does not.
    #[test]
    fn a_reused_npm_parser_is_the_grammar_and_definition_pinned_here() {
        let another_revision = NpmPackage {
            revision: "revision-published",
            ..NpmPackage::pinned()
        }
        .refusal();
        assert!(
            another_revision.contains("languages.toml revision-pinned")
                && another_revision.contains("npm package    revision-published"),
            "{another_revision}"
        );

        let another_definition = NpmPackage {
            definition: Some("definition-published"),
            ..NpmPackage::pinned()
        }
        .refusal();
        assert!(
            another_definition.contains("this checkout definition-pinned")
                && another_definition.contains("npm package   definition-published"),
            "{another_definition}"
        );

        let no_definition = NpmPackage {
            definition: None,
            ..NpmPackage::pinned()
        }
        .refusal();
        assert!(
            no_definition.contains("npm package   none"),
            "{no_definition}"
        );

        let language_dropped = PinnedParser {
            definition: &|_| Ok(None),
            ..PINNED
        };
        let unhashed = NpmPackage {
            definition: None,
            ..NpmPackage::pinned()
        }
        .tarball();
        assert!(
            npm_package_parser(&language_dropped, &unhashed).is_err(),
            "neither side names a definition"
        );
    }

    /// A header may claim any size, so the claim is refused before a byte of
    /// the file is read.
    #[test]
    fn an_npm_file_over_the_limit_is_not_read() {
        let mut header = tar::Header::new_ustar();
        header.set_path("package/lumis.json").unwrap();
        header.set_size(NPM_PARSER_LIMIT + 1);
        header.set_mode(0o644);
        header.set_cksum();
        let mut tar = tar::Builder::new(Vec::new());
        tar.append(&header, std::io::empty()).unwrap();
        let tarball = gzip_of(&tar.into_inner().unwrap());

        let refused = npm_package_files(&tarball, |path| path == "package/lumis.json").unwrap_err();
        assert!(refused.to_string().contains("over the"), "{refused:#}");
    }

    /// A version from another series is not a patch of this one.
    #[test]
    fn other_series_are_ignored() {
        let published = packument(&[("0.25.9", "a"), ("0.26.1", "b")]);

        assert_eq!(next_patch("0.26", Some(&published), &[]), "0.26.2");
    }

    #[test]
    fn the_hex_registry_decodes_to_packages_and_versions() {
        // Signed { payload: Versions { packages: [Package{name, versions}] } }
        fn len_delim(field: u64, body: &[u8]) -> Vec<u8> {
            let mut out = vec![u8::try_from((field << 3) | 2).unwrap()];
            let mut len = body.len();
            loop {
                let mut byte = u8::try_from(len & 0x7f).unwrap();
                len >>= 7;
                if len > 0 {
                    byte |= 0x80;
                }
                out.push(byte);
                if len == 0 {
                    break;
                }
            }
            out.extend_from_slice(body);
            out
        }

        let mut package = len_delim(1, b"lumis_wasm_json");
        package.extend(len_delim(2, b"0.26.2"));
        package.extend(len_delim(2, b"0.26.3"));
        let versions = len_delim(1, &package);
        let signed = len_delim(1, &versions);

        let mut gzipped = Vec::new();
        {
            use std::io::Write as _;
            let mut encoder =
                flate2::write::GzEncoder::new(&mut gzipped, flate2::Compression::fast());
            encoder.write_all(&signed).unwrap();
            encoder.finish().unwrap();
        }

        let registry = decode_hex_registry(&gzipped).unwrap();
        assert_eq!(
            registry.get("lumis_wasm_json").map(Vec::as_slice),
            Some(["0.26.2".to_string(), "0.26.3".to_string()].as_slice())
        );
    }

    #[test]
    fn npm_requirements_become_hex_ones_that_mean_the_same() {
        // Below 1.0 the two notations coincide, which is where parsers are.
        assert_eq!(hex_requirement("^0.26.0").unwrap(), "~> 0.26.0");
        assert_eq!(hex_requirement("~0.26.0").unwrap(), "~> 0.26.0");

        // Above it they do not. `~>` with three parts already stops below
        // 1.3.0, so pairing it with an upper bound intersects to the lower one
        // rather than widening to 2.0.0.
        assert_eq!(hex_requirement("^1.2.3").unwrap(), ">= 1.2.3 and < 2.0.0");

        // npm moves the breaking digit left again at 0.0.x: `^0.0.3` is
        // patch-locked where `~> 0.0.3` would run to 0.1.0.
        assert_eq!(hex_requirement("^0.0.3").unwrap(), ">= 0.0.3 and < 0.0.4");

        // Bare is exact in npm, and `~>` is a range.
        assert_eq!(hex_requirement("1.2.3").unwrap(), "== 1.2.3");

        // Anything else is refused rather than guessed at.
        for unsupported in [">=1.2.3", "1.2.x", "*", "1.2", "latest"] {
            assert!(
                hex_requirement(unsupported).is_err(),
                "{unsupported} has no equivalent and must not be translated"
            );
        }
    }

    /// `lumis_wasm_bundle_full` reached Hex's limit at 865 characters, and the
    /// only thing that noticed was `mix hex.publish` on a runner, after the
    /// parsers it groups had been published.
    #[test]
    fn a_description_hex_would_reject_is_refused_while_staging() {
        assert!(check_hex_description("a/package.json", "Lumis WASM full language bundle").is_ok());
        assert!(check_hex_description("a/package.json", &"x".repeat(300)).is_ok());

        let too_long = check_hex_description("a/package.json", &"x".repeat(301))
            .expect_err("Hex stops the package build over 300");
        let message = too_long.to_string();
        assert!(
            message.contains("a/package.json"),
            "{message} names no file"
        );
        assert!(message.contains("301"), "{message} does not say how long");

        // Characters, not bytes: a multi-byte description under the limit is
        // one Hex accepts, and counting bytes would refuse it here.
        assert!(check_hex_description("a/package.json", &"é".repeat(300)).is_ok());
    }

    /// Checks the text Hex will receive, for every bundle languages.toml
    /// declares.
    #[test]
    fn every_bundle_description_is_one_hex_accepts() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");

        assert!(
            toml.bundles.len() >= 6,
            "found {} bundles; the corpus is meant to be every one declared",
            toml.bundles.len()
        );

        for name in toml.bundles.keys() {
            check_hex_description(&bundle_app(name), &bundle_description(name))
                .expect("a bundle description Hex would reject cannot be staged");
        }
    }

    #[test]
    fn bundle_modules_are_named_after_their_application() {
        assert_eq!(
            elixir_module_name("lumis_wasm_bundle_web_extra"),
            "LumisWasmBundleWebExtra"
        );
        assert_eq!(elixir_module_name("lumis_wasm_json"), "LumisWasmJson");
    }

    /// A parser only loads inside the Tree-sitter series it was built for, so
    /// the requirement has to stop at the next one. `~> 0.26` would not.
    #[test]
    fn a_requirement_stops_at_the_end_of_its_series() {
        assert_eq!(hex_series_requirement("0.26.4").unwrap(), "0.26.0");
        assert_eq!(hex_series_requirement("0.1.0").unwrap(), "0.1.0");
        assert_eq!(hex_series_requirement("1.2.3").unwrap(), "1.2.0");
        assert!(hex_series_requirement("nightly").is_err());
        assert!(hex_series_requirement("0.x.4").is_err());
    }

    /// The whole point of the guard: a template gaining a placeholder that the
    /// staging code does not fill has to stop the publish, not ship as text.
    #[test]
    fn an_unfilled_placeholder_is_not_published() {
        let template = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../templates/wasm/hex.README.md.template")
            .to_string_lossy()
            .into_owned();

        let filled = render_template(
            &template,
            &[
                ("app_name", "lumis_wasm_json"),
                ("hex_requirement", "0.26.0"),
                ("lumis_requirement", "0.8"),
                ("languages_text", "json"),
                ("npm_package", "@lumis-sh/wasm-json"),
                ("git_url", "https://example.invalid/tree-sitter-json"),
                ("upstream_version", "0.24.8"),
                ("rev", "0123456"),
                ("tree_sitter_cli_version", "0.26.0"),
            ],
        )
        .expect("every placeholder the template carries has a value");
        assert!(filled.contains(r#"{:lumis_wasm_json, "~> 0.26.0"}"#));
        assert!(filled.contains(r#"{:lumis, "~> 0.8"}"#));

        assert!(
            render_template(&template, &[]).is_err(),
            "an unfilled placeholder has to fail the staging run"
        );
    }

    /// Elixir map and dependency syntax is braces too, and rendering must not
    /// mistake either for a placeholder.
    #[test]
    fn only_placeholders_look_like_placeholders() {
        assert_eq!(leftover_placeholder("{app_name} here"), Some("app_name"));
        assert_eq!(leftover_placeholder("%{\n  \"Lumis\" => \"x\"\n}"), None);
        assert_eq!(leftover_placeholder("{:lumis, \"~> 0.8\"}"), None);
        assert_eq!(leftover_placeholder("{unclosed"), None);
        assert_eq!(leftover_placeholder("{}"), None);
        assert_eq!(leftover_placeholder("%{\n  {inner}\n}"), Some("inner"));
    }

    #[test]
    fn hex_app_names_are_valid_atoms() {
        assert_eq!(hex_app_name("tree-sitter-json"), "lumis_wasm_json");
        // Hyphens cannot survive: an application name is an atom.
        assert_eq!(
            hex_app_name("tree-sitter-embedded-template"),
            "lumis_wasm_embedded_template"
        );
        assert_eq!(
            hex_app_name("tree-sitter-markdown_inline"),
            "lumis_wasm_markdown_inline"
        );

        for name in ["tree-sitter-json", "tree-sitter-embedded-template"] {
            let app = hex_app_name(name);
            assert!(
                app.chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'),
                "{app} is not usable as an Elixir application name"
            );
        }
    }

    /// The whole point of staging Hex from the npm output: both registries get
    /// the parser one build produced. A mismatch means a rebuild happened
    /// between them, and the two packages would ship different bytes.
    #[test]
    fn staging_hex_refuses_a_parser_that_does_not_match_its_manifest() {
        let staged = b"the parser npm received";
        let package = LanguagePackage {
            package_name: "@lumis-sh/wasm-json".into(),
            version: "0.26.4".into(),
            parser: ParserMetadata {
                name: "tree-sitter-json".into(),
                grammar_name: "json".into(),
                upstream_version: None,
                revision: None,
                sha256: sha256_hex(staged),
            },
            languages: BTreeMap::new(),
        };

        assert!(
            verify_staged_parser("tree-sitter-json", staged, &package).is_ok(),
            "the parser that was staged has to pass"
        );

        let error = verify_staged_parser("tree-sitter-json", b"a different build", &package)
            .expect_err("a parser from another build must be refused");
        assert!(error.to_string().contains("does not match the manifest"));
    }

    /// Released runtimes still require `definitionHash` and `parser.size`, so a
    /// published package keeps both, where they always were.
    #[test]
    fn a_published_package_keeps_what_released_runtimes_require() {
        let sha256 = "ab".repeat(32);
        let package = LanguagePackage {
            package_name: "@lumis-sh/wasm-json".into(),
            version: "0.26.4".into(),
            parser: ParserMetadata {
                name: "tree-sitter-json".into(),
                grammar_name: "json".into(),
                upstream_version: Some("0.24.8".into()),
                revision: None,
                sha256: sha256.clone(),
            },
            languages: BTreeMap::from([(
                "json".into(),
                PackagedLanguage {
                    aliases: vec![],
                    highlights: "(string) @string".into(),
                    ..PackagedLanguage::default()
                },
            )]),
        };

        assert_eq!(
            serde_json::to_string(&PublishedLanguagePackage::new(&package, "hash", 4)).unwrap(),
            format!(
                r#"{{"packageName":"@lumis-sh/wasm-json","version":"0.26.4","definitionHash":"hash","parser":{{"name":"tree-sitter-json","grammarName":"json","upstreamVersion":"0.24.8","sha256":"{sha256}","size":4}},"languages":{{"json":{{"aliases":[],"highlights":"(string) @string"}}}}}}"#
            )
        );
    }
}

#[cfg(test)]
mod crate_dep_tests {
    use super::*;

    fn versions() -> BTreeMap<String, String> {
        RELEASED_CRATES
            .iter()
            .map(|name| (name.to_string(), "2.3.0".to_string()))
            .collect()
    }

    fn dependency(manifest: &str, requirement: Option<&str>) -> CrateDependency {
        CrateDependency {
            manifest: manifest.to_string(),
            name: "lumis-core".to_string(),
            requirement: requirement.map(str::to_string),
            publishable: true,
        }
    }

    /// The waived entry keeps every case above the corpus floor, so a real
    /// problem is what fails rather than the sanity check underneath it.
    fn padding() -> Vec<CrateDependency> {
        let (manifest, name, _) = CRATE_DEP_WAIVERS[0];
        let mut dependencies = vec![CrateDependency {
            manifest: manifest.to_string(),
            name: name.to_string(),
            requirement: Some("0.0.1".to_string()),
            publishable: true,
        }];
        dependencies.extend(
            (0..MIN_CHECKED_CRATE_DEPS)
                .map(|index| dependency(&format!("c{index}"), Some("2.3.0"))),
        );
        dependencies
    }

    fn problems(extra: Vec<CrateDependency>) -> Vec<String> {
        let mut dependencies = padding();
        dependencies.extend(extra);
        let count = dependencies.len();
        crate_dep_problems(&versions(), &dependencies, count).0
    }

    #[test]
    fn matching_requirements_are_accepted() {
        assert!(
            problems(Vec::new()).is_empty(),
            "no dependencies, so no problems"
        );
    }

    #[test]
    fn a_requirement_below_the_workspace_version_is_reported() {
        let reported = problems(vec![dependency("crates/lumis/Cargo.toml", Some("2"))]);
        assert_eq!(reported.len(), 1);
        assert!(
            reported[0].contains("lumis-core = \"2\", expected \"2.3.0\""),
            "{reported:?}"
        );
    }

    #[test]
    fn a_newer_requirement_than_the_workspace_is_reported() {
        assert_eq!(
            problems(vec![dependency("crates/lumis/Cargo.toml", Some("2.4.0"))]).len(),
            1
        );
    }

    #[test]
    fn a_publishable_crate_must_declare_a_version() {
        let reported = problems(vec![dependency("crates/lumis/Cargo.toml", None)]);
        assert_eq!(reported.len(), 1);
        assert!(reported[0].contains("declares no version"), "{reported:?}");
    }

    #[test]
    fn an_unpublished_crate_may_omit_the_version() {
        let mut unpublished = dependency("benchmarks/rust/Cargo.toml", None);
        unpublished.publishable = false;
        assert!(
            problems(vec![unpublished]).is_empty(),
            "an unpublished crate needs no version requirement"
        );
    }

    #[test]
    fn a_waiver_that_stopped_drifting_is_reported() {
        let (manifest, name, _) = CRATE_DEP_WAIVERS[0];
        let mut dependencies: Vec<CrateDependency> = padding()
            .into_iter()
            .filter(|dependency| dependency.manifest != manifest)
            .collect();
        dependencies.push(CrateDependency {
            manifest: manifest.to_string(),
            name: name.to_string(),
            requirement: Some("2.3.0".to_string()),
            publishable: true,
        });
        let count = dependencies.len();
        let reported = crate_dep_problems(&versions(), &dependencies, count).0;
        assert_eq!(reported.len(), 1);
        assert!(reported[0].contains("obsolete"), "{reported:?}");
    }

    #[test]
    fn a_waiver_whose_dependency_is_gone_is_reported() {
        let (manifest, _, _) = CRATE_DEP_WAIVERS[0];
        let dependencies: Vec<CrateDependency> = padding()
            .into_iter()
            .filter(|dependency| dependency.manifest != manifest)
            .collect();
        let count = dependencies.len();
        let reported = crate_dep_problems(&versions(), &dependencies, count).0;
        assert_eq!(reported.len(), 1);
        assert!(reported[0].contains("remove its waiver"), "{reported:?}");
    }

    fn fixed(manifest: &str) -> String {
        let mut document: toml_edit::DocumentMut = manifest.parse().expect("valid manifest");
        fix_manifest(
            "crates/example/Cargo.toml",
            true,
            &mut document,
            &versions(),
        );
        document.to_string()
    }

    fn collected(manifest: &str) -> Vec<(String, Option<String>)> {
        let mut document: toml_edit::DocumentMut = manifest.parse().expect("valid manifest");
        let mut found = Vec::new();
        for_each_dependency(document.as_table_mut(), &mut |name, spec| {
            found.push((name.to_string(), requirement_of(spec)));
        });
        found
    }

    #[test]
    fn target_specific_and_renamed_dependencies_are_visited() {
        let mut found = collected(
            r#"
[dependencies]
lumis-core = { version = "2.0.0", features = ["all-languages"] }

[target.'cfg(windows)'.dependencies]
core-alias = { package = "lumis-core", version = "2.1.0" }

[build-dependencies]
lumis-build = "1.0.0"
"#,
        );
        found.sort();

        assert_eq!(
            found,
            vec![
                ("lumis-build".to_string(), Some("1.0.0".to_string())),
                ("lumis-core".to_string(), Some("2.0.0".to_string())),
                // Reached only through `[target.'cfg(windows)'.dependencies]`,
                // and named by `package = "lumis-core"` rather than its key.
                ("lumis-core".to_string(), Some("2.1.0".to_string())),
            ]
        );
    }

    #[test]
    fn a_dependency_table_keeps_its_other_fields() {
        let fixed = fixed(
            r#"
[dependencies.lumis-core]
path = "../lumis-core"
version = "2"
default-features = false
features = ["lang-rust"]
"#,
        );

        assert!(fixed.contains("version = \"2.3.0\""), "{fixed}");
        assert!(fixed.contains("path = \"../lumis-core\""), "{fixed}");
        assert!(fixed.contains("default-features = false"), "{fixed}");
        assert!(fixed.contains("features = [\"lang-rust\"]"), "{fixed}");
    }

    #[test]
    fn an_inline_table_keeps_its_other_fields() {
        let fixed = fixed(
            "[dependencies]\nlumis-core = { path = \"../lumis-core\", version = \"2\", features = [\"lang-rust\"] }\n",
        );

        assert!(fixed.contains("version = \"2.3.0\""), "{fixed}");
        assert!(fixed.contains("path = \"../lumis-core\""), "{fixed}");
        assert!(fixed.contains("features = [\"lang-rust\"]"), "{fixed}");
    }

    #[test]
    fn a_string_requirement_stays_a_string() {
        assert_eq!(
            fixed("[dependencies]\nlumis-core = \"2\"\n"),
            "[dependencies]\nlumis-core = \"2.3.0\"\n"
        );
    }

    #[test]
    fn a_workspace_inherited_dependency_is_left_alone() {
        let manifest = "[dependencies]\nlumis-core = { workspace = true }\n";
        assert_eq!(fixed(manifest), manifest);

        let mut document: toml_edit::DocumentMut = manifest.parse().expect("valid manifest");
        let mut inherited = Vec::new();
        for_each_dependency(document.as_table_mut(), &mut |_, spec| {
            inherited.push(inherits_from_workspace(spec));
        });
        assert_eq!(inherited, vec![true]);
    }

    fn publishable(manifest: &str) -> bool {
        is_publishable(&manifest.parse().expect("valid manifest"))
    }

    #[test]
    fn a_manifest_without_a_package_is_not_publishable() {
        assert!(!publishable("[workspace]\nmembers = []\n"));
    }

    #[test]
    fn publish_decides_whether_a_requirement_can_reach_a_registry() {
        assert!(publishable("[package]\nname = \"example\"\n"));
        assert!(publishable(
            "[package]\nname = \"example\"\npublish = true\n"
        ));
        assert!(!publishable(
            "[package]\nname = \"example\"\npublish = false\n"
        ));
        // cargo rejects `cargo publish` for both of these.
        assert!(!publishable(
            "[package]\nname = \"example\"\npublish = []\n"
        ));
        assert!(publishable(
            "[package]\nname = \"example\"\npublish = [\"crates-io\"]\n"
        ));
    }

    #[test]
    fn discovery_that_finds_nothing_fails() {
        let (reported, checked) = crate_dep_problems(&BTreeMap::new(), &[], 0);
        assert_eq!(checked, 0);
        assert!(
            reported
                .iter()
                .any(|problem| problem.contains("expected at least")),
            "{reported:?}"
        );
        for name in RELEASED_CRATES {
            assert!(
                reported.iter().any(|problem| problem.starts_with(name)),
                "{name} not reported missing: {reported:?}"
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HASH: &str = "a4ee9c153c66f995d081895c3e57a0a4eed81ebb91f2320a0810bbf51c3598dc";

    fn packument(versions: Value) -> Value {
        json!({ "versions": versions })
    }

    fn marker(hash: &str, series: &str, format: u32) -> Value {
        json!({
            "lumis": {
                "definitionHash": hash,
                "treeSitter": series,
                "formatVersion": format,
            }
        })
    }

    fn sizes(memory: u64) -> ParserSizes {
        ParserSizes {
            version: "0.26.1".into(),
            download: 1,
            wasm: memory * 2,
            memory,
        }
    }

    /// The cap counts each parser package once, however many languages share
    /// it, and only members the bundle keeps.
    #[test]
    fn a_bundle_over_its_memory_cap_fails() {
        let mb = 1024 * 1024;
        let toml: LanguagesToml = toml::from_str(
            r#"
            queries = {}
            [parsers.ejs]
            wasm_name = "tree-sitter-embedded-template"
            [parsers.erb]
            wasm_name = "tree-sitter-embedded-template"
            [parsers.big]
            [parsers.new]
            [bundles.full]
            parsers = "all"
            exclude = ["big"]
            max_memory_mb = 3
            "#,
        )
        .unwrap();
        let order = ["ejs", "erb", "big", "new"].map(String::from);
        let measured = |template: u64| {
            BTreeMap::from([
                (
                    "tree-sitter-embedded-template".to_string(),
                    sizes(template * mb),
                ),
                ("tree-sitter-big".to_string(), sizes(50 * mb)),
            ])
        };

        assert!(check_bundle_memory(&toml, &order, &measured(2)).is_ok());
        assert!(check_bundle_memory(&toml, &order, &measured(3)).is_ok());
        let error = check_bundle_memory(&toml, &order, &measured(4)).unwrap_err();
        assert!(
            error.to_string().contains("'full' reserves 4 MB"),
            "{error}"
        );
    }

    /// The docs table and the 128 MB budget are written in the same units, so a
    /// row cannot be compared against the budget unless both are binary.
    #[test]
    fn byte_counts_read_in_the_units_the_budget_is_written_in() {
        assert_eq!(human_bytes(3136), "3 KB");
        assert_eq!(human_bytes(0), "1 KB");
        assert_eq!(human_bytes(1_086_656), "1.0 MB");
        assert_eq!(human_bytes(23_288_628), "22.2 MB");
        assert_eq!(
            human_bytes(lumis_wasm_runtime::WASM_STORE_MEMORY_LIMIT),
            "128 MB"
        );
    }

    /// A measurement is only about the series it was taken in: a series move
    /// republishes every parser, so the old numbers describe packages nobody
    /// resolves any more. Rendering them under the new series would be worse
    /// than rendering nothing.
    #[test]
    fn measurements_from_another_series_are_not_used() {
        let measured = |series: &str| ParserSizesFile {
            comment: Vec::new(),
            series: series.into(),
            parsers: BTreeMap::from([("tree-sitter-rust".to_string(), sizes(1_086_656))]),
        };

        assert_eq!(measurements_for("0.26", Some(measured("0.26"))).len(), 1);
        assert!(measurements_for("0.27", Some(measured("0.26"))).is_empty());
        assert!(measurements_for("0.26", None).is_empty());
    }

    /// What makes an unfiltered refresh affordable: an npm version is immutable,
    /// so a recorded version that is still the newest one cannot have different
    /// bytes behind it, and re-downloading it would buy nothing.
    #[test]
    fn only_a_parser_whose_published_version_moved_is_downloaded() {
        let recorded = BTreeMap::from([("tree-sitter-rust".to_string(), {
            let mut sizes = sizes(1_086_656);
            sizes.version = "0.26.4".into();
            sizes
        })]);

        assert!(measurement_is_current(
            recorded.get("tree-sitter-rust"),
            "0.26.4"
        ));
        assert!(!measurement_is_current(
            recorded.get("tree-sitter-rust"),
            "0.26.5"
        ));
        // A parser measured for the first time has nothing to compare against.
        assert!(!measurement_is_current(
            recorded.get("tree-sitter-zig"),
            "0.26.1"
        ));
    }

    /// npm orders versions as strings, so the newest patch is not the last one.
    #[test]
    fn the_newest_patch_in_the_series_is_measured() {
        let packument = packument(json!({
            "0.25.9": { "dist": { "tarball": "https://example.test/old-series.tgz" } },
            "0.26.2": { "dist": { "tarball": "https://example.test/two.tgz" } },
            "0.26.10": { "dist": { "tarball": "https://example.test/ten.tgz" } },
        }));

        assert_eq!(
            highest_published_in_series(&packument, "0.26"),
            Some((
                "0.26.10".to_string(),
                "https://example.test/ten.tgz".to_string()
            ))
        );
        assert_eq!(highest_published_in_series(&packument, "0.27"), None);
    }

    #[test]
    fn a_published_version_carrying_the_definition_needs_no_republish() {
        let packument = packument(json!({
            "0.25.0": marker(HASH, "0.25", PACKAGE_FORMAT_VERSION),
            "0.26.0": json!({ "lumis": { "rev": "18b0515", "treeSitter": "0.26" } }),
            "0.26.1": marker(HASH, "0.26", PACKAGE_FORMAT_VERSION),
        }));

        assert!(published_for_definition(&packument, HASH, "0.26"));
    }

    #[test]
    fn a_definition_published_only_outside_the_series_still_needs_publishing() {
        let packument = packument(json!({
            "0.25.0": marker(HASH, "0.25", PACKAGE_FORMAT_VERSION),
        }));

        assert!(!published_for_definition(&packument, HASH, "0.26"));
    }

    #[test]
    fn a_neighbouring_series_is_not_a_prefix_match() {
        let packument = packument(json!({
            "0.260.0": marker(HASH, "0.26", PACKAGE_FORMAT_VERSION),
        }));

        assert!(!published_for_definition(&packument, HASH, "0.26"));
    }

    #[test]
    fn every_stale_marker_needs_publishing() {
        for (label, manifest) in [
            ("no lumis key", json!({ "name": "@lumis-sh/wasm-rust" })),
            (
                "pre-v3 marker",
                json!({ "lumis": { "rev": "18b0515", "treeSitter": "0.26" } }),
            ),
            (
                "older format",
                marker(HASH, "0.26", PACKAGE_FORMAT_VERSION - 1),
            ),
            (
                "different definition",
                marker("0000000000000000", "0.26", PACKAGE_FORMAT_VERSION),
            ),
            (
                "series disagrees with the version",
                marker(HASH, "0.25", PACKAGE_FORMAT_VERSION),
            ),
        ] {
            let packument = packument(json!({ "0.26.0": manifest }));
            assert!(
                !published_for_definition(&packument, HASH, "0.26"),
                "{label} must not count as published"
            );
        }
    }

    #[test]
    fn a_packument_without_versions_needs_publishing() {
        assert!(!published_for_definition(
            &json!({ "dist-tags": { "latest": "0.26.1" } }),
            HASH,
            "0.26"
        ));
    }

    #[test]
    fn every_build_input_changes_the_build_id() {
        let baseline = wasm_build_id("git://g", "rev1", Some("sub"), None, false, false, "ts\nem");

        for (label, other) in [
            (
                "git",
                wasm_build_id(
                    "git://other",
                    "rev1",
                    Some("sub"),
                    None,
                    false,
                    false,
                    "ts\nem",
                ),
            ),
            (
                "rev",
                wasm_build_id("git://g", "rev2", Some("sub"), None, false, false, "ts\nem"),
            ),
            (
                "location",
                wasm_build_id("git://g", "rev1", None, None, false, false, "ts\nem"),
            ),
            (
                "generate",
                wasm_build_id(
                    "git://g",
                    "rev1",
                    Some("sub"),
                    Some(true),
                    false,
                    false,
                    "ts\nem",
                ),
            ),
            (
                "do not generate",
                wasm_build_id(
                    "git://g",
                    "rev1",
                    Some("sub"),
                    Some(false),
                    false,
                    false,
                    "ts\nem",
                ),
            ),
            (
                "split_lexer",
                wasm_build_id("git://g", "rev1", Some("sub"), None, true, false, "ts\nem"),
            ),
            (
                "compact_tables",
                wasm_build_id("git://g", "rev1", Some("sub"), None, false, true, "ts\nem"),
            ),
            (
                "toolchain",
                wasm_build_id(
                    "git://g",
                    "rev1",
                    Some("sub"),
                    None,
                    false,
                    false,
                    "ts\nem2",
                ),
            ),
        ] {
            assert_ne!(baseline, other, "{label} must invalidate a cached parser");
        }

        assert_eq!(
            baseline,
            wasm_build_id("git://g", "rev1", Some("sub"), None, false, false, "ts\nem"),
            "the same inputs must reuse a cached parser"
        );
    }

    #[test]
    fn a_fetched_parser_is_not_reused_as_a_local_build() {
        let dir = PathBuf::from(tmpdir().unwrap());
        let wasm = dir.join("tree-sitter-x.wasm");
        let id_file = dir.join("tree-sitter-x.build-id");
        fs::write(&wasm, b"\0asm\x01\0\0\0local").unwrap();
        fs::write(&id_file, "id-1").unwrap();
        assert!(cached_parser_is_current(&wasm, &id_file, "id-1"));

        place_fetched_parser(&dir, "tree-sitter-x", b"\0asm\x01\0\0\0published").unwrap();

        assert_eq!(fs::read(&wasm).unwrap(), b"\0asm\x01\0\0\0published");
        assert!(
            !cached_parser_is_current(&wasm, &id_file, "id-1"),
            "the build id of the parser that was replaced must not describe the fetched one"
        );

        place_fetched_parser(&dir, "tree-sitter-y", b"\0asm\x01\0\0\0").unwrap();
        assert!(dir.join("tree-sitter-y.wasm").is_file());
    }

    #[test]
    fn a_parser_is_reused_only_when_it_is_intact_and_current() {
        let dir = PathBuf::from(tmpdir().unwrap());
        let wasm = dir.join("tree-sitter-x.wasm");
        let id_file = dir.join("tree-sitter-x.build-id");
        let seed = |bytes: &[u8], id: &str| {
            fs::write(&wasm, bytes).unwrap();
            fs::write(&id_file, id).unwrap();
        };

        seed(b"\0asm\x01\0\0\0", "id-1");
        assert!(
            cached_parser_is_current(&wasm, &id_file, "id-1"),
            "an intact parser recorded against these inputs is reusable"
        );
        assert!(
            !cached_parser_is_current(&wasm, &id_file, "id-2"),
            "a different build id must not be reused"
        );

        seed(b"corrupt", "id-1");
        assert!(
            !cached_parser_is_current(&wasm, &id_file, "id-1"),
            "bytes that are not a wasm module must not be reused"
        );

        seed(b"\0asm\x01\0\0\0", "id-1");
        fs::remove_file(&id_file).unwrap();
        assert!(
            !cached_parser_is_current(&wasm, &id_file, "id-1"),
            "a parser with no recorded build id must not be reused"
        );

        fs::write(&id_file, "id-1").unwrap();
        fs::remove_file(&wasm).unwrap();
        assert!(
            !cached_parser_is_current(&wasm, &id_file, "id-1"),
            "a recorded build id without a parser must not be reused"
        );

        fs::remove_dir_all(&dir).unwrap();
    }

    fn query_sources() -> BTreeMap<String, QueryInfo> {
        ["default", "python", "sql"]
            .into_iter()
            .map(|name| {
                (
                    name.to_string(),
                    QueryInfo {
                        git: format!("https://example.invalid/{name}.git"),
                        rev: "0000000".to_string(),
                        path: None,
                    },
                )
            })
            .collect()
    }

    fn selected(name: &str) -> Vec<String> {
        queries_to_upgrade(&query_sources(), name)
            .into_iter()
            .map(|(query_name, _)| query_name.clone())
            .collect()
    }

    #[test]
    fn an_unscoped_upgrade_covers_every_query_source() {
        assert_eq!(selected(""), ["default", "python", "sql"]);
    }

    #[test]
    fn a_language_with_its_own_query_source_upgrades_only_that_source() {
        assert_eq!(selected("python"), ["python"]);
    }

    /// Most languages read `queries.default`, and the weekly language update
    /// runs one job per language. Letting a scoped run reach `default` opened
    /// 115 pull requests carrying the same shared revision bump.
    #[test]
    fn a_language_backed_by_the_default_source_upgrades_nothing() {
        assert!(
            selected("c").is_empty(),
            "`c` reads the default query source"
        );
        assert!(
            selected("rust").is_empty(),
            "`rust` reads the default query source"
        );
    }

    #[test]
    fn the_default_source_is_still_upgradable_by_name() {
        assert_eq!(selected("default"), ["default"]);
    }

    fn published(hash: &str) -> Value {
        serde_json::json!({
            "definitionHash": hash,
            "treeSitter": "0.26",
            "formatVersion": PACKAGE_FORMAT_VERSION,
        })
    }

    #[test]
    fn a_matching_package_needs_no_republish() {
        assert!(definition_matches(&published("abc"), "abc", "0.26"));
    }

    /// A stub compiler that writes its `-o` path and exits with `code`, so the
    /// test decides the status `build_repo_wasm_with` has to react to. It
    /// writes the output either way, as `tree-sitter build --wasm` does when
    /// it rejects a scanner's imports.
    #[cfg(unix)]
    fn stub_tree_sitter(dir: &Path, code: i32) -> PathBuf {
        use std::os::unix::fs::PermissionsExt as _;

        let path = dir.join(format!("tree-sitter-stub-{code}"));
        fs::write(
            &path,
            format!(
                "#!/bin/sh\necho \"stub compiler, SDK $TREE_SITTER_WASI_SDK_PATH\" >&2\nprintf wasm > \"$4\"\nexit {code}\n"
            ),
        )
        .unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    /// `execve` reports `ETXTBSY` for a file any process still holds open for
    /// writing. Nothing here keeps a stub open, but `cargo test` runs the rest
    /// of the suite on sibling threads, and a child one of them forks inherits
    /// whatever descriptors are open at that instant — including the one
    /// `stub_tree_sitter` writes through. `O_CLOEXEC` only closes it once that
    /// child reaches its own `execve`, so the stub is unrunnable until then and
    /// retrying is what clears it. Distinct stub paths do not: the race is in
    /// writing a file and then executing it, not in reusing the name.
    #[cfg(unix)]
    fn build_with_stub(stub: &Path, dir: &Path, log: &Path) -> Result<()> {
        for _ in 0..100 {
            let result = build_repo_wasm_with(
                stub.to_str().unwrap(),
                dir.to_str().unwrap(),
                &dir.join("out.wasm"),
                log,
                &dir.join("wasi-sdk"),
            );
            let busy = result
                .as_ref()
                .err()
                .and_then(|error| error.downcast_ref::<std::io::Error>())
                .is_some_and(|error| error.kind() == std::io::ErrorKind::ExecutableFileBusy);
            if !busy {
                return result;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("{} stayed busy for a second", stub.display());
    }

    // This used to pass through `sh -c ... | tee`, whose exit status is `tee`'s.
    // A failed build reported success and the caller printed the path of a wasm
    // that was never written.
    #[cfg(unix)]
    #[test]
    fn a_build_reports_the_compiler_exit_status() {
        let dir = std::env::temp_dir().join(format!("lumis-build-status-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("build.log");
        let failed_stub = stub_tree_sitter(&dir, 1);
        let succeeded_stub = stub_tree_sitter(&dir, 0);

        let failed = build_with_stub(&failed_stub, &dir, &log);
        assert!(
            failed.is_err(),
            "a nonzero exit status must be an error: {failed:?}"
        );
        assert!(
            fs::read_to_string(&log).unwrap().contains("stub compiler"),
            "a failed build still has to leave its output in the log"
        );
        let rejected_left = dir.join("out.wasm").exists();

        let succeeded = build_with_stub(&succeeded_stub, &dir, &log);
        let built = dir.join("out.wasm").exists();

        let _ = fs::remove_dir_all(&dir);
        assert!(
            !rejected_left,
            "a failed build must not leave a wasm for test:queries to load"
        );
        assert!(
            succeeded.is_ok(),
            "a zero exit status must succeed: {succeeded:?}"
        );
        assert!(built, "a successful build keeps its wasm");
    }

    #[cfg(unix)]
    #[test]
    fn a_build_compiles_with_the_pinned_wasi_sdk() {
        let dir = std::env::temp_dir().join(format!("lumis-build-sdk-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("build.log");
        let stub = stub_tree_sitter(&dir, 0);

        let built = build_with_stub(&stub, &dir, &log);
        let output = fs::read_to_string(&log);
        let _ = fs::remove_dir_all(&dir);

        built.unwrap();
        let expected = format!("SDK {}", dir.join("wasi-sdk").display());
        assert!(
            output.unwrap().contains(&expected),
            "tree-sitter must be handed the pinned SDK, not left to fetch its own"
        );
    }

    const SDK_TEST_GIT: &str = "https://example.invalid/tree-sitter-x.git";

    fn build_x_parser(dir: &Path, wasi_sdk: &dyn Fn() -> Result<PathBuf>) -> Result<bool> {
        let context = WasmBuildContext {
            tmp: dir.to_str().unwrap(),
            out_dir: dir,
            log_dir: dir,
            toolchain: "toolchain",
            wasi_sdk,
            rebuild: false,
        };
        let info = ParserInfo {
            rev: Some("abc".to_string()),
            ..ParserInfo::default()
        };
        build_parser_wasm(&context, "x", "tree-sitter-x", &info, SDK_TEST_GIT)
    }

    #[test]
    fn a_reused_parser_does_not_fetch_the_wasi_sdk() {
        let dir = std::env::temp_dir().join(format!("lumis-reuse-sdk-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("tree-sitter-x.wasm"), b"\0asm").unwrap();
        fs::write(
            dir.join("tree-sitter-x.build-id"),
            wasm_build_id(SDK_TEST_GIT, "abc", None, None, false, false, "toolchain"),
        )
        .unwrap();
        let fetches = std::cell::Cell::new(0);

        let built = build_x_parser(&dir, &|| {
            fetches.set(fetches.get() + 1);
            bail!("no SDK in tests")
        });
        let _ = fs::remove_dir_all(&dir);

        assert!(built.unwrap());
        assert_eq!(fetches.get(), 0, "a cached parser compiles nothing");
    }

    #[test]
    fn a_parser_that_compiles_fetches_the_wasi_sdk_first() {
        let dir = std::env::temp_dir().join(format!("lumis-compile-sdk-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let fetches = std::cell::Cell::new(0);

        let built = build_x_parser(&dir, &|| {
            fetches.set(fetches.get() + 1);
            bail!("no SDK in tests")
        });
        let _ = fs::remove_dir_all(&dir);

        assert!(built.is_err(), "a failed SDK fetch must stop the run");
        assert_eq!(fetches.get(), 1);
    }

    #[test]
    fn every_field_must_agree() {
        assert!(!definition_matches(&published("abc"), "def", "0.26"));
        assert!(!definition_matches(&published("abc"), "abc", "0.27"));
        let mut old_format = published("abc");
        old_format["formatVersion"] = serde_json::json!(2);
        assert!(!definition_matches(&old_format, "abc", "0.26"));
    }

    #[test]
    fn a_package_predating_the_format_never_matches() {
        // What npm actually returns for the published catalog today.
        let legacy = serde_json::json!({
            "language": "json",
            "parser": "tree-sitter-json",
            "treeSitter": "0.26",
        });
        assert!(!definition_matches(&legacy, "abc", "0.26"));
    }
    use std::path::Path;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn run_test_git(repo: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .arg("-C")
            .arg(repo)
            .args(args)
            .output()
            .expect("test git command should run");

        assert!(
            output.status.success(),
            "git {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr)
        );

        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn commit_test_revision(repo: &Path, contents: &str, committed_at: &str) -> String {
        fs::write(repo.join("parser.c"), contents).expect("test revision should be written");
        run_test_git(repo, &["add", "parser.c"]);
        let commit = Command::new("git")
            .arg("-C")
            .arg(repo)
            .args(["commit", "--quiet", "-m", contents.trim()])
            .env("GIT_COMMITTER_DATE", committed_at)
            .status()
            .expect("test git command should run");
        assert!(commit.success(), "git commit failed");
        run_test_git(repo, &["rev-parse", "HEAD"])
    }

    #[test]
    fn release_version_from_tag_accepts_short_stable_tags() {
        let expected = semver::Version::new(0, 20, 0);

        assert_eq!(release_version_from_tag("0.20"), Some(expected.clone()));
        assert_eq!(release_version_from_tag("v0.20"), Some(expected));
        assert_eq!(
            release_version_from_tag("v0.20.1"),
            Some(semver::Version::new(0, 20, 1))
        );
        assert_eq!(release_version_from_tag("0.20-beta"), None);
    }

    #[test]
    fn release_version_from_tag_accepts_release_prefix() {
        assert_eq!(
            release_version_from_tag("release-0.7.6"),
            Some(semver::Version::new(0, 7, 6))
        );
        assert_eq!(release_version_from_tag("release-0.7.6-beta"), None);
        assert_eq!(release_version_from_tag("0.7.6-with-generated-files"), None);
    }

    fn unique_test_root() -> std::path::PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);

        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time should be monotonic")
            .as_nanos();
        let counter = COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!("lumis-dev-query-test-{unique}-{counter}"))
    }

    #[test]
    fn backward_parser_updates_are_detected() {
        let root = unique_test_root();
        let source = root.join("source");
        fs::create_dir_all(&source).expect("test repository should be created");

        run_test_git(&source, &["init", "--quiet"]);
        run_test_git(&source, &["config", "commit.gpgsign", "false"]);
        run_test_git(&source, &["config", "user.name", "Lumis"]);
        run_test_git(&source, &["config", "user.email", "dev@lumis.sh"]);
        let base = commit_test_revision(&source, "base\n", "2026-12-01T00:00:00Z");
        let pinned = commit_test_revision(&source, "pinned\n", "2026-12-03T00:00:00Z");
        run_test_git(&source, &["checkout", "--quiet", "-b", "release", &base]);
        let older = commit_test_revision(&source, "older release\n", "2026-12-02T00:00:00Z");
        let newer = commit_test_revision(&source, "newer release\n", "2026-12-04T00:00:00Z");
        let source_url = source.to_string_lossy();
        let is_backward = |candidate: &str, current: &str| {
            git_is_backward(&source_url, candidate, current).expect("revisions should compare")
        };

        assert!(is_backward(&base, &pinned));
        assert!(!is_backward(&pinned, &base));
        assert!(is_backward(&older, &pinned));
        assert!(!is_backward(&newer, &pinned));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn resolve_and_preprocess_uses_append_without_upstream() {
        let root = unique_test_root();
        let upstream = root.join("upstream");
        let override_root = root.join("override");
        let append_root = root.join("append");
        let append_lang_dir = append_root.join("demo");

        fs::create_dir_all(&append_lang_dir).expect("append dir should be created");
        fs::write(
            append_lang_dir.join("highlights.scm"),
            "((comment) @comment)\n",
        )
        .expect("append query should be written");

        let mut seen = HashSet::new();
        let content = resolve_and_preprocess(
            upstream.to_str().expect("upstream path should be valid"),
            override_root
                .to_str()
                .expect("override path should be valid"),
            append_root.to_str().expect("append path should be valid"),
            "demo",
            "highlights",
            &mut seen,
        );

        assert_eq!(content, "((comment) @comment)\n");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn resolve_and_preprocess_override_replaces_upstream_query() {
        let root = unique_test_root();
        let upstream = root.join("upstream");
        let upstream_dir = upstream.join("demo");
        let override_root = root.join("override");
        let append_root = root.join("append");
        let override_lang_dir = override_root.join("demo");

        fs::create_dir_all(&upstream_dir).expect("upstream dir should be created");
        fs::create_dir_all(&override_lang_dir).expect("override dir should be created");
        fs::write(
            upstream_dir.join("highlights.scm"),
            "(bad_node_name) @error\n",
        )
        .expect("upstream query should be written");
        fs::write(
            override_lang_dir.join("highlights.scm"),
            "((comment) @comment)\n",
        )
        .expect("override query should be written");

        let mut seen = HashSet::new();
        let content = resolve_and_preprocess(
            upstream.to_str().expect("upstream path should be valid"),
            override_root
                .to_str()
                .expect("override path should be valid"),
            append_root.to_str().expect("append path should be valid"),
            "demo",
            "highlights",
            &mut seen,
        );

        assert_eq!(content, "((comment) @comment)\n");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn resolve_and_preprocess_appends_after_override() {
        let root = unique_test_root();
        let upstream = root.join("upstream");
        let upstream_dir = upstream.join("demo");
        let override_root = root.join("override");
        let override_lang_dir = override_root.join("demo");
        let append_root = root.join("append");
        let append_lang_dir = append_root.join("demo");

        fs::create_dir_all(&upstream_dir).expect("upstream dir should be created");
        fs::create_dir_all(&override_lang_dir).expect("override dir should be created");
        fs::create_dir_all(&append_lang_dir).expect("append dir should be created");
        fs::write(
            upstream_dir.join("highlights.scm"),
            "(bad_node_name) @error\n",
        )
        .expect("upstream query should be written");
        fs::write(
            override_lang_dir.join("highlights.scm"),
            "((comment) @comment)\n",
        )
        .expect("override query should be written");
        fs::write(
            append_lang_dir.join("highlights.scm"),
            "((string) @string)\n",
        )
        .expect("append query should be written");

        let mut seen = HashSet::new();
        let content = resolve_and_preprocess(
            upstream.to_str().expect("upstream path should be valid"),
            override_root
                .to_str()
                .expect("override path should be valid"),
            append_root.to_str().expect("append path should be valid"),
            "demo",
            "highlights",
            &mut seen,
        );

        assert_eq!(content, "((comment) @comment)\n\n((string) @string)\n");

        let _ = fs::remove_dir_all(root);
    }

    /// The working directory is process-wide, so tests that read relative query
    /// paths have to take turns. Without this they race each other and one of
    /// them intermittently sees the other's empty temporary tree.
    static CWD: Mutex<()> = Mutex::new(());

    pub(crate) fn in_directory<T>(
        root: &Path,
        body: impl FnOnce() -> T + std::panic::UnwindSafe,
    ) -> T {
        let guard = CWD
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let cwd = std::env::current_dir().expect("cwd should be available");
        std::env::set_current_dir(root).expect("should switch to temp dir");

        let result = std::panic::catch_unwind(body);

        std::env::set_current_dir(cwd).expect("should restore cwd");
        drop(guard);
        result.unwrap()
    }

    #[test]
    fn local_override_query_detection_checks_any_query_file() {
        let root = unique_test_root();
        let override_lang_dir = root.join("queries/override/demo");

        fs::create_dir_all(&override_lang_dir).expect("override dir should be created");
        fs::write(
            override_lang_dir.join("locals.scm"),
            "(node) @local.scope\n",
        )
        .expect("override query should be written");

        in_directory(&root, || {
            assert!(has_local_override_query("demo"));
            assert!(!has_local_override_query("missing"));
        });

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn query_source_name_prefers_configured_query_name() {
        let with_query_name: ParserInfo =
            toml::from_str("query_name = \"nu\"").expect("parser info should parse");
        let without_query_name: ParserInfo = toml::from_str("").expect("parser info should parse");

        assert_eq!(query_source_name("nushell", &with_query_name), "nu");
        assert_eq!(query_source_name("nushell", &without_query_name), "nushell");

        let queries = BTreeMap::from([
            (
                "default".to_string(),
                QueryInfo {
                    git: "https://github.com/nvim-treesitter/nvim-treesitter.git".to_string(),
                    rev: "default-rev".to_string(),
                    path: None,
                },
            ),
            (
                "nu".to_string(),
                QueryInfo {
                    git: "https://github.com/nushell/tree-sitter-nu.git".to_string(),
                    rev: "nu-rev".to_string(),
                    path: None,
                },
            ),
        ]);

        assert_eq!(
            resolve_query_source(&queries, query_source_name("nushell", &with_query_name)).rev,
            "nu-rev"
        );
        assert_eq!(
            resolve_query_source(&queries, query_source_name("nushell", &without_query_name)).rev,
            "default-rev"
        );
    }

    #[test]
    fn query_names_includes_override_only_languages() {
        let root = unique_test_root();
        let override_lang_dir = root.join("queries/override/demo");

        fs::create_dir_all(&override_lang_dir).expect("override dir should be created");
        fs::write(
            override_lang_dir.join("highlights.scm"),
            "((comment) @comment)\n",
        )
        .expect("override query should be written");

        in_directory(&root, || {
            assert_eq!(
                query_names().expect("query names should load"),
                vec!["demo"]
            );
        });

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn fetch_queries_fetches_a_parser_without_a_query_directory() {
        let root = unique_test_root();
        let source = root.join("source");
        let work = root.join("work");
        fs::create_dir_all(source.join("queries/llvm")).expect("source should be created");
        fs::create_dir_all(&work).expect("work directory should be created");
        fs::write(
            source.join("queries/llvm/highlights.scm"),
            "(comment) @comment\n",
        )
        .expect("query should be written");
        run_test_git(&source, &["init", "--quiet"]);
        run_test_git(&source, &["add", "."]);
        run_test_git(
            &source,
            &[
                "-c",
                "user.name=Lumis",
                "-c",
                "user.email=dev@lumis.sh",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--quiet",
                "-m",
                "queries",
            ],
        );
        let rev = run_test_git(&source, &["rev-parse", "HEAD"]);
        fs::write(
            work.join("languages.toml"),
            format!(
                "[queries.default]\ngit = \"{}\"\nrev = \"{rev}\"\npath = \"queries\"\n\n[parsers.llvm]\n",
                source.display()
            ),
        )
        .expect("languages.toml should be written");

        in_directory(&work, || fetch_queries("")).expect("queries should be fetched");

        assert_eq!(
            fs::read_to_string(work.join("queries/upstream/llvm/highlights.scm"))
                .expect("llvm should be fetched"),
            "(comment) @comment\n"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn strip_set_capture_patterns_handles_escaped_backslashes() {
        let content = r#"((hard_line_break
  "\\" @conceal)
  (#set! conceal ""))

((inline_link
  (link_destination) @_url) @_label
  (#set! @_label url @_url))

(comment) @comment
"#;

        let stripped = strip_set_capture_patterns(content);

        assert!(stripped.contains("hard_line_break"));
        assert!(!stripped.contains("inline_link"));
        assert!(stripped.contains("(comment) @comment"));
    }

    #[test]
    fn name_list_cell_keeps_catalog_order_and_marks_an_empty_list() {
        // Unsorted, because the cell mirrors `languages.toml` rather than
        // reordering it: that is the order `lumis languages show` prints.
        assert_eq!(name_list_cell(&["zsh", "sh"]), "zsh, sh");
        assert_eq!(name_list_cell(&[]), "—");
    }

    #[test]
    fn injected_languages_resolves_aliases_and_flags_names_from_the_document() {
        let query = r#"
((comment) @injection.content (#set! injection.language "comment"))
((x) @injection.content (#set! injection.language "python3"))
((y) @injection.content (#set! injection.language "python"))
((z) @injection.content (#set! injection.language "markdown"))
((w) @injection.content (#set! injection.language "not-a-language"))
; (#set! injection.language "rust") is commented out
((v) @injection.content
  (#set!
    injection.language
    "json"))
"#;

        assert_eq!(
            injected_languages(query, "markdown"),
            (vec!["comment", "json", "python"], false)
        );

        let fenced = r"(fenced_code_block (info_string (language) @injection.language) (code_fence_content) @injection.content)";
        assert_eq!(injected_languages(fenced, "markdown"), (vec![], true));

        // Pinned by a predicate to names the query lists, so not open-ended.
        let pinned = r#"
((call (member) @injection.language (template) @injection.content)
  (#eq? @injection.language "sql"))
((macro (identifier) @injection.language (tokens) @injection.content)
  (#any-of? @injection.language "html" "json" "pug"))
"#;
        assert_eq!(
            injected_languages(pinned, "javascript"),
            (vec!["html", "json", "sql"], false)
        );

        // `#match?` and `#not-any-of?` leave the name open.
        let open = r#"
((call (identifier) @injection.language (template) @injection.content)
  (#match? @injection.language "^[a-z]+$")
  (#not-any-of? @injection.language "svg" "css"))
"#;
        assert_eq!(injected_languages(open, "javascript"), (vec![], true));
    }

    #[test]
    fn extension_globs_drops_globs_that_are_not_bare_extensions() {
        let globs = [
            "*.sh".to_string(),
            "PKGBUILD".to_string(),
            ".bash_profile".to_string(),
            "*.sh.in".to_string(),
        ];

        assert_eq!(extension_globs(&globs), ["*.sh", "*.sh.in"]);
    }

    #[test]
    fn language_catalog_preserves_source_order_and_package_overrides() {
        let parsers = BTreeMap::from([
            (
                "alpha".to_string(),
                ParserInfo {
                    aliases: vec!["a".to_string()],
                    ..ParserInfo::default()
                },
            ),
            (
                "zeta".to_string(),
                ParserInfo {
                    wasm_name: Some("tree-sitter-shared".to_string()),
                    ..ParserInfo::default()
                },
            ),
        ]);
        let order = vec!["zeta".to_string(), "alpha".to_string()];
        let bundles = BTreeMap::from([
            (
                "web".to_string(),
                BundleInfo {
                    parsers: BundleParsers::List(vec!["alpha".to_string()]),
                    exclude: Vec::new(),
                    max_memory_mb: None,
                },
            ),
            (
                "full".to_string(),
                BundleInfo {
                    parsers: BundleParsers::All("all".to_string()),
                    exclude: vec!["zeta".to_string()],
                    max_memory_mb: None,
                },
            ),
        ]);

        let catalog = render_language_catalog(&parsers, &order, &bundles, "0.26")
            .expect("catalog should be generated");

        assert!(catalog.find("\"zeta\"").unwrap() < catalog.find("\"alpha\"").unwrap());
        assert!(catalog.contains("package_name: \"@lumis-sh/wasm-shared\""));
        assert!(catalog.contains("aliases: [\"a\"]"));
        // `parsers = "all"` expands to the catalog, in the same order, minus
        // anything `exclude` names. A parser left out of a bundle is still a
        // language: `zeta` keeps its catalog entry and its package.
        assert!(catalog.contains("\"full\" => [\"alpha\"]"));
        assert!(!catalog.contains("\"full\" => [\"zeta\""));
        assert!(catalog.contains("\"zeta\" => {"));
        assert!(catalog.contains("\"web\" => [\"alpha\"]"));
        assert!(catalog.contains("package_version_range: \"0.26\""));
        assert!(!catalog.contains("version:"));
    }

    #[test]
    fn tree_sitter_series_uses_semver_parsing() {
        assert_eq!(tree_sitter_series("0.26").unwrap(), "0.26");
        assert_eq!(tree_sitter_series("v0.26.11").unwrap(), "0.26");
        assert!(tree_sitter_series("latest").is_err());
        assert!(tree_sitter_series("not-a-version-0.26").is_err());
    }

    /// A new required grammar is a new dependency, so it has to be a new
    /// definition; one that requires nothing keeps the hash it had before
    /// `requires` existed.
    #[test]
    fn requires_is_part_of_the_definition_only_where_it_is_set() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let mut toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let hash = |toml: &LanguagesToml, wasm_name: &str| {
            let languages = packaged_languages(toml, wasm_name).expect("languages should load");
            language_definition_hash(toml, wasm_name, &languages).expect("hash")
        };

        let markdown = hash(&toml, "tree-sitter-markdown");
        let css = hash(&toml, "tree-sitter-css");
        toml.parsers
            .get_mut("markdown")
            .expect("markdown is in the catalog")
            .requires
            .clear();

        assert_ne!(hash(&toml, "tree-sitter-markdown"), markdown);
        assert_eq!(hash(&toml, "tree-sitter-css"), css);
    }

    #[test]
    fn preserving_a_shipped_parser_changes_its_definition() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let mut toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let hash = |toml: &LanguagesToml| {
            let languages = packaged_languages(toml, "tree-sitter-slim").expect("languages load");
            language_definition_hash(toml, "tree-sitter-slim", &languages).expect("hash")
        };

        let shipped = hash(&toml);
        toml.parsers.get_mut("slim").unwrap().generate = None;
        let default = hash(&toml);
        assert_ne!(default, shipped);
        toml.parsers.get_mut("slim").unwrap().generate = Some(true);
        assert_eq!(hash(&toml), default);
    }

    #[test]
    fn splitting_a_lexer_changes_its_definition() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let mut toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let hash = |toml: &LanguagesToml| {
            let languages = packaged_languages(toml, "tree-sitter-llvm").expect("languages load");
            language_definition_hash(toml, "tree-sitter-llvm", &languages).expect("hash")
        };

        let split = hash(&toml);
        toml.parsers.get_mut("llvm").unwrap().split_lexer = false;

        assert_ne!(hash(&toml), split);
    }

    #[test]
    fn compacting_tables_changes_its_definition() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let mut toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let hash = |toml: &LanguagesToml| {
            let languages = packaged_languages(toml, "tree-sitter-sql").expect("languages load");
            language_definition_hash(toml, "tree-sitter-sql", &languages).expect("hash")
        };

        let compact = hash(&toml);
        toml.parsers.get_mut("sql").unwrap().compact_tables = false;

        assert_ne!(hash(&toml), compact);
    }

    /// The dependency is the package, so the same grammar moving to another
    /// package is a new definition for everything that requires it.
    #[test]
    fn a_required_grammar_moving_package_is_a_new_definition() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let mut toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let hash = |toml: &LanguagesToml| {
            let languages =
                packaged_languages(toml, "tree-sitter-markdown").expect("languages should load");
            language_definition_hash(toml, "tree-sitter-markdown", &languages).expect("hash")
        };

        let before = hash(&toml);
        toml.parsers
            .get_mut("markdown_inline")
            .expect("markdown_inline is in the catalog")
            .wasm_name = Some("tree-sitter-markdown-inline".to_string());

        assert_ne!(hash(&toml), before);
    }

    // A split grammar is a dependency on both registries. Otherwise an Elixir
    // project that installs markdown renders its inline code plain, and a Node
    // one doesn't.
    #[test]
    fn a_required_grammar_is_a_dependency_on_npm_and_hex() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let wasm_name = |id: &str| {
            toml.parsers[id]
                .wasm_name
                .clone()
                .unwrap_or_else(|| format!("tree-sitter-{id}"))
        };

        let requiring = toml
            .parsers
            .iter()
            .filter(|(_, info)| !info.requires.is_empty())
            .collect::<Vec<_>>();
        assert!(
            requiring.len() >= 3,
            "markdown, mdx and jinja each require an inline grammar"
        );

        for (id, info) in requiring {
            let package = LanguagePackage {
                package_name: format!("@lumis-sh/wasm-{}", wasm_package_suffix(&wasm_name(id))),
                version: "0.26.0".into(),
                parser: ParserMetadata {
                    name: wasm_name(id),
                    grammar_name: id.clone(),
                    upstream_version: None,
                    revision: None,
                    sha256: String::new(),
                },
                languages: BTreeMap::from([(id.clone(), PackagedLanguage::default())]),
            };
            let (npm, _) =
                required_packages(&toml, &package.package_name, &package.languages, "0.26")
                    .expect("requires should resolve");
            let npm = npm
                .into_iter()
                .map(|(name, range)| (name, Value::String(range)))
                .collect::<serde_json::Map<_, _>>();
            let hex = hex_dependencies(&npm).expect("npm requirements should translate");

            let mut expected = info
                .requires
                .iter()
                .map(|required| (hex_app_name(&wasm_name(required)), "~> 0.26.0".to_string()))
                .collect::<Vec<_>>();
            expected.sort();
            assert_eq!(hex, expected, "{id}");
        }

        assert_eq!(
            mix_deps(&[("lumis_wasm_markdown_inline".into(), "~> 0.26.0".into())]),
            "\n      {:lumis_wasm_markdown_inline, \"~> 0.26.0\"}\n    "
        );
        assert_eq!(mix_deps(&[]), "", "a package needing nothing renders `[]`");
    }

    // A browser gets its queries from what a bundler or a CDN follows out of
    // the parser package, so every entry of the package has to import them.
    #[test]
    fn a_parser_package_imports_the_queries_entry_of_each_of_its_languages() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let package = LanguagePackage {
            package_name: "@lumis-sh/wasm-embedded-template".into(),
            version: "0.26.0".into(),
            parser: ParserMetadata {
                name: "tree-sitter-embedded-template".into(),
                grammar_name: "embedded_template".into(),
                upstream_version: None,
                revision: None,
                sha256: String::new(),
            },
            languages: BTreeMap::from([
                ("ejs".to_string(), PackagedLanguage::default()),
                ("erb".to_string(), PackagedLanguage::default()),
            ]),
        };
        let published = PublishedLanguagePackage::new(&package, "hash", 0);
        let entry = in_directory(&root, || {
            let toml = read_languages_toml().expect("languages.toml should parse");
            package_entry(
                &toml,
                "tree-sitter-embedded-template",
                &package,
                &published,
                "0.26",
                "0.26.3",
            )
            .expect("the entry should render")
        });

        for js in [&entry.js, &entry.workerd_js, &entry.edge_js] {
            for id in ["ejs", "erb"] {
                assert!(
                    js.contains(&format!(
                        "import {id}Queries from \"@lumis-sh/queries/{id}\"\n"
                    )),
                    "{js}"
                );
                assert!(js.contains(&format!("  queries: {id}Queries,\n")), "{js}");
            }
        }
        assert_eq!(
            entry.dependencies,
            BTreeMap::from([("@lumis-sh/queries".to_string(), "^0.26.3".to_string())]),
            "the range starts at the queries release that ships ejs and erb"
        );
    }

    #[test]
    fn a_hex_parser_package_does_not_depend_on_the_queries_package() {
        let dir = std::env::temp_dir().join(format!("lumis-mix-deps-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("the directory should be created");
        fs::write(
            dir.join("package.json"),
            json!({
                "dependencies": {
                    "@lumis-sh/queries": "^0.26.0",
                    "@lumis-sh/wasm-markdown-inline": "^0.26.0",
                }
            })
            .to_string(),
        )
        .expect("package.json should be written");

        let deps = staged_mix_deps(dir.to_str().expect("a UTF-8 path"));
        fs::remove_dir_all(&dir).expect("the directory should be removed");

        assert_eq!(
            deps.expect("dependencies should translate"),
            mix_deps(&[("lumis_wasm_markdown_inline".into(), "~> 0.26.0".into())])
        );
    }

    // Bundle membership is a cross-runtime promise: `@lumis-sh/wasm-bundle-web` and
    // `Lumis.Languages.load(:bundle_web)` must name the same languages. Every runtime
    // reads it from this one table, so the shipped catalog going stale is what would
    // break that, and `gen-catalog --check` only runs where a Rust toolchain does.
    #[test]
    fn shipped_bundles_match_languages_toml() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../languages.toml");
        let text = fs::read_to_string(&path).expect("languages.toml should be readable");
        let toml: LanguagesToml = toml::from_str(&text).expect("languages.toml should parse");
        let document: toml_edit::DocumentMut = text.parse().expect("languages.toml should parse");
        let order = document["parsers"]
            .as_table()
            .expect("languages.toml must contain a parsers table")
            .iter()
            .map(|(id, _)| id.to_string())
            .collect::<Vec<_>>();

        let expected = toml
            .bundles
            .iter()
            .map(|(name, bundle)| {
                let members = match &bundle.parsers {
                    BundleParsers::All(_) => order
                        .iter()
                        .filter(|id| !bundle.exclude.contains(id))
                        .cloned()
                        .collect(),
                    BundleParsers::List(list) => list.clone(),
                };
                (name.as_str(), members)
            })
            .collect::<BTreeMap<_, _>>();

        let shipped = lumis_wasm_runtime::catalog::BUNDLES
            .iter()
            .map(|(name, members)| {
                (
                    *name,
                    members
                        .iter()
                        .map(std::string::ToString::to_string)
                        .collect::<Vec<_>>(),
                )
            })
            .collect::<BTreeMap<_, _>>();

        assert_eq!(shipped, expected, "run `mise run langs-gen-catalog`");
        assert!(
            shipped.contains_key("full"),
            "bundles should include `full`"
        );
        assert!(
            shipped["full"].len() > 100,
            "`full` should be nearly every language"
        );
        // A parser `full` leaves out is still a language. It keeps its catalog
        // entry and its package; only the "everything" bundle skips it.
        for excluded in &toml.bundles["full"].exclude {
            assert!(
                !shipped["full"].contains(excluded),
                "`full` should not contain the excluded `{excluded}`"
            );
            assert!(
                lumis_wasm_runtime::catalog::find(excluded).is_some(),
                "`{excluded}` should still be in the catalog"
            );
        }
    }

    #[test]
    fn revision_only_theme_updates_are_ignored() {
        let previous = json!({
            "name": "demo",
            "appearance": "dark",
            "revision": "old",
            "highlights": {
                "normal": { "fg": "#ffffff", "bg": "#000000" }
            }
        });
        let current = json!({
            "name": "demo",
            "appearance": "dark",
            "revision": "new",
            "highlights": {
                "normal": { "fg": "#ffffff", "bg": "#000000" }
            }
        });

        assert!(is_revision_only_theme_update(&previous, &current));
    }

    #[test]
    fn actual_theme_updates_are_kept() {
        let previous = json!({
            "name": "demo",
            "appearance": "dark",
            "revision": "old",
            "highlights": {
                "normal": { "fg": "#ffffff", "bg": "#000000" }
            }
        });
        let current = json!({
            "name": "demo",
            "appearance": "dark",
            "revision": "new",
            "highlights": {
                "normal": { "fg": "#eeeeee", "bg": "#000000" }
            }
        });

        assert!(!is_revision_only_theme_update(&previous, &current));
        assert!(!is_revision_only_theme_update(&previous, &previous));
    }
}
