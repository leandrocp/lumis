use base64::Engine as _;
use lumis_core::decorations::DiffWordKind;
use lumis_core::events::{Decoration, HighlightEvent};
use lumis_core::formatter::bbcode::{BBCodeScoped, HighlightLines as BBCodeHighlightLines};
use lumis_core::formatter::html::{AttrValue, HtmlStructure};
use lumis_core::formatter::html_inline::{
    HighlightLines as InlineHighlightLines, HighlightLinesStyle as InlineHighlightLinesStyle,
};
use lumis_core::formatter::html_linked::HighlightLines as LinkedHighlightLines;
use lumis_core::formatter::terminal::{
    Background as TerminalBackground, HighlightLines as TerminalHighlightLines, Terminal,
};
use lumis_core::formatter::BudgetExhausted;
use lumis_core::formatter::{Formatter as _, HtmlElement, HtmlInlineBuilder, HtmlLinkedBuilder};
use lumis_core::languages::Language;
use lumis_core::themes::{Appearance, Style, Theme};
use lumis_wasm_runtime::outline::{Definition, OutlineError};
use lumis_wasm_runtime::{
    catalog, store, Fetcher as _, HighlightOptions, InjectionResolution, Runtime, RuntimeError,
    DEFAULT_MATCH_LIMIT,
};
use napi::bindgen_prelude::{AsyncTask, Buffer, FnArgs, Function};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::{Range, RangeInclusive};
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};

fn native_error(error: impl std::fmt::Display) -> Error {
    Error::new(Status::GenericFailure, error.to_string())
}

#[derive(Deserialize)]
#[serde(untagged)]
enum LineSpec {
    Single(usize),
    Range([usize; 2]),
}

impl LineSpec {
    fn into_range(self) -> RangeInclusive<usize> {
        match self {
            Self::Single(line) => line..=line,
            Self::Range([start, end]) => start..=end,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsHighlightLines {
    lines: Vec<LineSpec>,
    style: Option<String>,
    class: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsHtmlElement {
    open_tag: String,
    close_tag: String,
}

impl From<JsHtmlElement> for HtmlElement {
    fn from(value: JsHtmlElement) -> Self {
        Self {
            open_tag: value.open_tag,
            close_tag: value.close_tag,
        }
    }
}

#[derive(Deserialize)]
struct JsTheme {
    name: String,
    appearance: Appearance,
    #[serde(default)]
    revision: String,
    license: Option<String>,
    highlights: BTreeMap<String, Style>,
}

impl From<JsTheme> for Theme {
    fn from(value: JsTheme) -> Self {
        let mut theme = Theme::new(
            value.name,
            value.appearance,
            value.revision,
            value.highlights,
        );
        if let Some(license) = value.license {
            theme.license = license;
        }
        theme
    }
}

/// An attribute value as JavaScript spells it, which is why `bool` is here:
/// `true` writes the bare name and `false` removes one of Lumis's own.
#[derive(Deserialize)]
#[serde(untagged)]
enum JsAttrValue {
    Flag(bool),
    Value(String),
}

impl From<JsAttrValue> for AttrValue {
    fn from(value: JsAttrValue) -> Self {
        match value {
            JsAttrValue::Flag(flag) => Self::from(flag),
            JsAttrValue::Value(value) => Self::Value(value),
        }
    }
}

fn attr_values(attrs: Vec<(String, JsAttrValue)>) -> lumis_core::formatter::html::HtmlAttrs {
    attrs
        .into_iter()
        .map(|(name, value)| (name, value.into()))
        .collect()
}

/// `HtmlStructure` as JavaScript spells it.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum JsHtmlStructure {
    #[default]
    Block,
    Inline,
}

impl From<JsHtmlStructure> for HtmlStructure {
    fn from(structure: JsHtmlStructure) -> Self {
        match structure {
            JsHtmlStructure::Block => Self::Block,
            JsHtmlStructure::Inline => Self::Inline,
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct HtmlInlineOptions {
    structure: JsHtmlStructure,
    theme: Option<JsTheme>,
    pre_class: Option<String>,
    pre_attrs: Vec<(String, JsAttrValue)>,
    code_attrs: Vec<(String, JsAttrValue)>,
    italic: Option<bool>,
    include_highlights: bool,
    highlight_lines: Option<JsHighlightLines>,
    line_numbers: bool,
    header: Option<JsHtmlElement>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct HtmlLinkedOptions {
    structure: JsHtmlStructure,
    pre_class: Option<String>,
    pre_attrs: Vec<(String, JsAttrValue)>,
    code_attrs: Vec<(String, JsAttrValue)>,
    highlight_lines: Option<JsHighlightLines>,
    line_numbers: bool,
    header: Option<JsHtmlElement>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsTerminalHighlightLines {
    lines: Vec<LineSpec>,
    background: Option<String>,
}

#[derive(Deserialize)]
struct JsBBCodeHighlightLines {
    lines: Vec<LineSpec>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct TerminalOptions {
    theme: Option<JsTheme>,
    background: Option<String>,
    width: Option<usize>,
    highlight_lines: Option<JsTerminalHighlightLines>,
    line_numbers: bool,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct BBCodeScopedOptions {
    highlight_lines: Option<JsBBCodeHighlightLines>,
}

/// The work one render is allowed to do, as JavaScript spells it. An absent
/// field takes Lumis's default for that dimension.
#[napi(object)]
#[derive(Clone, Copy, Default)]
pub struct NativeBudget {
    pub match_limit: Option<u32>,
    pub time_limit: Option<i64>,
}

impl NativeBudget {
    fn match_limit(self) -> u32 {
        self.match_limit.unwrap_or(DEFAULT_MATCH_LIMIT)
    }

    fn time_limit_ms(self) -> Option<u64> {
        time_limit_ms(self.time_limit)
    }
}

/// One-based and inclusive. A JavaScript number, so an open end can be `Infinity`.
#[napi(object)]
pub struct NativeLineRange {
    pub start: f64,
    pub end: f64,
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn line_ranges(lines: &[NativeLineRange]) -> Vec<RangeInclusive<usize>> {
    lines
        .iter()
        .map(|lines| lines.start as usize..=lines.end as usize)
        .collect()
}

#[napi(object)]
pub struct NativeFormatter {
    pub rainbow_brackets: Option<bool>,
    pub word_diff: Option<bool>,
    pub lines: Option<Vec<NativeLineRange>>,
    pub budget: Option<NativeBudget>,
    pub kind: String,
    pub options: serde_json::Value,
}

/// A rendered document plus the injected languages the walk could not load.
#[napi(object)]
pub struct NativeFormatted {
    pub output: String,
    pub unresolved: Vec<String>,
}

/// Highlight events plus the injected languages the walk could not load.
#[napi(object)]
pub struct NativeHighlight {
    pub events: Buffer,
    pub unresolved: Vec<String>,
    /// Which limit bound the render, `"time"` or `"matches"`, when one did.
    pub budget: Option<String>,
}

/// One named definition, as `Definition` in `src/types.ts`.
#[napi(object)]
pub struct NativeDefinition {
    pub name: String,
    pub name_range: NativeRange,
    pub kind: String,
    pub range: NativeRange,
    /// The first and last line, one-based.
    pub lines: Vec<u32>,
    pub doc_lines: Option<Vec<u32>>,
    pub parent: Option<u32>,
    pub container: Option<String>,
    pub has_error: bool,
}

#[napi(object)]
pub struct NativeRange {
    pub start: u32,
    pub end: u32,
}

impl TryFrom<Range<usize>> for NativeRange {
    type Error = std::num::TryFromIntError;

    fn try_from(range: Range<usize>) -> std::result::Result<Self, Self::Error> {
        Ok(Self {
            start: range.start.try_into()?,
            end: range.end.try_into()?,
        })
    }
}

fn line_pair(
    lines: &RangeInclusive<usize>,
) -> std::result::Result<Vec<u32>, std::num::TryFromIntError> {
    Ok(vec![
        (*lines.start()).try_into()?,
        (*lines.end()).try_into()?,
    ])
}

impl TryFrom<Definition> for NativeDefinition {
    type Error = std::num::TryFromIntError;

    fn try_from(definition: Definition) -> std::result::Result<Self, Self::Error> {
        Ok(Self {
            name: definition.name,
            name_range: definition.name_range.try_into()?,
            kind: definition.kind.as_str().to_string(),
            range: definition.range.try_into()?,
            lines: line_pair(&definition.lines)?,
            doc_lines: definition.doc_lines.as_ref().map(line_pair).transpose()?,
            parent: definition.parent.map(u32::try_from).transpose()?,
            container: definition.container,
            has_error: definition.has_error,
        })
    }
}

/// An outline, or the `OutlineErrorCode` in `src/outline.ts` that says why
/// there is none.
#[napi(object)]
pub struct NativeOutline {
    pub definitions: Vec<NativeDefinition>,
    pub failure: Option<String>,
}

fn outline_failure(error: RuntimeError) -> Result<&'static str> {
    match error {
        RuntimeError::ParseFailed(_) | RuntimeError::Outline(OutlineError::ParseFailed(_)) => {
            Ok("parse-failed")
        }
        RuntimeError::Outline(OutlineError::NoQuery(_)) => Ok("no-query"),
        RuntimeError::Outline(OutlineError::TimeLimit) => Ok("time-limit"),
        RuntimeError::Outline(OutlineError::MatchLimit) => Ok("match-limit"),
        error => Err(native_error(error)),
    }
}

/// The addon takes milliseconds as a signed integer because that is what
/// JavaScript numbers cross the boundary as; zero or less means no bound.
fn time_limit_ms(time_limit: Option<i64>) -> Option<u64> {
    match time_limit {
        Some(ms) if ms > 0 => Some(ms.unsigned_abs()),
        Some(_) => None,
        None => Some(lumis_wasm_runtime::DEFAULT_TIME_LIMIT),
    }
}

/// A resolved language package, flattened for the addon boundary.
#[napi(object)]
pub struct NativeLanguageSpec {
    pub id: String,
    pub aliases: Vec<String>,
    /// Read from the parser's exports when omitted.
    pub grammar_name: Option<String>,
    pub highlights: String,
    pub injections: Option<String>,
    pub locals: Option<String>,
    pub brackets: Option<String>,
    pub outline: Option<String>,
}

struct FormatRequest {
    runtime: Arc<Runtime>,
    source: String,
    runtime_language: String,
    display_language: String,
    internal_ids: HashMap<String, String>,
    public_ids: HashMap<String, String>,
    formatter: NativeFormatter,
}
const FORGIVING_BASE64: base64::engine::general_purpose::GeneralPurpose =
    base64::engine::general_purpose::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::general_purpose::GeneralPurposeConfig::new()
            .with_decode_allow_trailing_bits(true)
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent),
    );

type PackageResolverFunction<'env> = Function<'env, String, Option<String>>;
type WasmResolverFunction<'env> = Function<'env, FnArgs<(String, String)>, Option<String>>;

static RESOLVER_CALLBACKS: LazyLock<Mutex<HashMap<usize, usize>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct ResolverCallbackGuard {
    env: usize,
}

impl ResolverCallbackGuard {
    fn enter(env: &Env) -> Self {
        let env = env.raw() as usize;
        let mut callbacks = RESOLVER_CALLBACKS
            .lock()
            .expect("resolver callback lock poisoned");
        *callbacks.entry(env).or_default() += 1;
        Self { env }
    }
}

impl Drop for ResolverCallbackGuard {
    fn drop(&mut self) {
        let mut callbacks = RESOLVER_CALLBACKS
            .lock()
            .expect("resolver callback lock poisoned");
        let depth = callbacks
            .get_mut(&self.env)
            .expect("resolver callback guard is not registered");
        *depth -= 1;
        if *depth == 0 {
            callbacks.remove(&self.env);
        }
    }
}

fn reject_reentrant_highlight(env: &Env) -> Result<()> {
    if RESOLVER_CALLBACKS
        .lock()
        .expect("resolver callback lock poisoned")
        .contains_key(&(env.raw() as usize))
    {
        return Err(native_error(
            "native highlighting cannot be called from a language resolver callback",
        ));
    }
    Ok(())
}

/// The `lumis.json` of each `@lumis-sh/wasm-*` package this project installed,
/// by package name. JavaScript resolves them, because a package sits wherever
/// the package manager put it; the addon reads them, because it loads an
/// injected language during a native walk without coming back to JavaScript.
///
/// These are the whole set a Node project can load. Nothing is read from the
/// data directory or downloaded, the same rule Rust follows for Cargo features
/// and Elixir for its dependencies.
///
/// `@lumis-sh/queries` is here too when the project installed it, under its
/// `package.json`: its `queries` directory holds queries newer than the ones
/// each parser package was published with.
static INSTALLED_MANIFESTS: Mutex<BTreeMap<String, PathBuf>> = Mutex::new(BTreeMap::new());

const QUERIES_PACKAGE: &str = "@lumis-sh/queries";

/// Set by the first runtime, which fixes the compile cache directory. A lock
/// rather than a flag, so a runtime cannot be built between `configure_store`
/// checking it and setting the directory.
static RUNTIME_BUILT: Mutex<bool> = Mutex::new(false);

static SHARED_RUNTIME: LazyLock<std::result::Result<Arc<Runtime>, String>> =
    LazyLock::new(|| build_runtime().map(Arc::new));

fn build_runtime() -> std::result::Result<Runtime, String> {
    let mut built = RUNTIME_BUILT.lock().expect("runtime flag lock poisoned");
    *built = true;
    let workers = std::thread::available_parallelism().map_or(1, usize::from);
    let runtime = Runtime::with_worker_limit(workers).map_err(|error| error.to_string())?;
    drop(built);
    for language in catalog::LANGUAGES {
        runtime.declare_language(language.id, language.aliases);
    }
    Ok(runtime)
}

fn shared_runtime() -> Result<&'static Arc<Runtime>> {
    SHARED_RUNTIME.as_ref().map_err(native_error)
}

/// Keep compiled parser modules under an explicit data directory, overriding
/// `LUMIS_DATA_DIR`.
///
/// The engine reads it once, when the first runtime is built, so this returns
/// `false` if that has already happened. Node sets a directory through the
/// environment at any time; the addon cannot, and silently ignoring the
/// difference is how a caller ends up writing to a directory it did not choose.
#[napi(js_name = "configureStore")]
pub fn configure_store(data_dir: Option<String>) -> bool {
    let built = RUNTIME_BUILT.lock().expect("runtime flag lock poisoned");
    if *built {
        return false;
    }
    lumis_wasm_runtime::set_compile_cache_dir(store::resolve_data_dir(data_dir.map(PathBuf::from)));
    drop(built);
    true
}

/// Record the `lumis.json` of every package this project installed.
#[napi(js_name = "setInstalledPackages")]
pub fn set_installed_packages(manifests: HashMap<String, String>) {
    *INSTALLED_MANIFESTS
        .lock()
        .expect("installed manifest lock poisoned") = manifests
        .into_iter()
        .map(|(name, manifest)| (name, PathBuf::from(manifest)))
        .collect();
}

/// Load `name` from the installed package that ships it, and return the id it
/// loaded under.
///
/// The document's language and every language injected inside it come through
/// here, so both read the same files.
fn load_installed(runtime: &Runtime, name: &str) -> Result<String> {
    if runtime.has_language(name) {
        return Ok(name.to_string());
    }
    let (spec, newest) = installed_spec(name)?;
    let id = spec.id.clone();
    runtime
        .load_languages_or_else(vec![spec], |_| own_queries_spec(name, newest))
        .pop()
        .expect("one result per spec")
        .map_err(native_error)?;
    Ok(id)
}

/// [`load_installed`] for several names at once, one result per name.
///
/// The queries of a batch compile in parallel, which is most of what loading
/// a language costs.
fn load_installed_all(runtime: &Runtime, names: &[String]) -> Vec<Result<String>> {
    let mut specs = Vec::new();
    let mut sources = Vec::new();
    let mut slots: Vec<Result<Option<String>>> = names
        .iter()
        .map(|name| {
            if runtime.has_language(name) {
                return Ok(Some(name.clone()));
            }
            let (spec, newest) = installed_spec(name)?;
            specs.push(spec);
            sources.push((name, newest));
            Ok(None)
        })
        .collect();
    let ids: Vec<String> = specs.iter().map(|spec| spec.id.clone()).collect();
    let mut loaded = runtime
        .load_languages_or_else(specs, |index| {
            let (name, newest) = sources[index];
            own_queries_spec(name, newest)
        })
        .into_iter()
        .zip(ids);
    for slot in &mut slots {
        if matches!(slot, Ok(None)) {
            let (result, id) = loaded.next().expect("one result per spec");
            *slot = result.map(|()| Some(id)).map_err(native_error);
        }
    }
    slots
        .into_iter()
        .map(|slot| slot.map(|id| id.expect("every loaded name has an id")))
        .collect()
}

/// The path JavaScript recorded for an installed package.
fn installed_manifest(package_name: &str) -> Option<PathBuf> {
    INSTALLED_MANIFESTS
        .lock()
        .expect("installed manifest lock poisoned")
        .get(package_name)
        .cloned()
}

/// The language `name` as this project installed it, and whether its queries
/// are the queries package's rather than its own package's.
fn installed_spec(name: &str) -> Result<(lumis_wasm_runtime::LanguageSpec, bool)> {
    let (package, spec) = installed_package_spec(name)?;
    let newest = installed_manifest(QUERIES_PACKAGE)
        .and_then(|manifest| store::read_queries(&[manifest.with_file_name("queries")], &spec.id))
        .and_then(|queries| queries.for_parser(&package));
    Ok(match newest {
        Some(queries) => (spec.with_queries(&queries), true),
        None => (spec, false),
    })
}

/// What replaces a spec whose queries its parser rejected: the same language
/// with its own package's queries, unless those are what it already held.
fn own_queries_spec(name: &str, newest: bool) -> Option<lumis_wasm_runtime::LanguageSpec> {
    newest
        .then(|| installed_package_spec(name).ok())
        .flatten()
        .map(|(_, spec)| spec)
}

/// The language `name` as its installed package defines it, with that package.
fn installed_package_spec(
    name: &str,
) -> Result<(
    lumis_wasm_runtime::LanguagePackage,
    lumis_wasm_runtime::LanguageSpec,
)> {
    let location =
        catalog::find(name).ok_or_else(|| native_error(format!("unknown language {name:?}")))?;
    let manifest = installed_manifest(location.package_name)
        .ok_or_else(|| native_error(format!("{} is not installed", location.package_name)))?;

    let package_json = std::fs::read_to_string(&manifest).map_err(native_error)?;
    let package =
        lumis_wasm_runtime::LanguagePackage::from_json(&package_json).map_err(native_error)?;
    if package.package_name != location.package_name {
        return Err(native_error(format!(
            "{} is {}, not {}",
            manifest.display(),
            package.package_name,
            location.package_name
        )));
    }
    store::require_compatible_package_version(&package).map_err(native_error)?;
    let wasm = std::fs::read(manifest.with_file_name(format!("{}.wasm", package.parser.name)))
        .map_err(native_error)?;
    let spec = package.language_spec(name, wasm).map_err(native_error)?;
    Ok((package, spec))
}

/// An injected language from the installed package that ships it.
///
/// A failure leaves the choice to the runtime, which finds a language this
/// runtime already holds under that name, and otherwise leaves the block plain
/// and reports it.
fn installed_injection(runtime: &Runtime, injected: &str) -> InjectionResolution {
    load_installed(runtime, injected)
        .map_or(InjectionResolution::Fallback, InjectionResolution::Loaded)
}

/// The data directory when nothing names one, so Node can defer to the
/// same `etcetera` resolution the addon itself runs instead of porting it.
#[napi(js_name = "defaultDataDir")]
pub fn default_data_dir_js() -> String {
    store::default_data_dir().to_string_lossy().into_owned()
}

#[napi(js_name = "guessFile")]
pub fn guess_file_js(path: String, source: String) -> &'static str {
    Language::guess_file(&path, &source).id_name()
}

fn resolver_scheme(source: &str) -> Option<(&str, &str)> {
    let (scheme, rest) = source.split_once(':')?;
    let mut bytes = scheme.bytes();
    if !bytes.next()?.is_ascii_alphabetic()
        || !bytes.all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'-' | b'.'))
    {
        return None;
    }
    Some((scheme, rest))
}

fn before_fragment(source: &str) -> &str {
    source.split_once('#').map_or(source, |(value, _)| value)
}

fn before_query_or_fragment(source: &str) -> &str {
    let query = source.find('?').unwrap_or(source.len());
    let fragment = source.find('#').unwrap_or(source.len());
    &source[..query.min(fragment)]
}

fn has_malformed_percent_escape(source: &str) -> bool {
    let bytes = source.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] != b'%' {
            index += 1;
            continue;
        }
        if bytes
            .get(index + 1..index + 3)
            .is_none_or(|escape| !escape.iter().all(u8::is_ascii_hexdigit))
        {
            return true;
        }
        index += 3;
    }
    false
}

fn is_infra_ascii_whitespace(byte: u8) -> bool {
    matches!(byte, b'\t' | b'\n' | 0x0c | b'\r' | b' ')
}

fn file_url_host_and_path(file: &str) -> (&str, String) {
    let (host, path) = if let Some(authority) = file.strip_prefix("//") {
        let (host, path) = authority.split_once('/').unwrap_or((authority, ""));
        (host, format!("/{path}"))
    } else {
        ("", file.to_string())
    };
    let bytes = host.as_bytes();
    if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        ("", format!("/{host}{path}"))
    } else {
        (host, path)
    }
}

fn read_resolved_source(source: &str) -> std::result::Result<Vec<u8>, String> {
    if std::path::Path::new(source).is_file() {
        return std::fs::read(source).map_err(|error| error.to_string());
    }

    let Some((scheme, rest)) = resolver_scheme(source) else {
        return std::fs::read(source).map_err(|error| error.to_string());
    };

    if scheme.eq_ignore_ascii_case("data") {
        let data = before_fragment(rest);
        let (metadata, body) = data
            .split_once(',')
            .ok_or_else(|| "data URL has no comma separator".to_string())?;
        let decoded = percent_encoding::percent_decode_str(body).collect::<Vec<_>>();
        let is_base64 = metadata.rsplit_once(';').is_some_and(|(_, marker)| {
            marker
                .trim_matches(|character| matches!(character, '\t' | '\n' | '\r' | ' '))
                .eq_ignore_ascii_case("base64")
        });
        if is_base64 {
            let decoded = decoded
                .into_iter()
                .filter(|byte| !is_infra_ascii_whitespace(*byte))
                .collect::<Vec<_>>();
            return FORGIVING_BASE64
                .decode(decoded)
                .map_err(|error| error.to_string());
        }
        return Ok(decoded);
    }

    if scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https") {
        return store::HttpFetcher.get(before_fragment(source));
    }

    if scheme.eq_ignore_ascii_case("file") {
        let file = before_query_or_fragment(rest);
        if has_malformed_percent_escape(file) {
            return Err("file URL contains a malformed percent escape".to_string());
        }
        let (host, path) = file_url_host_and_path(file);
        #[cfg(not(windows))]
        if !host.is_empty() && !host.eq_ignore_ascii_case("localhost") {
            return Err(format!("file URL names non-local host {host:?}"));
        }
        let lower = path.to_ascii_lowercase();
        if lower.contains("%2f") || (cfg!(windows) && lower.contains("%5c")) {
            return Err("file URL contains an encoded path separator".to_string());
        }
        let path = percent_encoding::percent_decode_str(&path)
            .decode_utf8()
            .map_err(|error| error.to_string())?;
        #[cfg(windows)]
        if !host.is_empty() && !host.eq_ignore_ascii_case("localhost") {
            return std::fs::read(format!(r"\\{host}\{}", path.trim_start_matches('/')))
                .map_err(|error| error.to_string());
        }
        #[cfg(windows)]
        let path = path.strip_prefix('/').unwrap_or(path.as_ref());
        #[cfg(windows)]
        return std::fs::read(path).map_err(|error| error.to_string());
        #[cfg(not(windows))]
        return std::fs::read(path.as_ref()).map_err(|error| error.to_string());
    }

    Err(format!("unsupported resolver URL scheme: {scheme}"))
}

const SOURCE_EVENT: u8 = 0;
const START_EVENT: u8 = 1;
const END_EVENT: u8 = 2;
const RAINBOW_START_EVENT: u8 = 3;
const DECORATION_END_EVENT: u8 = 4;
const DIFF_WORD_START_EVENT: u8 = 5;

fn inline_highlight_lines(value: JsHighlightLines) -> InlineHighlightLines {
    InlineHighlightLines {
        lines: value.lines.into_iter().map(LineSpec::into_range).collect(),
        style: Some(match value.style.as_deref() {
            None | Some("theme") => InlineHighlightLinesStyle::Theme,
            Some(style) => InlineHighlightLinesStyle::Style(style.to_string()),
        }),
        class: value.class,
    }
}

fn render_formatter(
    request: FormatRequest,
) -> std::result::Result<(String, Vec<String>), Box<dyn std::error::Error + Send + Sync>> {
    let FormatRequest {
        runtime,
        source,
        runtime_language,
        display_language,
        internal_ids,
        public_ids,
        formatter,
    } = request;
    let (mut events, unresolved, budget) = highlight_events(
        &runtime,
        &source,
        &runtime_language,
        &HighlightOptions {
            rainbow_brackets: formatter.rainbow_brackets.unwrap_or(false),
            word_diff: formatter.word_diff.unwrap_or(false),
            match_limit: formatter.budget.unwrap_or_default().match_limit(),
            time_limit_ms: formatter.budget.unwrap_or_default().time_limit_ms(),
            lines: formatter.lines.as_deref().map(line_ranges),
            ..HighlightOptions::default()
        },
        &internal_ids,
    )
    .map_err(|error| publicize_parse_failure(error, &public_ids))?;
    publicize_event_languages(&mut events, &public_ids);
    let output = render_events(&source, &display_language, formatter, &events, budget)?;
    Ok((output, unresolved))
}

fn publicize_event_languages(events: &mut [HighlightEvent<'_>], ids: &HashMap<String, String>) {
    for event in events {
        if let HighlightEvent::Start { language, .. } = event {
            if let Some(public) = ids.get(language) {
                language.clone_from(public);
            }
        }
    }
}

fn publicize_parse_failure(mut error: RuntimeError, ids: &HashMap<String, String>) -> RuntimeError {
    if let RuntimeError::ParseFailed(language) = &mut error {
        if let Some(public) = ids.get(language) {
            language.clone_from(public);
        }
    }
    error
}

fn render_events(
    source: &str,
    display_language: &str,
    formatter: NativeFormatter,
    events: &[HighlightEvent<'_>],
    budget: Option<BudgetExhausted>,
) -> std::result::Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let language = if display_language == "plaintext" {
        Language::PlainText
    } else {
        display_language.parse()?
    };
    let mut output = Vec::new();

    match formatter.kind.as_str() {
        "html-inline" => {
            let options: HtmlInlineOptions = serde_json::from_value(formatter.options)?;
            #[allow(deprecated, reason = "preserve the caller's legacy italic option")]
            HtmlInlineBuilder::new()
                .language(language)
                .structure(options.structure.into())
                .theme(options.theme.map(Theme::from))
                .pre_class(options.pre_class)
                .pre_attrs(attr_values(options.pre_attrs))
                .code_attrs(attr_values(options.code_attrs))
                .italic(options.italic.unwrap_or(true))
                .include_highlights(options.include_highlights)
                .highlight_lines(options.highlight_lines.map(inline_highlight_lines))
                .line_numbers(options.line_numbers)
                .header(options.header.map(HtmlElement::from))
                .build()
                .map_err(|error| std::io::Error::other(error.to_string()))?
                .render_budgeted_or(source, events, &mut output, budget)?;
        }
        "html-linked" => {
            let options: HtmlLinkedOptions = serde_json::from_value(formatter.options)?;
            HtmlLinkedBuilder::new()
                .language(language)
                .structure(options.structure.into())
                .pre_class(options.pre_class)
                .pre_attrs(attr_values(options.pre_attrs))
                .code_attrs(attr_values(options.code_attrs))
                .highlight_lines(options.highlight_lines.map(|lines| LinkedHighlightLines {
                    lines: lines.lines.into_iter().map(LineSpec::into_range).collect(),
                    class: lines.class.unwrap_or_else(|| "l-highlighted".to_string()),
                }))
                .line_numbers(options.line_numbers)
                .header(options.header.map(HtmlElement::from))
                .build()
                .map_err(|error| std::io::Error::other(error.to_string()))?
                .render_budgeted_or(source, events, &mut output, budget)?;
        }
        "bbcode-scoped" => {
            let options: BBCodeScopedOptions = serde_json::from_value(formatter.options)?;
            BBCodeScoped::new(
                language,
                options.highlight_lines.map(|lines| BBCodeHighlightLines {
                    lines: lines.lines.into_iter().map(LineSpec::into_range).collect(),
                }),
            )
            .render_budgeted_or(source, events, &mut output, budget)?;
        }
        "terminal" => {
            let options: TerminalOptions = serde_json::from_value(formatter.options)?;
            Terminal::new(
                language,
                options.theme.map(Theme::from),
                match options.background.as_deref() {
                    None => TerminalBackground::Inherit,
                    Some("theme") => TerminalBackground::Theme,
                    Some(color) => TerminalBackground::Color(color.to_string()),
                },
                options.width,
                options.highlight_lines.map(|lines| TerminalHighlightLines {
                    lines: lines.lines.into_iter().map(LineSpec::into_range).collect(),
                    background: lines.background,
                }),
                options.line_numbers,
            )
            .render_budgeted_or(source, events, &mut output, budget)?;
        }
        _ => {
            return Err(format!("unsupported native formatter '{}'", formatter.kind).into());
        }
    }

    Ok(String::from_utf8(output)?)
}

/// Encode the event protocol documented and decoded in
/// `src/core/native-event-codec.ts`.
fn encode_events(events: &[HighlightEvent<'_>]) -> Result<Buffer> {
    let mut output = Vec::with_capacity(events.len() * 9);
    for event in events {
        match event {
            HighlightEvent::Source { start, end } => {
                let start = u32::try_from(*start).map_err(native_error)?;
                let end = u32::try_from(*end).map_err(native_error)?;
                output.push(SOURCE_EVENT);
                output.extend_from_slice(&start.to_le_bytes());
                output.extend_from_slice(&end.to_le_bytes());
            }
            HighlightEvent::Start {
                scope_index,
                language,
            } => {
                let scope_index = u16::try_from(*scope_index).map_err(native_error)?;
                let language_len = u16::try_from(language.len()).map_err(native_error)?;
                output.push(START_EVENT);
                output.extend_from_slice(&scope_index.to_le_bytes());
                output.extend_from_slice(&language_len.to_le_bytes());
                output.extend_from_slice(language.as_bytes());
            }
            HighlightEvent::End => output.push(END_EVENT),
            HighlightEvent::DecorationStart {
                decoration: Decoration::RainbowBracket { depth },
            } => {
                let depth = u32::try_from(*depth).map_err(native_error)?;
                output.push(RAINBOW_START_EVENT);
                output.extend_from_slice(&depth.to_le_bytes());
            }
            HighlightEvent::DecorationStart {
                decoration: Decoration::DiffWord { kind },
            } => {
                output.push(DIFF_WORD_START_EVENT);
                output.push(match kind {
                    DiffWordKind::Removed => 0,
                    DiffWordKind::Added => 1,
                });
            }
            HighlightEvent::DecorationEnd => output.push(DECORATION_END_EVENT),
            _ => {
                return Err(native_error(
                    "the native event protocol only supports syntax and Lumis decoration events",
                ));
            }
        }
    }
    Ok(output.into())
}

pub struct FormatTask {
    request: Option<FormatRequest>,
}

impl Task for FormatTask {
    type Output = (String, Vec<String>);
    type JsValue = NativeFormatted;

    fn compute(&mut self) -> Result<Self::Output> {
        render_formatter(self.request.take().expect("format task already consumed"))
            .map_err(native_error)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeFormatted {
            output: output.0,
            unresolved: output.1,
        })
    }
}

pub struct LoadLanguagesTask {
    state: Arc<Mutex<RuntimeState>>,
    replay: Arc<Mutex<ReplayState>>,
    ids: Vec<String>,
}

impl Task for LoadLanguagesTask {
    type Output = Vec<Option<String>>;
    type JsValue = Vec<Option<String>>;

    /// Loads without holding the runtime state, so this instance can still
    /// highlight while a batch compiles. A promotion to a private runtime that
    /// lands meanwhile has not replayed these ids, so they load there too.
    fn compute(&mut self) -> Result<Self::Output> {
        let runtime = NativeRuntime::runtime_from_state(
            &mut self.state.lock().expect("native runtime lock poisoned"),
        )?;
        let mut results = load_installed_all(&runtime, &self.ids);

        let promoted = match &*self.state.lock().expect("native runtime lock poisoned") {
            RuntimeState::Shared(current) if Arc::ptr_eq(current, &runtime) => {
                let mut replay = self.replay.lock().expect("runtime replay lock poisoned");
                for (id, result) in self.ids.iter().zip(&results) {
                    if result.is_ok() {
                        replay.named.insert(id.clone());
                    }
                }
                None
            }
            RuntimeState::Private(current) if !Arc::ptr_eq(current, &runtime) => {
                Some(Arc::clone(current))
            }
            _ => None,
        };
        // A private runtime keeps no replay record, so its reload needs no lock.
        if let Some(private) = promoted {
            results = load_installed_all(&private, &self.ids);
        }

        Ok(results
            .into_iter()
            .map(|result| result.err().map(|error| error.reason))
            .collect())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// What one highlight pass produces: the events, the injected language names it
/// could not resolve, and which limit bound it, if one did.
type HighlightedEvents = (
    Vec<HighlightEvent<'static>>,
    Vec<String>,
    Option<BudgetExhausted>,
);

/// Highlight `language` in one pass.
///
/// Languages injected inside the document are loaded from their installed
/// packages during the same walk, so this is the whole of what highlighting
/// needs.
fn highlight_events(
    runtime: &Runtime,
    source: &str,
    language: &str,
    options: &HighlightOptions,
    internal_ids: &HashMap<String, String>,
) -> std::result::Result<HighlightedEvents, RuntimeError> {
    if language == "plaintext" {
        return Ok((
            vec![HighlightEvent::Source {
                start: 0,
                end: source.len(),
            }],
            Vec::new(),
            None,
        ));
    }

    let output = runtime.highlight_with_resolver(source, language, options, |injected| {
        internal_ids
            .get(&injected.to_ascii_lowercase())
            .cloned()
            .map_or_else(
                || installed_injection(runtime, injected),
                InjectionResolution::Loaded,
            )
    })?;
    Ok((output.events, output.unresolved, output.budget))
}

/// Highlighting over the shared Wasmtime runtime, promoted to an isolated
/// runtime when this instance accepts caller-owned language behavior.
#[napi]
pub struct NativeRuntime {
    runtime: Arc<Mutex<RuntimeState>>,
    resolved_ids: Mutex<ResolvedIds>,
    replay: Arc<Mutex<ReplayState>>,
}

enum RuntimeState {
    Uninitialized,
    Shared(Arc<Runtime>),
    Private(Arc<Runtime>),
}

#[derive(Default)]
struct ResolvedIds {
    internal_by_name: HashMap<String, String>,
    public_by_internal: HashMap<String, String>,
}

#[derive(Default)]
struct ReplayState {
    named: HashSet<String>,
}

fn append_identity_field(identity: &mut Vec<u8>, value: &[u8]) {
    identity.extend_from_slice(&(value.len() as u64).to_le_bytes());
    identity.extend_from_slice(value);
}

fn definition_id(resolved: &str, spec: &lumis_wasm_runtime::LanguageSpec) -> String {
    let mut identity = Vec::with_capacity(
        resolved.len()
            + spec.grammar_name.len()
            + spec.wasm.len()
            + spec.highlights.len()
            + spec.injections.len()
            + spec.locals.len()
            + spec.brackets.len()
            + spec.outline.len()
            + 8 * std::mem::size_of::<u64>(),
    );
    for field in [
        resolved.as_bytes(),
        spec.grammar_name.as_bytes(),
        spec.wasm.as_slice(),
        spec.highlights.as_bytes(),
        spec.injections.as_bytes(),
        spec.locals.as_bytes(),
        spec.brackets.as_bytes(),
        spec.outline.as_bytes(),
    ] {
        append_identity_field(&mut identity, field);
    }
    format!(
        "{resolved}\u{1}{}",
        lumis_wasm_runtime::sha256_hex(&identity)
    )
}

impl NativeRuntime {
    fn runtime_from_state(state: &mut RuntimeState) -> Result<Arc<Runtime>> {
        match state {
            RuntimeState::Uninitialized => {
                let runtime = Arc::clone(shared_runtime()?);
                *state = RuntimeState::Shared(Arc::clone(&runtime));
                Ok(runtime)
            }
            RuntimeState::Shared(runtime) | RuntimeState::Private(runtime) => {
                Ok(Arc::clone(runtime))
            }
        }
    }

    fn current_runtime(&self) -> Result<Arc<Runtime>> {
        Self::runtime_from_state(&mut self.runtime.lock().expect("native runtime lock poisoned"))
    }

    fn private_runtime(&self) -> Result<Arc<Runtime>> {
        let mut state = self.runtime.lock().expect("native runtime lock poisoned");
        if let RuntimeState::Private(runtime) = &*state {
            return Ok(Arc::clone(runtime));
        }

        let private = build_runtime().map_err(native_error)?;
        let mut replay = self.replay.lock().expect("runtime replay lock poisoned");
        for id in &replay.named {
            load_installed(&private, id)?;
        }
        replay.named.clear();
        let private = Arc::new(private);
        *state = RuntimeState::Private(Arc::clone(&private));
        Ok(private)
    }

    fn runtime_for_resolvers(&self, has_resolvers: bool) -> Result<Arc<Runtime>> {
        if has_resolvers {
            self.private_runtime()
        } else {
            self.current_runtime()
        }
    }

    fn mapped_id(&self, id: &str) -> Option<String> {
        self.resolved_ids
            .lock()
            .expect("resolved language lock poisoned")
            .internal_by_name
            .get(&id.to_ascii_lowercase())
            .cloned()
    }

    fn remember_language(&self, requested: &str, resolved: &str, aliases: &[String], id: &str) {
        let mut ids = self
            .resolved_ids
            .lock()
            .expect("resolved language lock poisoned");
        for name in std::iter::once(requested)
            .chain(std::iter::once(resolved))
            .chain(aliases.iter().map(String::as_str))
        {
            ids.internal_by_name
                .insert(name.to_ascii_lowercase(), id.to_string());
        }
        ids.public_by_internal
            .insert(id.to_string(), resolved.to_string());
    }

    fn public_id(&self, internal: &str) -> String {
        self.resolved_ids
            .lock()
            .expect("resolved language lock poisoned")
            .public_by_internal
            .get(internal)
            .cloned()
            .unwrap_or_else(|| internal.to_string())
    }

    fn public_ids(&self) -> HashMap<String, String> {
        self.resolved_ids
            .lock()
            .expect("resolved language lock poisoned")
            .public_by_internal
            .clone()
    }

    fn internal_ids(&self) -> HashMap<String, String> {
        self.resolved_ids
            .lock()
            .expect("resolved language lock poisoned")
            .internal_by_name
            .clone()
    }

    fn publicize_events(&self, events: &mut [HighlightEvent<'_>]) {
        publicize_event_languages(events, &self.public_ids());
    }

    fn load_definition(
        &self,
        runtime: &Runtime,
        requested: &str,
        resolved: &str,
        aliases: &[String],
        mut spec: lumis_wasm_runtime::LanguageSpec,
    ) -> Result<String> {
        let id = definition_id(resolved, &spec);
        spec.id.clone_from(&id);
        spec.aliases.clear();
        runtime.load_language(spec).map_err(native_error)?;
        self.remember_language(requested, resolved, aliases, &id);
        Ok(id)
    }

    fn load_package(
        &self,
        id: &str,
        expected_package_name: &str,
        package_json: &str,
        wasm: &[u8],
    ) -> Result<String> {
        let package =
            lumis_wasm_runtime::LanguagePackage::from_json(package_json).map_err(native_error)?;
        if package.package_name != expected_package_name {
            return Err(native_error(format!(
                "resolver returned {} for {expected_package_name}",
                package.package_name
            )));
        }
        let (resolved, definition) = package.language(id).ok_or_else(|| {
            native_error(format!("{} does not define {id:?}", package.package_name))
        })?;
        let spec = lumis_wasm_runtime::LanguageSpec {
            id: String::new(),
            aliases: Vec::new(),
            grammar_name: package.parser.grammar_name.clone(),
            wasm: wasm.to_vec(),
            highlights: definition.highlights.clone(),
            injections: definition.injections.clone(),
            locals: definition.locals.clone(),
            brackets: definition.brackets.clone(),
            outline: definition.outline.clone(),
        };
        let runtime = self.private_runtime()?;
        self.load_definition(&runtime, id, resolved, &definition.aliases, spec)
    }

    fn resolve_injected(
        &self,
        runtime: &Runtime,
        env: Env,
        injected: &str,
        package_resolver: Option<&PackageResolverFunction<'_>>,
        wasm_resolver: Option<&WasmResolverFunction<'_>>,
    ) -> InjectionResolution {
        if let Some(id) = self.mapped_id(injected) {
            return InjectionResolution::Loaded(id);
        }

        let Some(location) = catalog::find(injected) else {
            return InjectionResolution::Fallback;
        };
        let Some(package_resolver) = package_resolver else {
            return installed_injection(runtime, injected);
        };
        let package_source = {
            let _guard = ResolverCallbackGuard::enter(&env);
            match package_resolver.call(location.package_name.to_string()) {
                Ok(Some(source)) => source,
                Ok(None) => return installed_injection(runtime, injected),
                Err(_) => return InjectionResolution::Unresolved,
            }
        };

        let loaded = (|| -> Result<String> {
            let package_json = read_resolved_source(&package_source).map_err(native_error)?;
            let package_json = std::str::from_utf8(&package_json).map_err(native_error)?;
            let package = lumis_wasm_runtime::LanguagePackage::from_json(package_json)
                .map_err(native_error)?;
            if package.package_name != location.package_name {
                return Err(native_error(format!(
                    "resolver returned {} for {}",
                    package.package_name, location.package_name
                )));
            }
            let (resolved, definition) = package.language(injected).ok_or_else(|| {
                native_error(format!(
                    "{} does not define {injected:?}",
                    package.package_name
                ))
            })?;
            let wasm_ref = serde_json::to_string(&serde_json::json!({
                "packageName": &package.package_name,
                "name": &package.parser.name,
                "version": &package.version,
                "sha256": &package.parser.sha256,
            }))
            .map_err(native_error)?;
            let wasm_resolver =
                wasm_resolver.ok_or_else(|| native_error("WASM resolver is not configured"))?;
            let wasm_source = {
                let _guard = ResolverCallbackGuard::enter(&env);
                wasm_resolver
                    .call(FnArgs::from((resolved.to_string(), wasm_ref)))?
                    .ok_or_else(|| native_error("WASM resolver did not return a source"))?
            };
            let wasm = read_resolved_source(&wasm_source).map_err(native_error)?;
            package.verify_wasm(&wasm).map_err(native_error)?;

            self.load_definition(
                runtime,
                injected,
                resolved,
                &definition.aliases,
                lumis_wasm_runtime::LanguageSpec {
                    id: String::new(),
                    aliases: Vec::new(),
                    grammar_name: package.parser.grammar_name.clone(),
                    wasm,
                    highlights: definition.highlights.clone(),
                    injections: definition.injections.clone(),
                    locals: definition.locals.clone(),
                    brackets: definition.brackets.clone(),
                    outline: definition.outline.clone(),
                },
            )
        })();

        match loaded {
            Ok(id) => InjectionResolution::Loaded(id),
            Err(_) => InjectionResolution::Unresolved,
        }
    }
}

impl Default for NativeRuntime {
    fn default() -> Self {
        Self {
            runtime: Arc::new(Mutex::new(RuntimeState::Uninitialized)),
            resolved_ids: Mutex::new(ResolvedIds::default()),
            replay: Arc::new(Mutex::new(ReplayState::default())),
        }
    }
}

#[napi]
impl NativeRuntime {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    /// Load a caller-selected language package and parser bytes in this
    /// instance's isolated runtime.
    #[napi(js_name = "loadLanguagePackage")]
    pub fn load_language_package(
        &self,
        id: String,
        expected_package_name: String,
        package_json: String,
        wasm: Buffer,
    ) -> Result<String> {
        self.load_package(&id, &expected_package_name, &package_json, &wasm)
    }

    /// Load a language the caller defined entirely itself: its own parser bytes
    /// and its own queries, with no package metadata behind them.
    #[napi(js_name = "loadLanguageDefinition")]
    pub fn load_language_definition(
        &self,
        spec: NativeLanguageSpec,
        wasm: Buffer,
    ) -> Result<String> {
        let grammar_name = match spec.grammar_name {
            Some(name) => name,
            None => lumis_wasm_runtime::grammar_name(wasm.as_ref()).map_err(native_error)?,
        };
        let id = spec.id;
        let runtime = self.private_runtime()?;
        self.load_definition(
            &runtime,
            &id,
            &id,
            &spec.aliases,
            lumis_wasm_runtime::LanguageSpec {
                id: String::new(),
                aliases: Vec::new(),
                grammar_name,
                wasm: wasm.to_vec(),
                highlights: spec.highlights,
                injections: spec.injections.unwrap_or_default(),
                locals: spec.locals.unwrap_or_default(),
                brackets: spec.brackets.unwrap_or_default(),
                outline: spec.outline.unwrap_or_default(),
            },
        )
    }

    /// Load `id` from the installed package that ships it.
    #[napi(js_name = "loadLanguage")]
    pub fn load_language(&self, id: String) -> Result<()> {
        let mut state = self.runtime.lock().expect("native runtime lock poisoned");
        let runtime = Self::runtime_from_state(&mut state)?;
        load_installed(&runtime, &id)?;
        if matches!(&*state, RuntimeState::Shared(_)) {
            self.replay
                .lock()
                .expect("runtime replay lock poisoned")
                .named
                .insert(id);
        }
        Ok(())
    }

    /// Load several languages from the installed packages that ship them, off
    /// the JavaScript thread, compiling their queries in parallel.
    ///
    /// Resolves to one entry per id: `null` when it loaded, otherwise why not.
    #[napi(
        js_name = "loadLanguages",
        ts_return_type = "Promise<Array<string | null>>"
    )]
    pub fn load_languages(&self, ids: Vec<String>) -> AsyncTask<LoadLanguagesTask> {
        AsyncTask::new(LoadLanguagesTask {
            state: Arc::clone(&self.runtime),
            replay: Arc::clone(&self.replay),
            ids,
        })
    }

    #[napi(js_name = "hasLanguage")]
    pub fn has_language(&self, id: String) -> Result<bool> {
        Ok(self
            .current_runtime()?
            .has_language(self.mapped_id(&id).as_deref().unwrap_or(&id)))
    }

    /// The complete nested event stream as one compact binary value, plus any
    /// injected language the walk found and could not load.
    ///
    /// A configured JavaScript resolver is called from the walk before the
    /// installed packages. Failure leaves only that injected block plain.
    #[napi(js_name = "highlightEvents")]
    #[allow(clippy::too_many_arguments)]
    pub fn highlight_events(
        &self,
        env: Env,
        source: String,
        language: String,
        rainbow_brackets: Option<bool>,
        word_diff: Option<bool>,
        budget: Option<NativeBudget>,
        package_resolver: Option<PackageResolverFunction<'_>>,
        wasm_resolver: Option<WasmResolverFunction<'_>>,
        lines: Option<Vec<NativeLineRange>>,
    ) -> Result<NativeHighlight> {
        reject_reentrant_highlight(&env)?;
        let runtime =
            self.runtime_for_resolvers(package_resolver.is_some() || wasm_resolver.is_some())?;
        let mut output = runtime
            .highlight_with_resolver(
                &source,
                &language,
                &HighlightOptions {
                    rainbow_brackets: rainbow_brackets.unwrap_or(false),
                    word_diff: word_diff.unwrap_or(false),
                    match_limit: budget.unwrap_or_default().match_limit(),
                    time_limit_ms: budget.unwrap_or_default().time_limit_ms(),
                    lines: lines.as_deref().map(line_ranges),
                    ..HighlightOptions::default()
                },
                |injected| {
                    self.resolve_injected(
                        &runtime,
                        env,
                        injected,
                        package_resolver.as_ref(),
                        wasm_resolver.as_ref(),
                    )
                },
            )
            .map_err(|error| native_error(publicize_parse_failure(error, &self.public_ids())))?;
        self.publicize_events(&mut output.events);
        Ok(NativeHighlight {
            events: encode_events(&output.events)?,
            unresolved: output.unresolved,
            budget: output
                .budget
                .map(|exhausted| exhausted.as_str().to_string()),
        })
    }

    /// The named definitions of a document in a language this instance loaded.
    #[napi]
    pub fn outline(&self, env: Env, source: String, language: String) -> Result<NativeOutline> {
        reject_reentrant_highlight(&env)?;
        match self.current_runtime()?.outline(&source, &language) {
            Ok(definitions) => Ok(NativeOutline {
                definitions: definitions
                    .into_iter()
                    .map(NativeDefinition::try_from)
                    .collect::<std::result::Result<_, _>>()
                    .map_err(native_error)?,
                failure: None,
            }),
            Err(error) => Ok(NativeOutline {
                definitions: Vec::new(),
                failure: Some(outline_failure(error)?.to_string()),
            }),
        }
    }

    /// Parse and render built-in formatters entirely in Rust, returning one string.
    #[napi]
    pub fn format(
        &self,
        env: Env,
        source: String,
        language: String,
        formatter: NativeFormatter,
        package_resolver: Option<PackageResolverFunction<'_>>,
        wasm_resolver: Option<WasmResolverFunction<'_>>,
    ) -> Result<NativeFormatted> {
        reject_reentrant_highlight(&env)?;
        if language == "plaintext" {
            let (output, unresolved) = render_formatter(FormatRequest {
                runtime: self.current_runtime()?,
                source,
                runtime_language: language.clone(),
                display_language: language,
                internal_ids: HashMap::new(),
                public_ids: HashMap::new(),
                formatter,
            })
            .map_err(native_error)?;
            return Ok(NativeFormatted { output, unresolved });
        }

        let runtime =
            self.runtime_for_resolvers(package_resolver.is_some() || wasm_resolver.is_some())?;
        let mut highlighted = runtime
            .highlight_with_resolver(
                &source,
                &language,
                &HighlightOptions {
                    rainbow_brackets: formatter.rainbow_brackets.unwrap_or(false),
                    word_diff: formatter.word_diff.unwrap_or(false),
                    match_limit: formatter.budget.unwrap_or_default().match_limit(),
                    time_limit_ms: formatter.budget.unwrap_or_default().time_limit_ms(),
                    lines: formatter.lines.as_deref().map(line_ranges),
                    ..HighlightOptions::default()
                },
                |injected| {
                    self.resolve_injected(
                        &runtime,
                        env,
                        injected,
                        package_resolver.as_ref(),
                        wasm_resolver.as_ref(),
                    )
                },
            )
            .map_err(|error| native_error(publicize_parse_failure(error, &self.public_ids())))?;
        self.publicize_events(&mut highlighted.events);
        let output = render_events(
            &source,
            &self.public_id(&language),
            formatter,
            &highlighted.events,
            highlighted.budget,
        )
        .map_err(native_error)?;
        Ok(NativeFormatted {
            output,
            unresolved: highlighted.unresolved,
        })
    }

    /// Run async API formatting on Node's worker pool.
    #[napi(js_name = "formatAsync")]
    pub fn format_async(
        &self,
        source: String,
        language: String,
        formatter: NativeFormatter,
    ) -> Result<AsyncTask<FormatTask>> {
        let display_language = self.public_id(&language);
        Ok(AsyncTask::new(FormatTask {
            request: Some(FormatRequest {
                runtime: self.current_runtime()?,
                source,
                runtime_language: language,
                display_language,
                internal_ids: self.internal_ids(),
                public_ids: self.public_ids(),
                formatter,
            }),
        }))
    }
}

#[napi]
pub fn runtime_kind() -> &'static str {
    "native"
}

#[cfg(test)]
mod tests {
    use super::{file_url_host_and_path, has_malformed_percent_escape, read_resolved_source};

    #[test]
    fn drive_letter_file_authority_is_a_local_path() {
        assert_eq!(
            file_url_host_and_path("//C:/dir/parser.wasm"),
            ("", "/C:/dir/parser.wasm".to_string())
        );
    }

    #[test]
    fn malformed_percent_escapes_are_detected() {
        assert!(has_malformed_percent_escape("/tmp/%ZZ/parser.wasm"));
        assert!(has_malformed_percent_escape("/tmp/parser%"));
        assert!(!has_malformed_percent_escape("/tmp/%25/parser.wasm"));
    }

    #[test]
    fn data_urls_use_forgiving_base64_and_only_a_terminal_marker() {
        assert_eq!(
            read_resolved_source("data:text/plain;base64,SGVsbG8").unwrap(),
            b"Hello"
        );
        assert_eq!(
            read_resolved_source("data:text/plain;base64;parameter,Hello%20world").unwrap(),
            b"Hello world"
        );
        assert!(read_resolved_source("data:text/plain;base64,SGV%0BbG8=").is_err());
    }
}
