// Rust tests exercise pure helpers; NIF registration requires the BEAM host.
#![cfg_attr(test, allow(dead_code))]

use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::io::Write;
use std::ops::RangeInclusive;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;

use anyhow::{anyhow, Context, Result};
use lumis_core::annotations::{compose_annotations, Annotation, AnnotationRange, Position};
use lumis_core::decorations::DiffWordKind;
use lumis_core::elixir::{
    attr_values, ex_attr_values, line_specs_contain, ExAttrValue, ExCssOptions, ExFormatterOption,
    ExLineSpec, ExStyle, ExTextDecoration, ExTheme,
};
use lumis_core::events::{Decoration, HighlightEvent};
use lumis_core::formatter::BudgetExhausted;
use lumis_core::formatter::Formatter;
use lumis_core::languages::Language;
use lumis_core::{languages, themes};
use lumis_wasm_runtime::outline::{Definition, OutlineError};
use lumis_wasm_runtime::{
    catalog, store, HighlightOptions, Runtime, RuntimeError, StoreError, DEFAULT_MATCH_LIMIT,
};
use parking_lot::RwLock;
use rustler::{Atom, Encoder, Env, Error, NifMap, NifResult, NifStruct, Term};

/// Lazy per-theme cache to eliminate repeated allocations.
/// Themes are converted and cached on first access, amortizing the cost.
static THEME_CACHE: std::sync::LazyLock<RwLock<HashMap<String, ExTheme>>> =
    std::sync::LazyLock::new(|| RwLock::new(HashMap::new()));

// `LazyLock::get`, which `configure_store` needs, is newer than the MSRV.
#[allow(clippy::non_std_lazy_statics)]
static EXECUTOR: Lazy<Result<WasmExecutor>> = Lazy::new(|| {
    let _building = STORE_SETTLED.lock();
    WasmExecutor::new()
});

/// Held while the executor is being built, and while anything replaces the
/// paths it will be built from.
///
/// `Lazy::get` only reports initialization that has *finished*, so on its own it
/// is a check against a state a concurrent caller may be halfway into: a thread
/// inside `WasmExecutor::new` has already cloned `STORE_PATHS.lock` while
/// `configure_store` still sees `None` and replaces it. The executor would then
/// resolve against the old directories while every later store used the new
/// ones.
///
/// Taking this around both sides makes the two orderings the only ones
/// possible: either the replacement lands first and the executor is built from
/// it, or the executor is built first and the replacement is refused.
static STORE_SETTLED: std::sync::LazyLock<parking_lot::Mutex<()>> =
    std::sync::LazyLock::new(|| parking_lot::Mutex::new(()));

enum WasmJob {
    LoadNamed {
        name: String,
        reply: mpsc::SyncSender<Result<(), RuntimeError>>,
    },
    LoadNamedAll {
        names: Vec<String>,
        reply: mpsc::SyncSender<Vec<Result<(), RuntimeError>>>,
    },
    Highlight {
        source: String,
        language: String,
        rainbow_brackets: bool,
        word_diff: bool,
        match_limit: u32,
        time_limit_ms: Option<u64>,
        reply: mpsc::SyncSender<Result<Highlighted, RuntimeError>>,
    },
    Outline {
        source: String,
        language: &'static str,
        reply: mpsc::SyncSender<Result<Vec<Definition>, RuntimeError>>,
    },
}

/// Milliseconds a render may take: `nil` takes the default, `0` removes the
/// bound. `match_limit` spells the first of those the same way.
fn time_limit_ms(value: Option<u64>) -> Option<u64> {
    match value {
        Some(0) => None,
        Some(ms) => Some(ms),
        None => Some(lumis_wasm_runtime::DEFAULT_TIME_LIMIT),
    }
}

/// A highlight plus which limit bound it, if one did.
struct Highlighted {
    events: Vec<HighlightEvent<'static>>,
    budget: Option<BudgetExhausted>,
}

/// Why a load failed, at the granularity Elixir matches on.
///
/// A caller decides between "I typed the name wrong" and "it could not be
/// obtained"; the detail behind the second is usually not something a `case`
/// can act on, so those stay atoms.
///
/// A full Wasm store is the exception. `:failed_to_load_parser` said "this
/// parser could not be read or verified" about a parser that loads perfectly
/// well on its own, and pointed at retrying, which cannot work. It is reported
/// as `Lumis.ParserError` instead — the same exception `Lumis.highlight/2`
/// answers with, off the same `:store_full` reason — so the advice lives in one
/// place for both entry points.
///
/// So are queries that do not compile. `:failed_to_load_parser` called that "the
/// parser could not be read or loaded" when the parser had loaded and a query
/// written against its grammar was what failed, and it dropped Tree-sitter's
/// message, which names the line and the pattern. They come back as
/// `:invalid_queries`, the reason `Lumis.highlight/2` gives for the same
/// failure, with that message as the detail.
enum LoadFailure {
    UnknownLanguage,
    NotInstalled,
    Parser,
    /// The language that was refused, plus what Tree-sitter said about it.
    StoreFull(String, String),
    /// The language whose queries did not compile, plus what Tree-sitter said
    /// about them.
    Query(String, String),
}

impl Encoder for LoadFailure {
    fn encode<'a>(&self, env: Env<'a>) -> Term<'a> {
        match self {
            Self::UnknownLanguage => unknown_language().encode(env),
            Self::NotInstalled => not_installed().encode(env),
            Self::Parser => failed_to_load_parser().encode(env),
            // `{:parser, %{...}}`, the shape `Lumis.ParserError.from_nif/1`
            // takes, so a load reports a full store exactly as a highlight does.
            Self::StoreFull(language, message) => (
                parser(),
                ExParserFailure::new(language, store_full(), message.clone(), None),
            )
                .encode(env),
            Self::Query(language, message) => (
                parser(),
                ExParserFailure::new(language, invalid_queries(), message.clone(), None),
            )
                .encode(env),
        }
    }
}

impl From<&RuntimeError> for LoadFailure {
    fn from(error: &RuntimeError) -> Self {
        match error {
            RuntimeError::LanguageNotLoaded(_) => Self::UnknownLanguage,
            RuntimeError::StoreFull { language, message } => {
                Self::StoreFull(language.clone(), message.clone())
            }
            RuntimeError::Query { language, message } => {
                Self::Query(language.clone(), message.clone())
            }
            _ => Self::Parser,
        }
    }
}

/// The fields `Lumis.ParserError` is built from.
///
/// Elixir owns the exception struct, because the advice a missing parser needs
/// is "add it to mix.exs" here and "add it to package.json" in Node, off the
/// same `reason`. What crosses the boundary is the classification, never a
/// message for Elixir to match on.
#[derive(NifMap)]
struct ExParserFailure {
    language: String,
    /// The catalog package name with its `@lumis-sh/wasm-` prefix removed, so
    /// `Lumis.Packages` can spell the Hex dependency without this crate
    /// knowing how, and `store::package_suffix` stays the only place that
    /// knows how npm spells it.
    package_suffix: Option<String>,
    reason: Atom,
    detail: String,
}

impl ExParserFailure {
    /// The package comes from the store's error when it named one, and from the
    /// catalog otherwise, so a language nobody has installed still reports the
    /// dependency to add.
    fn new(language: &str, reason: Atom, detail: String, store: Option<&StoreError>) -> Self {
        let package_name = store
            .and_then(StoreError::package_name)
            .or_else(|| catalog::find(language).map(|entry| entry.package_name));

        Self {
            language: language.to_string(),
            package_suffix: package_name
                .and_then(store::package_suffix)
                .map(ToString::to_string),
            reason,
            detail,
        }
    }
}

/// The fields `Lumis.RenderError` is built from: everything that fails after,
/// or instead of, loading a parser.
#[derive(NifMap)]
struct ExRenderFailure {
    reason: Atom,
    detail: String,
}

/// `{:error, {:render, %{...}}}`, which `Lumis.highlight/2` turns into a
/// `Lumis.RenderError`.
fn render_failure(env: Env<'_>, reason: Atom, detail: String) -> Term<'_> {
    (error(), (render(), ExRenderFailure { reason, detail })).encode(env)
}

/// The fields `Lumis.ParserError` is built from, or `None` when no parser is to
/// blame for the failure.
///
/// Which side a `RuntimeError` falls on decides what the caller sees: a parser
/// that could not be loaded degrades to plain text, and everything else is still
/// an error, because a bad limit is a caller mistake and a broken Wasm runtime
/// has nothing left to render with.
///
/// The reason comes from [`StoreError::kind`] rather than from the message, for
/// the same reason `never_added` is checked rather than read out of the store's
/// error: a caller telling "add this parser to your dependencies" apart from
/// "the download timed out" must not be a substring match.
fn parser_failure(env: Env<'_>, failure: &RuntimeError, language: &str) -> Option<ExParserFailure> {
    let fields = |language: &str, reason: Atom, detail: String, store: Option<&StoreError>| {
        Some(ExParserFailure::new(language, reason, detail, store))
    };

    match failure {
        RuntimeError::Store { language, source } => {
            // `from_str` only ever sees the nine names `StoreErrorKind` spells,
            // so this cannot grow the atom table; the fallback is for a variant
            // added to that `#[non_exhaustive]` enum before this is updated.
            let reason = Atom::from_str(env, source.kind().as_str())
                .unwrap_or_else(|_| failed_to_load_parser());
            fields(language, reason, source.to_string(), Some(source))
        }
        RuntimeError::Parser { language, message } => {
            fields(language, invalid_parser(), message.clone(), None)
        }
        // Deliberately not `:invalid_parser`: this parser is valid, and the only
        // thing that helps is asking for fewer languages. Tree-sitter's wording
        // is the detail, since the number in it is the incoming parser's size
        // rather than anything a caller should read as a limit.
        RuntimeError::StoreFull { language, message } => {
            fields(language, store_full(), message.clone(), None)
        }
        RuntimeError::Query { language, message } => {
            fields(language, invalid_queries(), message.clone(), None)
        }
        RuntimeError::LanguageNotLoaded(language) => {
            fields(language, not_loaded(), failure.to_string(), None)
        }
        RuntimeError::UnknownLanguage(language) => {
            fields(language, unknown_language(), failure.to_string(), None)
        }
        RuntimeError::LanguageNotCached(language) => {
            fields(language, not_cached(), failure.to_string(), None)
        }
        RuntimeError::LanguageStoreUnavailable => {
            fields(language, store_unavailable(), failure.to_string(), None)
        }
        // A bad limit, a dead executor, and whatever is added to this
        // `#[non_exhaustive]` enum next: none is fixed by installing a parser.
        _ => None,
    }
}

/// The `{:error, {:render, %{...}}}` term for a failure no parser is to blame
/// for, which [`parser_failure`] answered `None` about.
fn render_failure_for<'a>(env: Env<'a>, failure: &RuntimeError) -> Term<'a> {
    match failure {
        RuntimeError::InvalidMatchLimit(_) => {
            render_failure(env, invalid_match_limit(), failure.to_string())
        }
        RuntimeError::Highlight(_) => render_failure(env, highlight_failed(), failure.to_string()),
        RuntimeError::ParseFailed(_) => render_failure(env, parse_failed(), failure.to_string()),
        // `Wasmtime` and `TreeSitter`, plus whatever is added to this
        // `#[non_exhaustive]` enum next: the WASM runtime itself is unusable.
        _ => render_failure(env, runtime_atom(), failure.to_string()),
    }
}

/// Directories the store reads and writes, as `Lumis.Application` configured
/// them. Elixir cannot set an OS environment variable the emulator's NIFs can
/// see, so `config :lumis` arrives here instead.
#[derive(Default)]
struct StorePaths {
    data_dir: Option<std::path::PathBuf>,
    /// `priv/parsers` of every installed `lumis_wasm_*` application.
    ///
    /// Elixir hands these over at boot for the same reason it hands over the
    /// lock: only the BEAM knows which applications are loaded, and a release
    /// has no project directory to infer them from.
    ///
    /// Empty is a real answer — this project depends on no parsers, so it may
    /// load none. It is never `None`, because an Elixir application always
    /// declares; only the CLI resolves without one.
    installed_dirs: Vec<std::path::PathBuf>,
    /// `priv/queries` of the `lumis_queries` application, when the project
    /// depends on it.
    queries_dirs: Vec<std::path::PathBuf>,
}

static STORE_PATHS: std::sync::LazyLock<RwLock<StorePaths>> =
    std::sync::LazyLock::new(|| RwLock::new(StorePaths::default()));

/// The same resolve and verify path the CLI uses, pointed at the directories
/// Lumis persists under.
///
/// `installed_dirs` is always `Some` here — a project declares its parsers by
/// depending on them — so the store never reaches past them, and the fetcher it
/// would reach through refuses rather than existing unused.
fn language_store(cache_dir: Option<std::path::PathBuf>) -> store::LanguageStore {
    let paths = STORE_PATHS.read();
    let cache_dir = store::resolve_data_dir(cache_dir.or_else(|| paths.data_dir.clone()));
    store::LanguageStore::new(
        store::StoreConfig {
            cache_dir,
            installed_dirs: Some(paths.installed_dirs.clone()),
        },
        Box::new(store::NoNetwork),
    )
    .with_queries_dirs(paths.queries_dirs.clone())
}

struct WasmExecutor {
    runtime: Arc<Runtime>,
    sender: mpsc::SyncSender<WasmJob>,
}

impl WasmExecutor {
    fn new() -> Result<Self> {
        // Sized to the machine, not capped. These threads exist for their 8 MiB
        // stacks: nested injections recurse per layer and overflow the BEAM
        // dirty-scheduler default, which crashes the VM rather than erroring.
        let workers = thread::available_parallelism().map_or(1, usize::from);
        let runtime = thread::Builder::new()
            .name("lumis-wasm-init".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || -> Result<Runtime, RuntimeError> {
                let runtime = Runtime::with_worker_limit(workers)?.with_store(language_store(None));
                for language in catalog::LANGUAGES {
                    runtime.declare_language(language.id, language.aliases);
                }
                Ok(runtime)
            })
            .context("could not spawn the Lumis WASM runtime initializer")?
            .join()
            .map_err(|_| anyhow!("Lumis WASM runtime initialization panicked"))??;
        let runtime = Arc::new(runtime);
        let (sender, receiver) = mpsc::sync_channel::<WasmJob>(workers * 2);
        let receiver = Arc::new(Mutex::new(receiver));

        for index in 0..workers {
            let runtime = Arc::clone(&runtime);
            let receiver = Arc::clone(&receiver);
            thread::Builder::new()
                .name(format!("lumis-wasm-{index}"))
                .stack_size(8 * 1024 * 1024)
                .spawn(move || loop {
                    let Ok(job) = receiver.lock().expect("executor lock poisoned").recv() else {
                        return;
                    };
                    match job {
                        WasmJob::LoadNamed { name, reply } => {
                            let _ = reply.send(runtime.load_named_language(&name));
                        }
                        WasmJob::LoadNamedAll { names, reply } => {
                            let _ = reply.send(runtime.load_named_languages(&names));
                        }
                        WasmJob::Highlight {
                            source,
                            language,
                            rainbow_brackets,
                            word_diff,
                            match_limit,
                            time_limit_ms,
                            reply,
                        } => {
                            let options = HighlightOptions {
                                rainbow_brackets,
                                word_diff,
                                match_limit,
                                time_limit_ms,
                                ..HighlightOptions::default()
                            };
                            let _ = reply.send(
                                runtime.highlight_with(&source, &language, &options).map(
                                    |output| Highlighted {
                                        events: output.events,
                                        budget: output.budget,
                                    },
                                ),
                            );
                        }
                        WasmJob::Outline {
                            source,
                            language,
                            reply,
                        } => {
                            let _ = reply.send(runtime.outline(&source, language));
                        }
                    }
                })
                .with_context(|| format!("could not spawn Lumis WASM worker {index}"))?;
        }

        Ok(Self { runtime, sender })
    }

    /// Resolving a language does a TLS handshake, which needs far more stack
    /// than a BEAM dirty scheduler has; run it on the executor's own threads.
    fn load_named_language(&self, name: &str) -> Result<(), LoadFailure> {
        let (reply, result) = mpsc::sync_channel(1);
        self.sender
            .send(WasmJob::LoadNamed {
                name: name.to_string(),
                reply,
            })
            .map_err(|_| LoadFailure::Parser)?;
        match result.recv().map_err(|_| LoadFailure::Parser)? {
            Ok(()) => Ok(()),
            Err(error) => Err(LoadFailure::from(&error)),
        }
    }

    /// [`Self::load_named_language`] for several names, whose queries compile
    /// in parallel. One result per name, in order.
    fn load_named_languages(&self, names: Vec<String>) -> Vec<Result<(), LoadFailure>> {
        let count = names.len();
        let (reply, result) = mpsc::sync_channel(1);
        let results = self
            .sender
            .send(WasmJob::LoadNamedAll { names, reply })
            .ok()
            .and_then(|()| result.recv().ok());
        match results {
            Some(results) => results
                .iter()
                .map(|result| result.as_ref().map_err(LoadFailure::from).copied())
                .collect(),
            None => (0..count).map(|_| Err(LoadFailure::Parser)).collect(),
        }
    }

    fn highlight(
        &self,
        source: &str,
        language: &str,
        decorations: Decorations,
        match_limit: u32,
        time_limit_ms: Option<u64>,
    ) -> Result<Highlighted, RuntimeError> {
        let (reply, result) = mpsc::sync_channel(1);
        self.sender
            .send(WasmJob::Highlight {
                source: source.to_string(),
                language: language.to_string(),
                rainbow_brackets: decorations.rainbow_brackets,
                word_diff: decorations.word_diff,
                match_limit,
                time_limit_ms,
                reply,
            })
            .map_err(|_| RuntimeError::Highlight("WASM executor is unavailable".into()))?;
        result.recv().map_err(|_| {
            RuntimeError::Highlight("WASM executor stopped before highlighting".into())
        })?
    }

    fn outline(
        &self,
        source: &str,
        language: &'static str,
    ) -> Result<Vec<Definition>, RuntimeError> {
        let (reply, result) = mpsc::sync_channel(1);
        self.sender
            .send(WasmJob::Outline {
                source: source.to_string(),
                language,
                reply,
            })
            .map_err(|_| RuntimeError::Highlight("WASM executor is unavailable".into()))?;
        result
            .recv()
            .map_err(|_| RuntimeError::Highlight("WASM executor stopped before outlining".into()))?
    }
}

rustler::atoms! {
    ok,
    error,

    // A render that succeeded as plain text because no parser could be loaded,
    // and the fields Elixir needs to say which one. Suffixed because `degraded`
    // reads as a predicate at the sites that encode it.
    degraded_atom = "degraded",
    event_start = "start",
    event_source = "source",
    event_end = "end",
    annotation_start,
    annotation_end,
    decoration_start,
    decoration_end,
    unknown_language,
    not_installed,
    failed_to_load_parser,

    // Which exception `Lumis.highlight/2` builds from the failure beside it.
    parser,
    render,

    // `Lumis.ParserError` reasons a `StoreError` does not name. The ones it does
    // come from `StoreErrorKind::as_str`, so every runtime spells them alike.
    not_loaded,
    not_cached,
    invalid_parser,
    invalid_queries,
    store_unavailable,
    store_full,

    // `Lumis.RenderError` reasons. Suffixed where a bare name would be shadowed
    // by a local binding at the site that encodes it.
    formatter_atom = "formatter",
    annotation_atom = "annotation",
    render_failed = "render",
    highlight_failed = "highlight",
    parse_failed = "parse",
    invalid_match_limit,

    // `Lumis.OutlineError` reasons, and the tag beside them.
    outline_atom = "outline",
    no_query,
    no_tree = "parse_failed",
    time_limit,
    match_limit,

    // `Lumis.Decoration.DiffWord` kinds.
    removed,
    added,
    runtime_atom = "runtime",
}

// The BEAM supplies enif_* symbols when loading the NIF, not in a Rust test executable.
#[cfg(not(test))]
rustler::init!("Elixir.Lumis.Native");

#[derive(Debug, NifMap)]
pub struct ExOptions<'a> {
    pub language: Option<&'a str>,
    pub formatter: ExFormatterOption,
    pub annotations: Vec<Term<'a>>,
    pub rainbow_brackets: bool,
    pub word_diff: bool,
    pub budget: ExBudget,
}

/// The `:budget` keyword list, which Elixir hands over as one map. `nil` in
/// either field selects Lumis's default for that dimension.
#[derive(Clone, Copy, Debug, NifMap)]
pub struct ExBudget {
    pub match_limit: Option<u32>,
    pub time_limit: Option<u64>,
}

impl ExBudget {
    fn match_limit(self) -> u32 {
        self.match_limit.unwrap_or(DEFAULT_MATCH_LIMIT)
    }

    fn time_limit_ms(self) -> Option<u64> {
        time_limit_ms(self.time_limit)
    }
}

#[derive(Clone, Debug, NifMap)]
struct ExAnnotationStart<'a> {
    range: (usize, usize),
    data: Term<'a>,
}

#[derive(Clone, Debug, NifStruct)]
#[module = "Lumis.Decoration.RainbowBracket"]
pub struct ExRainbowBracket {
    pub depth: usize,
}

#[derive(Clone, Debug, NifStruct)]
#[module = "Lumis.Decoration.DiffWord"]
pub struct ExDiffWord {
    pub kind: Atom,
}

impl ExDiffWord {
    fn new(kind: DiffWordKind) -> Self {
        Self {
            kind: match kind {
                DiffWordKind::Removed => removed(),
                DiffWordKind::Added => added(),
            },
        }
    }

    fn kind(&self) -> Option<DiffWordKind> {
        if self.kind == removed() {
            Some(DiffWordKind::Removed)
        } else if self.kind == added() {
            Some(DiffWordKind::Added)
        } else {
            None
        }
    }
}

/// The opt-in decorations a highlight composes into its syntax events.
#[derive(Clone, Copy, Debug)]
struct Decorations {
    rainbow_brackets: bool,
    word_diff: bool,
}

#[derive(Debug, NifMap)]
pub struct ExEventOptions<'a> {
    pub language: Option<&'a str>,
    pub annotations: Vec<Term<'a>>,
    pub rainbow_brackets: bool,
    pub word_diff: bool,
    pub budget: ExBudget,
}

#[derive(Debug, NifMap)]
struct ExStartEvent {
    scope: String,
    language: String,
}

#[derive(Debug, NifMap)]
struct ExSourceEvent {
    start: usize,
    end: usize,
}

enum CollectedEvent<'a> {
    Start { scope: String, language: String },
    Source { start: usize, end: usize },
    End,
    AnnotationStart(ExAnnotationStart<'a>),
    AnnotationEnd,
    DecorationStart(ExRainbowBracket),
    DiffWordStart(ExDiffWord),
    DecorationEnd,
}

impl<'a> CollectedEvent<'a> {
    fn encode(self, env: Env<'a>) -> Term<'a> {
        match self {
            Self::Start { scope, language } => {
                (event_start(), ExStartEvent { scope, language }).encode(env)
            }
            Self::Source { start, end } => {
                (event_source(), ExSourceEvent { start, end }).encode(env)
            }
            Self::End => event_end().encode(env),
            Self::AnnotationStart(annotation) => (annotation_start(), annotation).encode(env),
            Self::AnnotationEnd => annotation_end().encode(env),
            Self::DecorationStart(decoration) => (decoration_start(), decoration).encode(env),
            Self::DiffWordStart(decoration) => (decoration_start(), decoration).encode(env),
            Self::DecorationEnd => decoration_end().encode(env),
        }
    }
}

struct EventFormatter<'a> {
    language: Language,
    events: Mutex<Vec<CollectedEvent<'a>>>,
}

impl<'a> EventFormatter<'a> {
    fn new(language: Language) -> Self {
        Self {
            language,
            events: Mutex::new(Vec::new()),
        }
    }

    fn into_events(self) -> Vec<CollectedEvent<'a>> {
        self.events.into_inner().expect("event lock poisoned")
    }
}

impl<'a> Formatter<Term<'a>> for EventFormatter<'a> {
    fn language(&self) -> Language {
        self.language
    }

    fn render(
        &self,
        _source: &str,
        events: &[HighlightEvent<'_, Term<'a>>],
        _output: &mut dyn Write,
    ) -> std::io::Result<()> {
        let mut output = self.events.lock().expect("event lock poisoned");

        for event in events {
            let event = match event {
                HighlightEvent::Start {
                    scope_index,
                    language,
                } => CollectedEvent::Start {
                    scope: lumis_core::highlights::HIGHLIGHT_NAMES[*scope_index].to_owned(),
                    language: language.clone(),
                },
                HighlightEvent::Source { start, end } => CollectedEvent::Source {
                    start: *start,
                    end: *end,
                },
                HighlightEvent::End => CollectedEvent::End,
                HighlightEvent::AnnotationStart { range, data } => {
                    CollectedEvent::AnnotationStart(ExAnnotationStart {
                        range: (range.start, range.end),
                        data: **data,
                    })
                }
                HighlightEvent::AnnotationEnd => CollectedEvent::AnnotationEnd,
                HighlightEvent::DecorationStart {
                    decoration: Decoration::RainbowBracket { depth },
                } => CollectedEvent::DecorationStart(ExRainbowBracket { depth: *depth }),
                HighlightEvent::DecorationStart {
                    decoration: Decoration::DiffWord { kind },
                } => CollectedEvent::DiffWordStart(ExDiffWord::new(*kind)),
                HighlightEvent::DecorationEnd => CollectedEvent::DecorationEnd,
                // A kind this build predates: drop it rather than crossing the
                // NIF boundary with a shape Elixir has no clause for.
                _ => continue,
            };
            output.push(event);
        }

        Ok(())
    }
}

#[derive(Clone, Debug, NifMap)]
pub struct ExLanguagePackageRef<'a> {
    pub id: &'a str,
    pub aliases: Vec<&'a str>,
    pub package_name: &'a str,
}

#[derive(Clone, Debug, NifMap)]
pub struct ExLanguageInfo<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub parser: Option<&'a str>,
    pub package_name: Option<String>,
    pub aliases: Vec<&'a str>,
    pub extensions: Vec<&'a str>,
    pub globs: Vec<&'a str>,
    pub emacs_modes: Vec<&'a str>,
    pub shebangs: Vec<&'a str>,
}

impl From<languages::LanguageInfo> for ExLanguageInfo<'static> {
    fn from(language: languages::LanguageInfo) -> Self {
        Self {
            id: language.id,
            name: language.name,
            parser: language.parser,
            package_name: language
                .parser
                .map(|parser| format!("lumis_wasm_{}", parser.replace('-', "_"))),
            aliases: language.aliases.to_vec(),
            extensions: language.extensions,
            globs: language.globs.to_vec(),
            emacs_modes: language.emacs_modes.to_vec(),
            shebangs: language.shebangs.to_vec(),
        }
    }
}

#[derive(Clone, Debug, NifMap)]
pub struct ExThemeInfo<'a> {
    pub name: &'a str,
    pub appearance: &'a str,
}

impl From<&'static themes::Theme> for ExThemeInfo<'static> {
    fn from(theme: &'static themes::Theme) -> Self {
        Self {
            name: theme.name.as_str(),
            appearance: match theme.appearance {
                themes::Appearance::Light => "light",
                themes::Appearance::Dark => "dark",
            },
        }
    }
}

impl From<&catalog::LanguagePackageRef> for ExLanguagePackageRef<'static> {
    fn from(language: &catalog::LanguagePackageRef) -> Self {
        Self {
            id: language.id,
            aliases: language.aliases.to_vec(),
            package_name: language.package_name,
        }
    }
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
pub(crate) fn highlight<'a>(
    env: Env<'a>,
    source: &'a str,
    options: ExOptions<'a>,
) -> NifResult<Term<'a>> {
    let language = languages::Language::guess(options.language, source);
    let annotations = decode_annotations(options.annotations)?;
    // Keeps the language the caller asked for even when no parser answered for
    // it, so `class="language-typescript"` still says what the block is.
    let formatter = match options.formatter.into_formatter(language) {
        Ok(formatter) => formatter,
        Err(message) => return Ok(render_failure(env, formatter_atom(), message)),
    };

    let (Highlighted { events, budget }, degraded) = match syntax_events(
        env,
        source,
        language,
        Decorations {
            rainbow_brackets: options.rainbow_brackets,
            word_diff: options.word_diff,
        },
        options.budget.match_limit(),
        options.budget.time_limit_ms(),
    ) {
        Ok(highlighted) => highlighted,
        Err(failure) => return Ok(failure),
    };
    let events = match compose_annotations(source, &events, &annotations) {
        Ok(events) => events,
        Err(annotation_error) => {
            return Ok(render_failure(
                env,
                annotation_atom(),
                annotation_error.to_string(),
            ))
        }
    };

    let mut output = Vec::new();
    if let Err(render_error) = formatter.render_budgeted_or(source, &events, &mut output, budget) {
        return Ok(render_failure(
            env,
            render_failed(),
            render_error.to_string(),
        ));
    }
    let output = String::from_utf8(output)
        .map_err(|error| Error::Term(Box::new(format!("invalid formatter output: {error}"))))?;

    match degraded {
        Some(failure) => Ok((degraded_atom(), output, failure).encode(env)),
        None => Ok((ok(), output).encode(env)),
    }
}

/// The whole of `source` as one unhighlighted span: what a document highlights to
/// when there is no parser to walk it with.
fn plain_text(source: &str) -> Highlighted {
    Highlighted {
        events: vec![HighlightEvent::Source {
            start: 0,
            end: source.len(),
        }],
        budget: None,
    }
}

/// Syntax events for `source`, or the error term Elixir should receive.
///
/// A parser that could not be loaded is not an error: the document comes back as
/// plain text with the failure beside it.
fn syntax_events<'a>(
    env: Env<'a>,
    source: &str,
    language: Language,
    decorations: Decorations,
    match_limit: u32,
    time_limit: Option<u64>,
) -> Result<(Highlighted, Option<ExParserFailure>), Term<'a>> {
    if language == languages::Language::PlainText {
        return Ok((plain_text(source), None));
    }

    let executor =
        executor().map_err(|reason| render_failure(env, runtime_atom(), format!("{reason:#}")))?;

    match executor.highlight(
        source,
        language.id_name(),
        decorations,
        match_limit,
        time_limit,
    ) {
        Ok(highlighted) => Ok((highlighted, None)),
        Err(runtime_error) => match parser_failure(env, &runtime_error, language.id_name()) {
            Some(failure) => Ok((plain_text(source), Some(failure))),
            None => Err(render_failure_for(env, &runtime_error)),
        },
    }
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
pub(crate) fn highlight_events<'a>(
    env: Env<'a>,
    source: &'a str,
    options: ExEventOptions<'a>,
) -> NifResult<Term<'a>> {
    let language = Language::guess(options.language, source);
    let annotations = decode_annotations(options.annotations)?;
    let formatter = EventFormatter::new(language);

    let (Highlighted { events, budget }, degraded) = match syntax_events(
        env,
        source,
        language,
        Decorations {
            rainbow_brackets: options.rainbow_brackets,
            word_diff: options.word_diff,
        },
        options.budget.match_limit(),
        options.budget.time_limit_ms(),
    ) {
        Ok(highlighted) => highlighted,
        Err(failure) => return Ok(failure),
    };
    let events = match compose_annotations(source, &events, &annotations) {
        Ok(events) => events,
        Err(annotation_error) => {
            return Ok(render_failure(
                env,
                annotation_atom(),
                annotation_error.to_string(),
            ))
        }
    };

    formatter
        .render(source, &events, &mut std::io::sink())
        .map_err(|error| Error::Term(Box::new(error.to_string())))?;

    let events = formatter
        .into_events()
        .into_iter()
        .map(|event| event.encode(env))
        .collect::<Vec<_>>();

    // The resolved language rides along because detection happened here. A
    // formatter needs it to label its output, and asking Elixir to guess again
    // would run detection over the whole source a second time to reach an answer
    // this call already has. The budget rides along for the same reason: only a
    // custom formatter's `render/3` reads it, and `Lumis.highlight_events/3`
    // drops it.
    let budget = budget
        .map(|exhausted| Atom::from_str(env, exhausted.as_str()))
        .transpose()?;
    match degraded {
        Some(failure) => Ok((degraded_atom(), language.id_name(), events, failure).encode(env)),
        None => Ok((ok(), language.id_name(), events, budget).encode(env)),
    }
}

#[derive(Debug, NifStruct)]
#[module = "Range"]
struct ExRange {
    first: usize,
    last: usize,
    step: usize,
}

impl From<RangeInclusive<usize>> for ExRange {
    fn from(range: RangeInclusive<usize>) -> Self {
        Self {
            first: *range.start(),
            last: *range.end(),
            step: 1,
        }
    }
}

#[derive(Debug, NifStruct)]
#[module = "Lumis.Definition"]
struct ExDefinition {
    name: String,
    name_range: (usize, usize),
    kind: Atom,
    range: (usize, usize),
    lines: ExRange,
    doc_lines: Option<ExRange>,
    parent: Option<usize>,
    container: Option<String>,
    has_error: bool,
}

impl ExDefinition {
    fn new(env: Env<'_>, definition: Definition) -> NifResult<Self> {
        Ok(Self {
            name: definition.name,
            name_range: (definition.name_range.start, definition.name_range.end),
            kind: Atom::from_str(env, definition.kind.as_str())?,
            range: (definition.range.start, definition.range.end),
            lines: definition.lines.into(),
            doc_lines: definition.doc_lines.map(ExRange::from),
            parent: definition.parent,
            container: definition.container,
            has_error: definition.has_error,
        })
    }
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn outline<'a>(env: Env<'a>, source: &str, language: Option<&str>) -> NifResult<Term<'a>> {
    let language = Language::guess(language, source);
    let name = language.id_name();
    let definitions = if language == Language::PlainText {
        Err(OutlineError::NoQuery(name.to_string()).into())
    } else {
        match executor() {
            Ok(executor) => executor.outline(source, name),
            Err(reason) => {
                return Ok(outline_error(env, runtime_atom(), format!("{reason:#}")));
            }
        }
    };
    match definitions {
        Ok(definitions) => {
            let definitions = definitions
                .into_iter()
                .map(|definition| ExDefinition::new(env, definition))
                .collect::<NifResult<Vec<_>>>()?;
            Ok((ok(), definitions).encode(env))
        }
        Err(failure) => Ok(outline_failure(env, &failure, name)),
    }
}

/// `{:error, {:outline, %{...}}}` for a `Lumis.OutlineError`, or
/// `{:error, {:parser, %{...}}}` when the parser could not be loaded.
fn outline_failure<'a>(env: Env<'a>, failure: &RuntimeError, language: &str) -> Term<'a> {
    let reason = match failure {
        RuntimeError::Outline(OutlineError::NoQuery(_)) => no_query(),
        RuntimeError::Outline(OutlineError::TimeLimit) => time_limit(),
        RuntimeError::Outline(OutlineError::MatchLimit) => match_limit(),
        RuntimeError::Outline(OutlineError::ParseFailed(_)) | RuntimeError::ParseFailed(_) => {
            no_tree()
        }
        _ => match parser_failure(env, failure, language) {
            Some(fields) => return (error(), (parser(), fields)).encode(env),
            None => runtime_atom(),
        },
    };
    outline_error(env, reason, failure.to_string())
}

fn outline_error(env: Env<'_>, reason: Atom, detail: String) -> Term<'_> {
    (
        error(),
        (outline_atom(), ExRenderFailure { reason, detail }),
    )
        .encode(env)
}

/// Dirty because it reads the language's package from disk.
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyIo"))]
fn has_outline(language: &str) -> bool {
    let language = Language::guess(Some(language), "");
    language != Language::PlainText
        && executor().is_ok_and(|executor| {
            executor
                .runtime
                .has_outline(language.id_name())
                .unwrap_or(false)
        })
}

/// Reads the tagged tuples `Lumis.annotations_type/1` normalizes to:
/// `{:offset, start, end, data}`, or `{:position, {line, column}, {line,
/// column}, data}`. Elixir has already validated the shape and the ordering.
fn decode_annotations(annotations: Vec<Term<'_>>) -> NifResult<Vec<Annotation<Term<'_>>>> {
    annotations
        .into_iter()
        .map(|term| {
            let parts = rustler::types::tuple::get_tuple(term)?;
            let [kind, start, end, data] = parts.as_slice() else {
                return Err(Error::BadArg);
            };

            let range = match kind.atom_to_string()?.as_str() {
                "offset" => {
                    AnnotationRange::Offset(start.decode::<usize>()?..end.decode::<usize>()?)
                }
                "position" => {
                    AnnotationRange::Position(decode_position(*start)?..decode_position(*end)?)
                }
                _ => return Err(Error::BadArg),
            };

            Annotation::new(range, *data).map_err(|error| Error::Term(Box::new(error.to_string())))
        })
        .collect()
}

fn decode_position(term: Term<'_>) -> NifResult<Position> {
    let (line, column) = term.decode::<(usize, usize)>()?;
    Ok(Position::new(line, column))
}

fn executor() -> Result<&'static WasmExecutor> {
    EXECUTOR.as_ref().map_err(|error| anyhow!("{error:#}"))
}

/// Point the store at `data_dir`, overriding `LUMIS_DATA_DIR`, and apply
/// `lock_path` if a lock is there.
///
/// Returns false once the store exists, since the paths are read when it is
/// built. `Lumis.Application.configure_store/0` calls this ahead of every
/// Elixir entry point that reaches the store, which can run before the
/// application starts.
#[cfg_attr(not(test), rustler::nif)]
fn configure_store(
    data_dir: Option<String>,
    installed_dirs: Vec<String>,
    queries_dirs: Vec<String>,
) -> bool {
    let _settled = STORE_SETTLED.lock();
    if Lazy::get(&EXECUTOR).is_some() {
        return false;
    }
    let mut paths = STORE_PATHS.write();
    paths.data_dir = data_dir.map(std::path::PathBuf::from);
    paths.installed_dirs = installed_dirs
        .into_iter()
        .map(std::path::PathBuf::from)
        .collect();
    paths.queries_dirs = queries_dirs
        .into_iter()
        .map(std::path::PathBuf::from)
        .collect();

    let compile_cache = store::resolve_data_dir(paths.data_dir.clone());
    lumis_wasm_runtime::set_compile_cache_dir(compile_cache);
    true
}

/// Whether `name` is a language this project never added.
///
/// Checked here rather than read out of the store's error, for the same reason
/// `refused_by_lock` is: the alternative is matching on a message.
///
/// A parser is a dependency. Not having added one is not a failure to fetch, it
/// is an answer — the same answer JavaScript gives for an `@lumis-sh/wasm-*`
/// package that is not in `package.json`.
fn never_added(name: &str) -> bool {
    let paths = STORE_PATHS.read();
    let Some(entry) = catalog::find(name) else {
        return false;
    };
    let Some(suffix) = store::package_suffix(entry.package_name) else {
        return false;
    };
    let file = format!("{suffix}.lumis.json");

    !paths
        .installed_dirs
        .iter()
        .any(|dir| dir.join(&file).is_file())
}

/// Resolve, download, verify and load `name` through the shared store.
///
/// Elixir no longer fetches anything: this is the same path the CLI takes, so
/// both cache the same bytes in the same place under the same names.
///
/// Naming a language explicitly is a developer's decision, so a lock that does
/// not pin it is an error. A language an *injection* names is content, and that
/// one leaves its block plain instead — `ARCHITECTURE.md` calls that "a failure
/// costs one block, not the document".
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn load_language_by_name<'a>(env: Env<'a>, name: &str) -> Term<'a> {
    if never_added(name) {
        return (error(), LoadFailure::NotInstalled).encode(env);
    }
    let result = executor()
        .map_err(|_| LoadFailure::Parser)
        .and_then(|runtime| runtime.load_named_language(name));
    match result {
        Ok(()) => ok().encode(env),
        Err(failure) => (error(), failure).encode(env),
    }
}

/// [`load_language_by_name`] for a list, answering `:ok` or `{:error, reason}`
/// per name, in order. Loading a list together lets its queries compile in
/// parallel, which is most of what a language costs to load.
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn load_languages_by_name(env: Env<'_>, names: Vec<String>) -> Term<'_> {
    let (absent, present): (Vec<_>, Vec<_>) = names
        .into_iter()
        .enumerate()
        .partition(|(_, name)| never_added(name));
    let (indices, present): (Vec<usize>, Vec<String>) = present.into_iter().unzip();
    let loaded = match executor() {
        Ok(executor) => executor.load_named_languages(present),
        Err(_) => indices.iter().map(|_| Err(LoadFailure::Parser)).collect(),
    };

    let mut answers: Vec<(usize, Result<(), LoadFailure>)> = absent
        .into_iter()
        .map(|(index, _)| (index, Err(LoadFailure::NotInstalled)))
        .chain(indices.into_iter().zip(loaded))
        .collect();
    answers.sort_by_key(|(index, _)| *index);
    answers
        .into_iter()
        .map(|(_, answer)| match answer {
            Ok(()) => ok().encode(env),
            Err(failure) => (error(), failure).encode(env),
        })
        .collect::<Vec<_>>()
        .encode(env)
}

/// Dirty because the source is caller-supplied and unbounded: detection runs
/// regexes over it, so a large document would hold a normal scheduler past the
/// 1 ms budget.
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn guess_language(name: Option<&str>, source: &str) -> &'static str {
    languages::Language::guess(name, source).id_name()
}

#[cfg_attr(not(test), rustler::nif)]
fn has_language(name: &str) -> bool {
    executor().is_ok_and(|executor| executor.runtime.has_language(name))
}

#[cfg_attr(not(test), rustler::nif)]
fn loaded_languages() -> Vec<String> {
    executor()
        .map(|executor| executor.runtime.loaded_languages())
        .unwrap_or_default()
}

#[cfg_attr(not(test), rustler::nif)]
fn language_package_refs() -> Vec<ExLanguagePackageRef<'static>> {
    catalog::LANGUAGES
        .iter()
        .map(ExLanguagePackageRef::from)
        .collect()
}

/// The lowest parser package version this build accepts.
///
/// One value for the whole catalog rather than a field on every error, which is
/// how JavaScript carries the same thing — `generated/package-version-range.js`
/// is a module constant. `Lumis.Packages.requirement/0` writes the `~>` around
/// it, so the dependency `Lumis.ParserError` names cannot go stale.
///
/// The lowest version rather than the range itself, because `~>` does not mean
/// what the range does: the catalog says `0.26`, which semver reads as
/// `>=0.26.0, <0.27.0`, while Mix reads `~> 0.26` as `>= 0.26.0 and < 1.0.0`.
/// Only `~> 0.26.0` is the bound the store enforces.
#[cfg_attr(not(test), rustler::nif)]
fn lowest_compatible_package_version() -> String {
    store::lowest_compatible_package_version()
}

#[cfg_attr(not(test), rustler::nif)]
fn language_bundles() -> HashMap<&'static str, Vec<&'static str>> {
    catalog::BUNDLES
        .iter()
        .map(|(name, members)| (*name, members.to_vec()))
        .collect()
}

#[cfg_attr(not(test), rustler::nif)]
fn available_languages() -> Vec<ExLanguageInfo<'static>> {
    languages::available_languages()
        .into_iter()
        .map(ExLanguageInfo::from)
        .collect()
}

#[cfg_attr(not(test), rustler::nif)]
fn language_info(name: &str) -> Option<ExLanguageInfo<'static>> {
    name.parse::<languages::Language>()
        .ok()
        .map(|language| ExLanguageInfo::from(language.info()))
}

/// `code_fence::parse_meta` with each field in a shape `Lumis.CodeFenceMeta`
/// builds its struct from: line ranges as `{start, end}` pairs, and
/// `highlight_lines_style` as `"theme"` or the CSS written, which is how the
/// shared fixture spells it too.
#[derive(Debug, NifMap)]
pub struct ExCodeFenceMeta {
    pub theme: Option<String>,
    pub pre_class: Option<String>,
    pub highlight_lines: Option<Vec<(usize, usize)>>,
    pub highlight_lines_style: Option<String>,
    pub highlight_lines_class: Option<String>,
    pub include_highlights: Option<bool>,
    pub unrecognized: Vec<(String, Option<String>)>,
}

impl From<lumis_core::code_fence::CodeFenceMeta> for ExCodeFenceMeta {
    fn from(meta: lumis_core::code_fence::CodeFenceMeta) -> Self {
        use lumis_core::formatter::html_inline::HighlightLinesStyle;

        Self {
            theme: meta.theme,
            pre_class: meta.pre_class,
            highlight_lines: meta.highlight_lines.map(|ranges| {
                ranges
                    .into_iter()
                    .map(|range| (*range.start(), *range.end()))
                    .collect()
            }),
            highlight_lines_style: meta.highlight_lines_style.map(|style| match style {
                HighlightLinesStyle::Theme => "theme".to_string(),
                HighlightLinesStyle::Style(css) => css,
            }),
            highlight_lines_class: meta.highlight_lines_class,
            include_highlights: meta.include_highlights,
            unrecognized: meta
                .unrecognized
                .into_iter()
                .map(|attribute| (attribute.name, attribute.value))
                .collect(),
        }
    }
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn parse_code_fence_meta(meta: &str) -> ExCodeFenceMeta {
    lumis_core::code_fence::parse_meta(meta).into()
}

#[cfg_attr(not(test), rustler::nif)]
fn available_themes() -> Vec<ExThemeInfo<'static>> {
    // Rust's `available_themes` yields whole themes, which carry more than the
    // wire needs; the summary is built here rather than shipping 246 of them.
    let mut summaries: Vec<ExThemeInfo<'static>> =
        themes::available_themes().map(ExThemeInfo::from).collect();
    summaries.sort_unstable_by_key(|theme| theme.name);
    summaries
}

#[cfg_attr(not(test), rustler::nif)]
fn closest_theme(
    background: Option<&str>,
    foreground: Option<&str>,
    ansi: Option<Vec<Option<&str>>>,
) -> NifResult<Option<ExTheme>> {
    let mut colors = themes::TerminalColors::default();
    colors.background = theme_color(background)?;
    colors.foreground = theme_color(foreground)?;
    if let Some(ansi) = ansi {
        if ansi.len() != 16 {
            return Err(Error::BadArg);
        }
        for (index, hex) in ansi.into_iter().enumerate() {
            colors.ansi[index] = theme_color(hex)?;
        }
    }
    Ok(themes::closest(&colors).map(ExTheme::from))
}

fn theme_color(hex: Option<&str>) -> NifResult<Option<(u8, u8, u8)>> {
    hex.map(|value| lumis_core::formatter::ansi::hex_to_rgb(value).ok_or(Error::BadArg))
        .transpose()
}

#[cfg_attr(not(test), rustler::nif)]
fn get_theme(name: &str) -> NifResult<ExTheme> {
    // Fast path: check if theme is already cached (read lock)
    {
        let cache = THEME_CACHE.read();
        if let Some(cached_theme) = cache.get(name) {
            return Ok(cached_theme.clone());
        }
    }

    // Slow path: load theme, convert, and cache it (write lock)
    let theme = themes::get(name).map_err(|_e| Error::Atom("error"))?;
    let ex_theme = ExTheme::from(&theme);

    // Cache the converted theme for future calls
    {
        let mut cache = THEME_CACHE.write();
        cache.insert(name.to_string(), ex_theme.clone());
    }

    Ok(ex_theme)
}

#[cfg_attr(not(test), rustler::nif)]
fn build_theme_from_file(path: &str) -> NifResult<ExTheme> {
    themes::from_file(path)
        .map(|theme| ExTheme::from(&theme))
        .map_err(|_e| Error::Atom("error"))
}

#[cfg_attr(not(test), rustler::nif)]
fn build_theme_from_json_string(json_string: &str) -> NifResult<ExTheme> {
    themes::from_json(json_string)
        .map(|theme| ExTheme::from(&theme))
        .map_err(|_e| Error::Atom("error"))
}

#[cfg_attr(not(test), rustler::nif)]
fn theme_css_from_name(name: &str, options: ExCssOptions) -> NifResult<String> {
    let theme = themes::get(name).map_err(|_e| Error::Atom("error"))?;
    Ok(build_theme_css(&theme, options))
}

#[cfg_attr(not(test), rustler::nif)]
fn theme_css_from_theme(theme: ExTheme, options: ExCssOptions) -> String {
    build_theme_css(&theme.into(), options)
}

fn build_theme_css(theme: &themes::Theme, options: ExCssOptions) -> String {
    let mut builder = themes::CssBuilder::new(theme);

    #[allow(
        deprecated,
        reason = "preserve the caller's legacy enable_italic option"
    )]
    builder
        .layout(options.layout)
        .enable_italic(options.enable_italic)
        .scope(options.scope)
        .container_selector(options.container_selector);

    builder.container_style(options.container_style);

    builder.build()
}

#[cfg_attr(not(test), rustler::nif)]
fn ansi_hex_to_rgb(hex: &str) -> Option<(u8, u8, u8)> {
    lumis_core::formatter::ansi::hex_to_rgb(hex)
}

#[cfg_attr(not(test), rustler::nif)]
fn ansi_rgb_to_ansi(r: u8, g: u8, b: u8, is_background: bool) -> String {
    lumis_core::formatter::ansi::rgb_to_ansi(r, g, b, is_background)
}

#[cfg_attr(not(test), rustler::nif)]
fn ansi_style_to_ansi(style: ExStyle) -> String {
    lumis_core::formatter::ansi::style_to_ansi(&style.into())
}

#[cfg_attr(not(test), rustler::nif)]
fn ansi_paint(text: &str, style: ExStyle) -> String {
    lumis_core::formatter::ansi::paint(text, &style.into())
}

#[cfg_attr(not(test), rustler::nif)]
fn ansi_reset() -> &'static str {
    lumis_core::formatter::ansi::ANSI_RESET
}

/// Every scope's style for one theme and language, resolved the way the
/// built-in terminal formatter resolves it.
///
/// The per-token counterpart of the rest of these, split for the same reason as
/// [`html_span_attrs`]. `Theme::get_style` walks a scope up to its parent and
/// consults the rainbow-bracket fallbacks, so an Elixir formatter that looks a
/// scope up in `theme.highlights` itself gets a different answer than
/// `:terminal` does. There are only ever 293 answers, so all of them come back
/// at once and Elixir never resolves anything.
#[cfg_attr(not(test), rustler::nif)]
fn ansi_styles(theme: Option<ExTheme>, language: &str) -> HashMap<&'static str, ExStyle> {
    let Some(theme) = theme.map(themes::Theme::from) else {
        return HashMap::new();
    };
    let language = Language::guess(Some(language), "");

    lumis_core::highlights::HIGHLIGHT_NAMES
        .iter()
        .filter_map(|scope| {
            let specialized = format!("{scope}.{}", language.id_name());
            let style = theme
                .get_style(&specialized)
                .or_else(|| theme.get_style(scope))?;
            Some((*scope, ExStyle::from(style)))
        })
        .collect()
}

/// `lumis_core::formatter::html`, reachable from Elixir.
///
/// A formatter written in Elixir needs the same pieces the built-in HTML
/// formatters are assembled from. These hand them over rather than let every
/// formatter grow its own copy, which is how `examples/annotations.exs` shipped
/// an `escape` missing `'` and a `scope_to_class` that could not express the
/// `l-text` fallback at all.
///
/// The split is by call frequency, not by taste. What a formatter calls once per
/// document crosses the boundary as a call. The two things it calls once per
/// token cross once per document as a table instead, because 5000 NIF calls to
/// look up a constant is not what reusing the Rust core should cost.
#[cfg_attr(not(test), rustler::nif)]
fn html_escape(text: &str) -> String {
    lumis_core::formatter::html::escape(text)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_escape_braces(text: &str) -> String {
    lumis_core::formatter::html::escape_braces(text)
}

/// Every highlight scope and the class `:html_linked` gives it.
///
/// `scope_to_class` is a lookup into two generated 293-row tables, so Elixir
/// cannot spell it without copying them. The whole table crosses once instead.
#[cfg_attr(not(test), rustler::nif)]
fn html_classes() -> HashMap<&'static str, String> {
    lumis_core::highlights::HIGHLIGHT_NAMES
        .iter()
        .map(|scope| (*scope, lumis_core::formatter::html::scope_to_class(scope)))
        .collect()
}

/// Every scope's `<span>` attributes for one theme, language and option set.
///
/// The per-token counterpart of [`html_classes`]. `span_inline_attrs` resolves a
/// scope against a theme, and sending the theme across the boundary once per
/// token to do that would cost more than the highlighting did. There are only
/// ever 293 answers, so all of them come back at once.
#[cfg_attr(not(test), rustler::nif)]
fn html_span_attrs(
    theme: Option<ExTheme>,
    language: &str,
    italic: bool,
    include_highlights: bool,
) -> HashMap<&'static str, String> {
    let theme = theme.map(|theme| legacy_italic(themes::Theme::from(theme), italic));
    let language = Language::guess(Some(language), "");

    lumis_core::highlights::HIGHLIGHT_NAMES
        .iter()
        .map(|scope| {
            let attrs = lumis_core::formatter::html::span_inline_attrs(
                Some(language),
                scope,
                theme.as_ref(),
                include_highlights,
            );
            (*scope, attrs)
        })
        .collect()
}

fn html_open_tag(name: &str, attrs: lumis_core::formatter::html::HtmlAttrs) -> NifResult<String> {
    let mut output = Vec::new();
    lumis_core::formatter::html::open_tag(&mut output, name, &attrs)
        .map_err(|error| Error::Term(Box::new(error.to_string())))?;
    html_utf8(output)
}

fn pre_attrs_impl(
    pre_class: Option<String>,
    theme: Option<ExTheme>,
    attrs: Vec<(String, ExAttrValue)>,
) -> lumis_core::formatter::html::HtmlAttrs {
    let theme = theme.map(themes::Theme::from);
    lumis_core::formatter::html::pre_attrs(
        pre_class.as_deref(),
        theme.as_ref(),
        &attr_values(attrs),
    )
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn html_pre_attrs(
    pre_class: Option<String>,
    theme: Option<ExTheme>,
    attrs: Vec<(String, ExAttrValue)>,
) -> Vec<(String, ExAttrValue)> {
    ex_attr_values(pre_attrs_impl(pre_class, theme, attrs))
}

#[cfg_attr(not(test), rustler::nif)]
fn html_open_pre_tag(
    pre_class: Option<String>,
    theme: Option<ExTheme>,
    attrs: Vec<(String, ExAttrValue)>,
) -> NifResult<String> {
    html_open_tag("pre", pre_attrs_impl(pre_class, theme, attrs))
}

fn code_attrs_impl(
    language: &str,
    attrs: Vec<(String, ExAttrValue)>,
) -> lumis_core::formatter::html::HtmlAttrs {
    lumis_core::formatter::html::code_attrs(
        &Language::guess(Some(language), ""),
        &attr_values(attrs),
    )
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn html_code_attrs(
    language: &str,
    attrs: Vec<(String, ExAttrValue)>,
) -> Vec<(String, ExAttrValue)> {
    ex_attr_values(code_attrs_impl(language, attrs))
}

#[cfg_attr(not(test), rustler::nif)]
fn html_open_code_tag(language: &str, attrs: Vec<(String, ExAttrValue)>) -> NifResult<String> {
    html_open_tag("code", code_attrs_impl(language, attrs))
}

/// Render any opening tag from attributes, so a custom Elixir formatter has the
/// escaping renderer the `*_attrs` helpers are built for.
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn html_open_tag_from_attrs(name: &str, attrs: Vec<(String, ExAttrValue)>) -> NifResult<String> {
    html_open_tag(name, attr_values(attrs))
}

#[cfg_attr(not(test), rustler::nif)]
fn html_valid_attr_name(name: &str) -> bool {
    lumis_core::formatter::html::is_valid_attr_name(name)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_closing_tags() -> NifResult<String> {
    let mut output = Vec::new();
    lumis_core::formatter::html::closing_tags(&mut output)
        .map_err(|error| Error::Term(Box::new(error.to_string())))?;
    html_utf8(output)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_wrap_line(
    line_number: usize,
    content: &str,
    class_suffix: Option<String>,
    style: Option<String>,
) -> String {
    lumis_core::formatter::html::wrap_line(
        line_number,
        content,
        class_suffix.as_deref(),
        style.as_deref(),
    )
}

#[cfg_attr(not(test), rustler::nif)]
fn html_escape_attr(value: &str) -> String {
    lumis_core::formatter::html::escape_attr(value)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_sanitize_theme_name(name: &str) -> String {
    lumis_core::formatter::html::sanitize_theme_name(name)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_css_variable_names(css_variable_prefix: &str, theme_name: &str) -> Vec<String> {
    lumis_core::formatter::html::css_variable_names(css_variable_prefix, theme_name)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_text_decoration(text_decoration: ExTextDecoration) -> &'static str {
    lumis_core::formatter::html::text_decoration(&text_decoration.into())
}

#[cfg_attr(not(test), rustler::nif)]
fn html_style_to_css(style: ExStyle, italic: bool, separator: &str) -> String {
    let mut style = themes::Style::from(style);
    style.italic &= italic;
    style.css(separator)
}

/// Applies Elixir's deprecated `italic: false` by clearing the theme's italics.
fn legacy_italic(theme: themes::Theme, italic: bool) -> themes::Theme {
    if italic {
        return theme;
    }
    theme.map_styles(|_, mut style| {
        style.italic = false;
        style
    })
}

#[cfg_attr(not(test), rustler::nif)]
fn html_close_pre_tag() -> NifResult<String> {
    let mut output = Vec::new();
    lumis_core::formatter::html::close_pre_tag(&mut output)
        .map_err(|error| Error::Term(Box::new(error.to_string())))?;
    html_utf8(output)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_close_code_tag() -> NifResult<String> {
    let mut output = Vec::new();
    lumis_core::formatter::html::close_code_tag(&mut output)
        .map_err(|error| Error::Term(Box::new(error.to_string())))?;
    html_utf8(output)
}

/// Every scope's multi-theme `<span>` attributes, for one theme set and language.
///
/// The multi-theme counterpart of [`html_span_attrs`], split for the same
/// reason: sending the whole theme set across the boundary once per token to
/// resolve one scope would cost more than the highlighting did.
#[cfg_attr(not(test), rustler::nif)]
fn html_multi_themes_span_attrs(
    themes_map: HashMap<String, ExTheme>,
    default_theme: Option<String>,
    css_variable_prefix: &str,
    language: &str,
    italic: bool,
    include_highlights: bool,
) -> HashMap<&'static str, String> {
    let themes_map: HashMap<String, themes::Theme> = themes_map
        .into_iter()
        .map(|(name, theme)| (name, legacy_italic(themes::Theme::from(theme), italic)))
        .collect();
    let language = Language::guess(Some(language), "");

    lumis_core::highlights::HIGHLIGHT_NAMES
        .iter()
        .map(|scope| {
            let attrs = lumis_core::formatter::html::span_multi_themes_attrs(
                scope,
                Some(language),
                &themes_map,
                default_theme.as_deref(),
                css_variable_prefix,
                include_highlights,
            );
            (*scope, attrs)
        })
        .collect()
}

fn multi_themes_pre_attrs_impl(
    pre_class: Option<String>,
    themes_map: HashMap<String, ExTheme>,
    default_theme: Option<String>,
    css_variable_prefix: &str,
    attrs: Vec<(String, ExAttrValue)>,
) -> lumis_core::formatter::html::HtmlAttrs {
    let themes_map: HashMap<String, themes::Theme> = themes_map
        .into_iter()
        .map(|(name, theme)| (name, themes::Theme::from(theme)))
        .collect();

    lumis_core::formatter::html::multi_themes_pre_attrs(
        pre_class.as_deref(),
        &themes_map,
        default_theme.as_deref(),
        css_variable_prefix,
        &attr_values(attrs),
    )
}

#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn html_multi_themes_pre_attrs(
    pre_class: Option<String>,
    themes_map: HashMap<String, ExTheme>,
    default_theme: Option<String>,
    css_variable_prefix: &str,
    attrs: Vec<(String, ExAttrValue)>,
) -> Vec<(String, ExAttrValue)> {
    ex_attr_values(multi_themes_pre_attrs_impl(
        pre_class,
        themes_map,
        default_theme,
        css_variable_prefix,
        attrs,
    ))
}

#[cfg_attr(not(test), rustler::nif)]
fn html_open_multi_themes_pre_tag(
    pre_class: Option<String>,
    themes_map: HashMap<String, ExTheme>,
    default_theme: Option<String>,
    css_variable_prefix: &str,
    attrs: Vec<(String, ExAttrValue)>,
) -> NifResult<String> {
    html_open_tag(
        "pre",
        multi_themes_pre_attrs_impl(
            pre_class,
            themes_map,
            default_theme,
            css_variable_prefix,
            attrs,
        ),
    )
}

#[cfg_attr(not(test), rustler::nif)]
fn html_line_is_highlighted(lines: Vec<ExLineSpec>, line_number: usize) -> bool {
    line_specs_contain(&lines, line_number)
}

#[cfg_attr(not(test), rustler::nif)]
fn html_highlight_line_class(
    lines: Vec<ExLineSpec>,
    line_number: usize,
    class: Option<String>,
    default_class: Option<String>,
) -> Option<String> {
    if line_specs_contain(&lines, line_number) {
        class.or(default_class)
    } else {
        None
    }
}

/// The event stream rendered into HTML lines, with spans reopened across newlines.
///
/// The one helper an Elixir formatter cannot assemble from the others, because
/// closing and reopening the open spans at every newline is the part that is
/// easy to get wrong. `attrs` is a table from [`html_span_attrs`] or
/// [`html_multi_themes_span_attrs`], so the whole render costs one call rather
/// than one per token.
#[cfg_attr(not(test), rustler::nif(schedule = "DirtyCpu"))]
fn html_render_lines_from_events(
    source: &str,
    events: Vec<Term<'_>>,
    attrs: HashMap<String, String>,
) -> Vec<String> {
    let mut scopes: Vec<String> = Vec::new();
    let mut decoded: Vec<HighlightEvent<'static>> = Vec::with_capacity(events.len());
    // A rainbow bracket is rendered as the scope it cycles to, so its end closes
    // a scope; a changed word stays a decoration and closes as one.
    let mut open_decorations: Vec<HighlightEvent<'static>> = Vec::new();

    for event in events {
        // Decoded by hand rather than through a tagged enum so that an event
        // kind this build predates, or one carrying caller data, is skipped
        // instead of failing the whole render.
        if let Ok(atom) = event.decode::<rustler::Atom>() {
            if atom == event_end() {
                decoded.push(HighlightEvent::End);
            } else if atom == decoration_end() {
                decoded.push(open_decorations.pop().unwrap_or(HighlightEvent::End));
            }
            continue;
        }

        let Ok((tag, payload)) = event.decode::<(rustler::Atom, Term<'_>)>() else {
            continue;
        };

        if tag == event_start() {
            let Ok(start) = payload.decode::<ExStartEvent>() else {
                continue;
            };
            let scope_index = scopes
                .iter()
                .position(|scope| *scope == start.scope)
                .unwrap_or_else(|| {
                    scopes.push(start.scope);
                    scopes.len() - 1
                });
            decoded.push(HighlightEvent::Start {
                scope_index,
                language: start.language,
            });
        } else if tag == event_source() {
            if let Ok(source_event) = payload.decode::<ExSourceEvent>() {
                decoded.push(HighlightEvent::Source {
                    start: source_event.start,
                    end: source_event.end,
                });
            }
        } else if tag == decoration_start() {
            if let Some(kind) = payload.decode::<ExDiffWord>().ok().and_then(|d| d.kind()) {
                decoded.push(HighlightEvent::DecorationStart {
                    decoration: Decoration::DiffWord { kind },
                });
                open_decorations.push(HighlightEvent::DecorationEnd);
                continue;
            }
            let Ok(decoration) = payload.decode::<ExRainbowBracket>() else {
                continue;
            };
            open_decorations.push(HighlightEvent::End);
            let scope = lumis_core::decorations::rainbow_scope(decoration.depth).to_string();
            let scope_index = scopes
                .iter()
                .position(|candidate| *candidate == scope)
                .unwrap_or_else(|| {
                    scopes.push(scope);
                    scopes.len() - 1
                });
            decoded.push(HighlightEvent::Start {
                scope_index,
                language: String::new(),
            });
        }
    }

    lumis_core::formatter::html::render_lines_from_events(source, &decoded, |scope_index, _| {
        scopes
            .get(scope_index)
            .and_then(|scope| attrs.get(scope))
            .cloned()
            .unwrap_or_default()
    })
}

fn html_utf8(output: Vec<u8>) -> NifResult<String> {
    String::from_utf8(output)
        .map_err(|error| Error::Term(Box::new(format!("invalid HTML helper output: {error}"))))
}

#[cfg(test)]
mod tests {
    use super::{HighlightEvent, LoadFailure};
    use lumis_core::formatter::{Formatter, HtmlInlineBuilder};
    use lumis_core::languages::Language;
    use lumis_wasm_runtime::{
        sha256_hex, LanguagePackage, LanguageSpec, PackagedLanguage, ParserMetadata, Runtime,
        RuntimeError,
    };
    use std::collections::BTreeMap;

    #[test]
    fn test_formatter_works_with_precomputed_events() {
        let source = "@test :test";
        let lang = Language::guess(Some("elixir"), source);
        let formatter = HtmlInlineBuilder::new().language(lang).build().unwrap();
        let events: [HighlightEvent<'_>; 1] = [HighlightEvent::Source {
            start: 0,
            end: source.len(),
        }];
        let mut output = Vec::new();
        formatter.render(source, &events, &mut output).unwrap();
        let result = String::from_utf8(output).unwrap();

        assert!(!result.is_empty(), "Output should not be empty");

        assert!(
            result.contains("<pre"),
            "Output should contain opening <pre> tag"
        );

        assert!(result.contains("<code"), "Output should contain <code> tag");

        assert!(
            result.contains("test"),
            "Output should contain 'test' keyword"
        );
    }

    #[test]
    fn test_elixir_wasm_with_generated_queries() {
        let wasm =
            include_bytes!("../../../../../../fixtures/test-parsers/tree-sitter-elixir.wasm")
                .to_vec();
        let package = LanguagePackage {
            package_name: "@lumis-sh/wasm-elixir".into(),
            version: "test".into(),
            parser: ParserMetadata {
                name: "tree-sitter-elixir".into(),
                grammar_name: "elixir".into(),
                upstream_version: None,
                revision: None,
                sha256: sha256_hex(&wasm),
            },
            languages: BTreeMap::from([(
                "elixir".into(),
                PackagedLanguage {
                    aliases: Vec::new(),
                    highlights: include_str!(
                        "../../../../../../queries/processed/elixir/highlights.scm"
                    )
                    .into(),
                    injections: include_str!(
                        "../../../../../../queries/processed/elixir/injections.scm"
                    )
                    .into(),
                    locals: String::new(),
                    brackets: include_str!(
                        "../../../../../../queries/processed/default/brackets.scm"
                    )
                    .into(),
                    outline: String::new(),
                },
            )]),
        };
        let runtime = Runtime::with_worker_limit(1).unwrap();
        runtime
            .load_language(package.language_spec("elixir", wasm).unwrap())
            .unwrap();

        let events = runtime
            .highlight("defmodule Test do\nend", "elixir", false)
            .unwrap();
        assert!(
            !events.is_empty(),
            "highlighting an Elixir module produced no events"
        );
    }

    // The runtime's own error rather than a hand-built one, so this also pins
    // that a query failing to compile is reported as `RuntimeError::Query` and
    // not folded into `Parser` before the NIF sees it.
    #[test]
    fn test_load_failure_reports_queries_that_do_not_compile() {
        let runtime = Runtime::with_worker_limit(1).unwrap();
        let spec = LanguageSpec {
            id: "json".into(),
            aliases: Vec::new(),
            grammar_name: "json".into(),
            wasm: include_bytes!("../../../../../../fixtures/test-parsers/tree-sitter-json.wasm")
                .to_vec(),
            highlights: "(definitely_not_a_json_node) @string".into(),
            injections: String::new(),
            locals: String::new(),
            brackets: String::new(),
            outline: String::new(),
        };

        let error = runtime
            .load_language(spec)
            .expect_err("a node the grammar does not have cannot compile");

        // Not `LoadFailure::Parser`, which Elixir spells `:failed_to_load_parser`
        // and which says nothing about queries.
        match LoadFailure::from(&error) {
            LoadFailure::Query(language, message) => {
                assert_eq!(language, "json");
                assert!(
                    message.contains("definitely_not_a_json_node"),
                    "Tree-sitter's message was dropped: {message}"
                );
            }
            _ => panic!("expected LoadFailure::Query for {error:?}"),
        }
    }

    #[test]
    fn test_load_failure_keeps_a_parser_that_cannot_load_as_parser() {
        let error = RuntimeError::Parser {
            language: "json".into(),
            message: "bad wasm".into(),
        };

        assert!(matches!(LoadFailure::from(&error), LoadFailure::Parser));
    }
}
