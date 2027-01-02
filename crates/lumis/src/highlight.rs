//! Core highlighting API that abstracts away tree-sitter complexity.
//!
//! This module provides multiple levels of abstraction for accessing
//! syntax-highlighted tokens.
//!
//! # Custom Formatters
//!
//! Custom formatters should implement [`Formatter`](crate::formatters::Formatter)
//! and render the unified syntax and annotation event stream. Lumis owns
//! highlighting and event composition before calling the formatter's
//! [`render()`](crate::formatters::Formatter::render) method.
//!
//! To highlight something else from inside `render()`, or outside a formatter
//! entirely, [`highlight_iter()`] gives per-token access and
//! [`highlight_iter_with_options()`] opts into the scopes the built-in
//! formatters produce.
//!
//! See also:
//! - [`Formatter`](crate::formatters::Formatter) trait documentation
//! - [`HighlightEvent`](crate::events::HighlightEvent) event contract
//! - [`formatters::html`](crate::formatters::html) module for HTML-specific helpers
//! - [`formatters::ansi`](crate::formatters::ansi) module for terminal/ANSI-specific helpers
//!
//! # Examples
//!
//! ## Simple highlighting
//!
//! ```rust
//! use lumis::highlight::Highlighter;
//! use lumis::languages::Language;
//! use lumis::themes;
//!
//! let code = "fn main() { println!(\"Hello\"); }";
//! let theme = themes::get("dracula").unwrap();
//!
//! let highlighter = Highlighter::new(Language::Rust, Some(theme));
//! let segments = highlighter.highlight(code).unwrap();
//!
//! for (style, text) in segments {
//!     println!("Text: '{}', Color: {:?}", text, style.fg);
//! }
//! ```
//!
//! ## Using the token callback API
//!
//! ```rust
//! use lumis::highlight::highlight_iter;
//! use lumis::languages::Language;
//! use lumis::themes;
//! use std::io::Write;
//!
//! let code = "let x = 42;";
//! let theme = themes::get("github_light").unwrap();
//!
//! highlight_iter(code, Language::Rust, Some(theme), |text, language, range, scope, style| {
//!     println!(
//!         "{}..{}: '{}' (language: {}, scope: {}, color: {:?})",
//!         range.start,
//!         range.end,
//!         text,
//!         language.id_name(),
//!         scope,
//!         style.fg
//!     );
//!     Ok::<_, std::io::Error>(())
//! }).unwrap();
//! ```

use crate::languages::{bracket_query_for_language, Language, LanguageConfig};
use crate::themes::Theme;
use lumis_core::annotations::{compose_annotations, Annotation, AnnotationError};
use lumis_core::decorations::{
    compose_diff_word_decorations, compose_rainbow_decorations, line_byte_ranges, rainbow_scope,
};
use lumis_core::events::{Decoration, HighlightEvent as CoreHighlightEvent};
use lumis_core::highlights::HIGHLIGHT_NAMES;
use lumis_wasm_runtime::brackets::{
    bracket_pairs_within, colorize_bracket_pairs, compile, RainbowRange,
};
use lumis_wasm_runtime::diff_words::{diff_word_ranges_in, DiffWordRange};
use lumis_wasm_runtime::tree_sitter_highlight::{
    Deadline, HighlightEvent, Highlighter as TSHighlighter, Interrupt,
};
pub use lumis_wasm_runtime::tree_sitter_highlight::{
    DEFAULT_MATCH_LIMIT, DEFAULT_TIME_LIMIT, MAX_MATCH_LIMIT,
};
use smol_str::format_smolstr;
use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::{ControlFlow, Range, RangeInclusive};
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, LazyLock};
use std::time::Instant;
use thiserror::Error;
use tree_sitter::{ParseOptions, Parser, Query};

pub use crate::themes::{Style, TextDecoration, UnderlineStyle};

fn resolve_style(
    theme: Option<&Theme>,
    scope: &str,
    language: &str,
    parent: Option<&Style>,
) -> Style {
    let specialized_scope = format_smolstr!("{}.{}", scope, language);
    let mut style = theme
        .and_then(|t| t.get_style(&specialized_scope))
        .cloned()
        .unwrap_or_default();
    if let Some(parent) = parent {
        style.inherit(parent);
    }
    style
}

static DEFAULT_STYLE: LazyLock<Arc<Style>> = LazyLock::new(|| Arc::new(Style::default()));

/// Options for one highlighting operation.
///
/// `'a` is the annotation data's lifetime; `'c` is the lifetime of the
/// cancellation flag and the line ranges. Returned events borrow only the
/// annotations, so they can outlive both.
///
/// ```rust
/// use lumis::highlight::HighlightOptions;
///
/// let options = HighlightOptions::new().rainbow_brackets(true);
/// ```
#[derive(Debug)]
#[must_use]
pub struct HighlightOptions<'a, 'c, T = ()> {
    annotations: &'a [Annotation<T>],
    rainbow_brackets: bool,
    word_diff: bool,
    lines: Option<&'c [RangeInclusive<usize>]>,
    budget: Budget,
    cancellation: Option<&'c AtomicUsize>,
}

/// The work one render is allowed to do.
///
/// Both dimensions bound the same render, so they travel together rather than
/// as two loose options. [`Budget::new`] carries Lumis's defaults, so a caller
/// changes only the one it cares about:
///
/// ```rust
/// use lumis::highlight::{Budget, HighlightOptions};
///
/// let options = HighlightOptions::new().budget(Budget::new().match_limit(16_384));
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[must_use]
pub struct Budget {
    match_limit: u32,
    time_limit: Option<u64>,
}

impl Budget {
    /// A budget carrying [`DEFAULT_MATCH_LIMIT`] and [`DEFAULT_TIME_LIMIT`].
    pub const fn new() -> Self {
        Self {
            match_limit: DEFAULT_MATCH_LIMIT,
            time_limit: Some(DEFAULT_TIME_LIMIT),
        }
    }

    /// Bound the number of query matches tree-sitter keeps in progress at once,
    /// for the highlight and bracket queries alike.
    ///
    /// Defaults to [`DEFAULT_MATCH_LIMIT`] and must be in `1..=`[`MAX_MATCH_LIMIT`];
    /// highlighting with a value outside that range fails with
    /// [`HighlightError::InvalidMatchLimit`]. Tree-sitter walks its whole pool of
    /// in-progress matches before it emits each capture, so the bound is what
    /// keeps highlighting linear on documents whose markup nests deeply enough to
    /// keep many matches open at once. Raising it recovers matches that would
    /// otherwise be dropped on such documents, at that cost.
    pub const fn match_limit(mut self, match_limit: u32) -> Self {
        self.match_limit = match_limit;
        self
    }

    /// Bound how long this render may take, in milliseconds, or `None` to let
    /// it run as long as it needs. `Some(0)` also removes the bound, as `0`
    /// does in every other runtime.
    ///
    /// Defaults to [`DEFAULT_TIME_LIMIT`]. A render that runs out returns the
    /// whole file as plain text rather than an error, and the HTML formatters
    /// mark it `data-lumis-budget="time"`. Compiling a language's queries is
    /// not counted against it.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use lumis::highlight::Budget;
    ///
    /// let quick = Budget::new().time_limit(Some(250));
    /// let unbounded = Budget::new().time_limit(None);
    /// ```
    pub const fn time_limit(mut self, time_limit: Option<u64>) -> Self {
        self.time_limit = match time_limit {
            Some(0) => None,
            time_limit => time_limit,
        };
        self
    }

    pub(crate) const fn match_limit_value(&self) -> u32 {
        self.match_limit
    }

    pub(crate) const fn time_limit_value(&self) -> Option<u64> {
        self.time_limit
    }
}

impl Default for Budget {
    fn default() -> Self {
        Self::new()
    }
}

/// Written out rather than derived only because of the cancellation flag:
/// `AtomicUsize` has no equality, and comparing what two flags hold would
/// answer a different question than the one asked, because a flag's value is
/// whatever the caller last stored and can change between the two loads. Two
/// options carry the same cancellation when they point at the same flag.
/// Everything else compares by value, annotations included.
impl<T: PartialEq> PartialEq for HighlightOptions<'_, '_, T> {
    fn eq(&self, other: &Self) -> bool {
        self.annotations == other.annotations
            && self.rainbow_brackets == other.rainbow_brackets
            && self.word_diff == other.word_diff
            && self.lines == other.lines
            && self.budget == other.budget
            && match (self.cancellation, other.cancellation) {
                (Some(left), Some(right)) => std::ptr::eq(left, right),
                (None, None) => true,
                _ => false,
            }
    }
}

impl<T: Eq> Eq for HighlightOptions<'_, '_, T> {}

impl<T> Copy for HighlightOptions<'_, '_, T> {}

impl<T> Clone for HighlightOptions<'_, '_, T> {
    fn clone(&self) -> Self {
        *self
    }
}

impl Default for HighlightOptions<'static, 'static> {
    fn default() -> Self {
        Self::new()
    }
}

impl HighlightOptions<'static, 'static> {
    /// Creates options with no annotations and rainbow brackets disabled.
    pub const fn new() -> Self {
        Self {
            annotations: &[],
            rainbow_brackets: false,
            word_diff: false,
            lines: None,
            budget: Budget::new(),
            cancellation: None,
        }
    }
}

impl<'c> HighlightOptions<'static, 'c> {
    /// Adds caller-provided annotations to this highlighting operation.
    pub fn annotations<T>(self, annotations: &[Annotation<T>]) -> HighlightOptions<'_, 'c, T> {
        HighlightOptions {
            annotations,
            rainbow_brackets: self.rainbow_brackets,
            word_diff: self.word_diff,
            lines: self.lines,
            budget: self.budget,
            cancellation: self.cancellation,
        }
    }
}

impl<'a, 'c, T> HighlightOptions<'a, 'c, T> {
    /// Emit [`Decoration::RainbowBracket`] events around matched brackets.
    ///
    /// Built-in formatters and the flat iterator render those events through
    /// the six `punctuation.bracket.rainbow.N` theme scopes.
    pub const fn rainbow_brackets(mut self, enabled: bool) -> Self {
        self.rainbow_brackets = enabled;
        self
    }

    /// Emit [`Decoration::DiffWord`] events around the words that changed
    /// between a diff's removed lines and the added lines that replace them.
    ///
    /// Only a document highlighted as `diff` has changed words; any other
    /// language ignores this. Built-in formatters give changed words a
    /// stronger shade of the theme's `diff.minus` or `diff.plus` background.
    pub const fn word_diff(mut self, enabled: bool) -> Self {
        self.word_diff = enabled;
        self
    }

    /// Highlight only these lines, and leave the rest of the source plain.
    ///
    /// Line numbers start at 1 and each range includes both ends. Ranges may
    /// overlap and come in any order, and lines past the end of the source are
    /// ignored. The output still holds the whole source, and the lines in
    /// `lines` come out as they do without this option. An empty slice
    /// highlights nothing.
    ///
    /// The whole source is still parsed, so a line inside a multi-line string
    /// is highlighted as a string. What this saves is the rest of the work,
    /// which grows with the number of lines. A language injected outside
    /// `lines` is not parsed at all. Rainbow brackets and changed words are
    /// marked in `lines` only, and bracket depth still counts from the start of
    /// the source. Annotations are placed wherever they are.
    ///
    /// # Examples
    ///
    /// ```rust
    /// # #[cfg(feature = "lang-rust")] {
    /// use lumis::highlight::{highlight_iter_with_options, HighlightOptions};
    /// use lumis::languages::Language;
    ///
    /// let source = "let a = 1;\nlet b = 2;\nlet c = 3;\n";
    /// let mut keywords = Vec::new();
    ///
    /// highlight_iter_with_options(
    ///     source,
    ///     Language::Rust,
    ///     None,
    ///     HighlightOptions::new().lines(&[2..=2]),
    ///     |text, _language, range, scope, _style| {
    ///         if scope == "keyword" {
    ///             keywords.push((range.start, text.to_string()));
    ///         }
    ///         Ok::<_, std::io::Error>(())
    ///     },
    /// )
    /// .unwrap();
    ///
    /// assert_eq!(keywords, [(11, "let".to_string())]);
    /// # }
    /// ```
    pub const fn lines(mut self, lines: &'c [RangeInclusive<usize>]) -> Self {
        self.lines = Some(lines);
        self
    }

    pub(crate) const fn word_diff_enabled(&self) -> bool {
        self.word_diff
    }

    pub(crate) const fn annotation_items(&self) -> &'a [Annotation<T>] {
        self.annotations
    }

    /// Bound the work this render may do, in query matches and in wall clock.
    ///
    /// Both dimensions bound the same render, so they are one option. See
    /// [`Budget::match_limit`] and [`Budget::time_limit`] for each, and
    /// [`Budget::new`] for the defaults a caller leaves alone.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use lumis::highlight::{Budget, HighlightOptions};
    ///
    /// let options = HighlightOptions::new()
    ///     .budget(Budget::new().match_limit(16_384).time_limit(Some(250)));
    /// ```
    pub const fn budget(mut self, budget: Budget) -> Self {
        self.budget = budget;
        self
    }

    pub(crate) const fn rainbow_brackets_enabled(&self) -> bool {
        self.rainbow_brackets
    }

    pub(crate) const fn match_limit_value(&self) -> u32 {
        self.budget.match_limit_value()
    }

    pub(crate) const fn time_limit_value(&self) -> Option<u64> {
        self.budget.time_limit_value()
    }

    /// Abandon this render as soon as `flag` holds anything but zero.
    ///
    /// Parsing, query matching and event generation each read the flag, so a
    /// caller that has stopped waiting stops paying for the work: without it a
    /// host that timed out keeps a core busy until the render finishes on its
    /// own, which on a pathological document is minutes, and the next small
    /// render queues behind it. The render fails with
    /// [`HighlightError::Cancelled`] rather than returning a truncated
    /// document, because a partial highlight is indistinguishable from a
    /// complete one.
    ///
    /// The flag is the caller's to set: from a watchdog thread, a signal
    /// handler, or a host's own timeout. Lumis never writes to it.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use lumis::highlight::HighlightOptions;
    /// use std::sync::atomic::AtomicUsize;
    ///
    /// let abandoned = AtomicUsize::new(0);
    /// let options = HighlightOptions::new().cancellation(&abandoned);
    /// ```
    pub const fn cancellation(mut self, flag: &'c AtomicUsize) -> Self {
        self.cancellation = Some(flag);
        self
    }

    pub(crate) const fn cancellation_flag(&self) -> Option<&'c AtomicUsize> {
        self.cancellation
    }
}

thread_local! {
    static DOCUMENT_TS_HIGHLIGHTER: RefCell<TSHighlighter> = RefCell::new(TSHighlighter::new());
    static BRACKET_QUERY_CACHE: RefCell<HashMap<&'static str, Option<Query>>> = RefCell::new(HashMap::new());
    static RAINBOW_PARSER: RefCell<Parser> = RefCell::new(Parser::new());
}

/// Error type for syntax highlighting operations.
///
/// # Examples
///
/// ```rust
/// use lumis::highlight::{highlight_iter, HighlightError};
/// use lumis::languages::Language;
/// use std::io::Write;
///
/// let result = highlight_iter("fn main() {}", Language::Rust, None, |text, _language, _range, _scope, _style| {
///     print!("{}", text);
///     Ok::<_, std::io::Error>(())
/// });
///
/// match result {
///     Ok(()) => {}
///     Err(HighlightError::HighlighterInit(msg)) => {
///         eprintln!("Failed to initialize highlighter: {}", msg);
///     }
///     Err(HighlightError::EventProcessing(msg)) => {
///         eprintln!("Failed to process highlight event: {}", msg);
///     }
///     Err(error) => {
///         eprintln!("Failed to highlight: {}", error);
///     }
/// }
/// ```
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[non_exhaustive]
pub enum HighlightError {
    /// Failed to initialize the tree-sitter highlighter for the given language.
    #[error("failed to initialize highlighter: {0}")]
    HighlighterInit(String),

    /// Failed to process a highlight event during parsing.
    #[error("failed to process highlight event: {0}")]
    EventProcessing(String),

    /// The parser failed without cancellation or an exhausted time limit.
    #[error("parser returned no tree for language '{0}'")]
    ParseFailed(String),

    /// An annotation could not be placed in the source.
    #[error(transparent)]
    Annotation(#[from] AnnotationError),

    /// The match limit was outside `1..=`[`MAX_MATCH_LIMIT`].
    #[error("match limit {0} is outside 1..=65536")]
    InvalidMatchLimit(u32),

    /// The caller's [`cancellation`](HighlightOptions::cancellation) flag was
    /// set before the render finished.
    #[error("highlighting was cancelled")]
    Cancelled,

    /// The [`time_limit`](HighlightOptions::time_limit) ran out.
    ///
    /// No public entry point returns it. Those that return a document turn it
    /// into plain text, and [`highlight_events`], [`highlight_iter`] and their
    /// siblings into the whole source as one unhighlighted event or token.
    #[error("highlighting ran out of its time limit")]
    TimeLimit,
}

/// High-level stateful highlighter for syntax highlighting.
///
/// This is the primary API for most users. It manages tree-sitter state internally
/// and provides simple methods for highlighting code.
///
/// # Examples
///
/// ```rust
/// use lumis::highlight::Highlighter;
/// use lumis::languages::Language;
/// use lumis::themes;
///
/// let code = "fn main() {}";
/// let theme = themes::get("dracula").unwrap();
///
/// let highlighter = Highlighter::new(Language::Rust, Some(theme));
/// let segments = highlighter.highlight(code).unwrap();
/// ```
pub struct Highlighter {
    language: Language,
    theme: Option<Theme>,
    tree_sitter: RefCell<TSHighlighter>,
}

impl Highlighter {
    /// Create a new highlighter for the given language and optional theme.
    ///
    /// # Arguments
    ///
    /// * `language` - The programming language to highlight
    /// * `theme` - Optional theme for styling. If None, segments will have empty styles.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use lumis::highlight::Highlighter;
    /// use lumis::languages::Language;
    /// use lumis::themes;
    ///
    /// // With theme
    /// let theme = themes::get("dracula").unwrap();
    /// let highlighter = Highlighter::new(Language::Rust, Some(theme));
    ///
    /// // Without theme (styles will be empty)
    /// let highlighter = Highlighter::new(Language::JavaScript, None);
    /// ```
    pub fn new(language: Language, theme: Option<Theme>) -> Self {
        Self {
            language,
            theme,
            tree_sitter: RefCell::new(TSHighlighter::new()),
        }
    }

    /// Highlight the entire source code and return styled segments.
    ///
    /// This is the main entry point for highlighting. It returns a vector of
    /// (Style, &str) tuples representing styled segments of the source code.
    ///
    /// # Arguments
    ///
    /// * `source` - The source code to highlight
    ///
    /// # Returns
    ///
    /// A vector of (`Arc<Style>`, `&str`) tuples where:
    /// - `Arc<Style>` contains the styling information (colors, modifiers) in a shared reference
    /// - `&str` is a slice of the original source text
    ///
    /// # Errors
    ///
    /// Returns [`HighlightError`] if tree-sitter highlighting fails.
    ///
    /// # Examples
    ///
    /// ```rust
    /// use lumis::highlight::Highlighter;
    /// use lumis::languages::Language;
    ///
    /// let code = "fn main() { println!(\"Hello\"); }";
    /// let highlighter = Highlighter::new(Language::Rust, None);
    ///
    /// let segments = highlighter.highlight(code).unwrap();
    /// for (style, text) in segments {
    ///     print!("{}", text);  // Print the highlighted code
    /// }
    /// ```
    pub fn highlight<'a>(
        &self,
        source: &'a str,
    ) -> Result<Vec<(Arc<Style>, &'a str)>, HighlightError> {
        let mut ts_highlighter = self.tree_sitter.borrow_mut();
        let events = ts_highlighter
            .highlight(
                self.language.config(),
                source.as_bytes(),
                Interrupt::none(),
                |injected| Some(Language::guess(Some(injected), "").config()),
            )
            .map_err(|error| match error {
                lumis_wasm_runtime::tree_sitter_highlight::Error::ParseFailed(language) => {
                    HighlightError::ParseFailed(language)
                }
                other => HighlightError::HighlighterInit(format!("{other:?}")),
            })?;

        let mut result = Vec::new();
        let mut style_stack: Vec<Arc<Style>> = vec![Arc::clone(&DEFAULT_STYLE)];

        for event in events {
            let event = event.map_err(highlight_error)?;

            match event {
                HighlightEvent::HighlightStart {
                    highlight,
                    language,
                } => {
                    let scope = HIGHLIGHT_NAMES[highlight.0];
                    let new_style = resolve_style(
                        self.theme.as_ref(),
                        scope,
                        &language,
                        style_stack.last().map(AsRef::as_ref),
                    );
                    style_stack.push(Arc::new(new_style));
                }
                HighlightEvent::Source { start, end } => {
                    let text = &source[start..end];
                    if !text.is_empty() {
                        let current_style = style_stack.last().map(Arc::clone).unwrap_or_default();
                        result.push((current_style, text));
                    }
                }
                HighlightEvent::HighlightEnd => {
                    if style_stack.len() > 1 {
                        style_stack.pop();
                    }
                }
            }
        }

        Ok(result)
    }
}

/// Flat token iteration with a callback.
///
/// Walks the highlight events for `source` and calls `on_event_source` once per
/// text segment, with the innermost scope and the style inherited from all open
/// scopes, instead of returning the segments as a vector the way
/// [`Highlighter::highlight`] does.
///
/// # Arguments
///
/// * `source` - Source code to highlight
/// * `language` - The [`Language`] to use for syntax highlighting
/// * `theme` - Optional theme for styling
/// * `on_event_source` - Callback invoked for each text segment, receives `(text, language, range, scope, style)`
///
/// # Errors
///
/// Returns [`HighlightError::HighlighterInit`] if tree-sitter initialization fails,
/// or [`HighlightError::EventProcessing`] if parsing or the callback encounters an error.
///
/// # Examples
///
/// ```rust
/// use lumis::highlight::highlight_iter;
/// use lumis::languages::Language;
/// use lumis::themes;
/// use std::io::Write;
///
/// let code = "fn main() {}";
/// let theme = themes::get("dracula").unwrap();
///
/// let mut output = Vec::new();
/// highlight_iter(code, Language::Rust, Some(theme), |text, _language, _range, _scope, style| {
///     if let Some(ref color) = style.fg {
///         write!(output, "<span style=\"color: {}\">{}</span>", color, text)
///     } else {
///         write!(output, "{}", text)
///     }
/// }).unwrap();
/// ```
pub fn highlight_iter<F, E>(
    source: &str,
    language: Language,
    theme: Option<Theme>,
    on_event_source: F,
) -> Result<(), HighlightError>
where
    F: FnMut(&str, Language, Range<usize>, &'static str, &Style) -> Result<(), E>,
    E: std::error::Error + Send + Sync + 'static,
{
    highlight_iter_with_options(
        source,
        language,
        theme,
        HighlightOptions::default(),
        on_event_source,
    )
}

/// Flat token iteration with a callback, with options.
///
/// See [`highlight_iter`]. With [`HighlightOptions::rainbow_brackets`] the
/// callback receives the `punctuation.bracket.rainbow.N` scopes the built-in
/// formatters render, instead of a flat `punctuation.bracket`.
///
/// # Errors
///
/// Same as [`highlight_iter`].
///
/// # Examples
///
/// ```rust
/// use lumis::highlight::{highlight_iter_with_options, HighlightOptions};
/// use lumis::languages::Language;
///
/// let options = HighlightOptions::new().rainbow_brackets(true);
/// let mut scopes = Vec::new();
///
/// highlight_iter_with_options(
///     "fn main() { let x = (1); }",
///     Language::Rust,
///     None,
///     options,
///     |_text, _language, _range, scope, _style| {
///         scopes.push(scope);
///         Ok::<_, std::io::Error>(())
///     },
/// )
/// .unwrap();
///
/// assert!(scopes.contains(&"punctuation.bracket.rainbow.1"));
/// ```
pub fn highlight_iter_with_options<F, E>(
    source: &str,
    language: Language,
    theme: Option<Theme>,
    options: HighlightOptions<'_, '_>,
    mut on_event_source: F,
) -> Result<(), HighlightError>
where
    F: FnMut(&str, Language, Range<usize>, &'static str, &Style) -> Result<(), E>,
    E: std::error::Error + Send + Sync + 'static,
{
    let mut ts_highlighter = TSHighlighter::new();
    let events =
        highlight_events_with(&mut ts_highlighter, source, language, options, |injected| {
            Some(Language::guess(Some(injected), ""))
        })?;

    let mut style_stack: Vec<Style> = vec![Style::default()];
    let mut scope_stack: Vec<&'static str> = vec![""];
    let mut language_stack = vec![language];

    for event in events {
        match event {
            CoreHighlightEvent::Start {
                scope_index,
                language: lang,
            } => {
                let scope = HIGHLIGHT_NAMES.get(scope_index).copied().unwrap_or("");
                let injected_language = Language::guess(Some(&lang), "");
                let new_style = resolve_style(
                    theme.as_ref(),
                    scope,
                    injected_language.id_name(),
                    style_stack.last(),
                );
                style_stack.push(new_style);
                scope_stack.push(scope);
                language_stack.push(injected_language);
            }
            CoreHighlightEvent::Source { start, end } => {
                let text = &source[start..end];
                if !text.is_empty() {
                    let default_style = Style::default();
                    let current_style = style_stack.last().unwrap_or(&default_style);
                    let current_scope = scope_stack.last().copied().unwrap_or("");
                    let current_language = language_stack.last().copied().unwrap_or(language);
                    on_event_source(
                        text,
                        current_language,
                        start..end,
                        current_scope,
                        current_style,
                    )
                    .map_err(|e| HighlightError::EventProcessing(e.to_string()))?;
                }
            }
            CoreHighlightEvent::End | CoreHighlightEvent::DecorationEnd => {
                if style_stack.len() > 1 {
                    style_stack.pop();
                }
                if scope_stack.len() > 1 {
                    scope_stack.pop();
                }
                if language_stack.len() > 1 {
                    language_stack.pop();
                }
            }
            CoreHighlightEvent::DecorationStart {
                decoration:
                    decoration @ (Decoration::RainbowBracket { .. } | Decoration::DiffWord { .. }),
            } => {
                let scope = match decoration {
                    Decoration::DiffWord { kind } => kind.scope(),
                    Decoration::RainbowBracket { depth } => rainbow_scope(depth),
                    _ => unreachable!("matched above"),
                };
                style_stack.push(resolve_style(
                    theme.as_ref(),
                    scope,
                    language.id_name(),
                    style_stack.last(),
                ));
                scope_stack.push(scope);
                language_stack.push(language);
            }
            // The flat token stream has no place to surface anything but a
            // scope and its text. Formatters take the composed stream instead.
            CoreHighlightEvent::AnnotationStart { .. }
            | CoreHighlightEvent::AnnotationEnd
            | CoreHighlightEvent::DecorationStart {
                decoration: Decoration::Line { .. },
            }
            | _ => {}
        }
    }

    Ok(())
}

/// Highlight `source` into nested open/close events.
///
/// The lower-level counterpart of [`highlight_iter`]: a `Start` opens a scope,
/// `Source` events carry byte ranges, and `End` closes it, with parent scopes
/// staying open across children. Custom formatters that need the nesting rather
/// than a flat token stream consume these.
///
/// [`HighlightEvent::scope`] resolves a `Start` to its scope name, which is
/// what JavaScript's `highlightEvents()` carries directly.
///
/// # Examples
///
/// ```rust
/// # #[cfg(feature = "lang-rust")] {
/// use lumis::{highlight::highlight_events, languages::Language};
/// use lumis::events::HighlightEvent;
///
/// let events = highlight_events("let x = 1;", Language::Rust).unwrap();
///
/// let first_scope = events.iter().find_map(|event| match event {
///     HighlightEvent::Start { .. } => event.scope(),
///     _ => None,
/// });
///
/// assert_eq!(first_scope, Some("keyword"));
/// # }
/// ```
pub fn highlight_events(
    source: &str,
    language: Language,
) -> Result<Vec<CoreHighlightEvent<'static>>, HighlightError> {
    highlight_events_with_options(source, language, HighlightOptions::new())
}

/// Highlight `source` into nested open/close events, with options.
///
/// See [`highlight_events`]. Rainbow brackets arrive as
/// [`Decoration::RainbowBracket`] with their real zero-based depth; built-in
/// formatters alone cycle that value through the six theme scopes.
///
/// Annotations arrive as [`CoreHighlightEvent::AnnotationStart`] and
/// [`CoreHighlightEvent::AnnotationEnd`], with ranges resolved to UTF-8 byte
/// offsets. Their data is borrowed from the annotations, not copied. The events
/// do not borrow `source` or the cancellation flag.
///
/// # Errors
///
/// Returns [`HighlightError::Annotation`] if an annotation is outside the
/// source or its range does not lie on UTF-8 character boundaries. Highlighting
/// errors, including cancellation, propagate too. Running out of the time
/// limit is not an error: the whole source comes back as one `Source` event.
pub fn highlight_events_with_options<'a, T>(
    source: &str,
    language: Language,
    options: HighlightOptions<'a, '_, T>,
) -> Result<Vec<CoreHighlightEvent<'a, T>>, HighlightError> {
    let events = DOCUMENT_TS_HIGHLIGHTER.with(|ts_highlighter| {
        let mut ts_highlighter = ts_highlighter.borrow_mut();
        highlight_events_with(&mut ts_highlighter, source, language, options, |injected| {
            Some(Language::guess(Some(injected), ""))
        })
    })?;
    compose_annotations(source, &events, options.annotation_items()).map_err(HighlightError::from)
}

/// Highlight using only the supplied languages for injections.
///
/// This is used by stateful runtime bindings where loading a language controls
/// whether it may be injected into another language.
#[doc(hidden)]
pub fn highlight_events_with_languages<'a, T>(
    source: &str,
    language: Language,
    options: HighlightOptions<'a, '_, T>,
    languages: &std::collections::HashSet<Language>,
) -> Result<Vec<CoreHighlightEvent<'a, T>>, HighlightError> {
    let events = DOCUMENT_TS_HIGHLIGHTER.with(|ts_highlighter| {
        let mut ts_highlighter = ts_highlighter.borrow_mut();
        highlight_events_with(&mut ts_highlighter, source, language, options, |injected| {
            let language = Language::guess(Some(injected), "");
            languages.contains(&language).then_some(language)
        })
    })?;
    compose_annotations(source, &events, options.annotation_items()).map_err(HighlightError::from)
}

fn highlight_events_with<T, F>(
    ts_highlighter: &mut TSHighlighter,
    source: &str,
    language: Language,
    options: HighlightOptions<'_, '_, T>,
    injected_language: F,
) -> Result<Vec<CoreHighlightEvent<'static>>, HighlightError>
where
    F: Fn(&str) -> Option<Language>,
{
    match highlight_events_reporting(ts_highlighter, source, language, options, injected_language) {
        Ok((events, _)) => Ok(events),
        // Events have nowhere to put a marker, so a render that ran out of time
        // degrades the way the document does: the whole source, unhighlighted.
        Err(HighlightError::TimeLimit) => Ok(vec![CoreHighlightEvent::Source {
            start: 0,
            end: source.len(),
        }]),
        Err(error) => Err(error),
    }
}

/// [`highlight_events_with`], and whether the match limit bound the query.
///
/// Separate because the entry points that produce a document mark it, and the
/// ones that produce events have nowhere to put it.
fn highlight_events_reporting<T, F>(
    ts_highlighter: &mut TSHighlighter,
    source: &str,
    language: Language,
    options: HighlightOptions<'_, '_, T>,
    injected_language: F,
) -> Result<(Vec<CoreHighlightEvent<'static>>, bool), HighlightError>
where
    F: Fn(&str) -> Option<Language>,
{
    let match_limit = options.match_limit_value();
    ts_highlighter
        .set_match_limit(match_limit)
        .map_err(|_| HighlightError::InvalidMatchLimit(match_limit))?;

    // Forced before the clock starts, deliberately. A language's `LazyLock`
    // compiles its queries, which on a first render costs orders of magnitude
    // more than a small document does; charging it would make the first render
    // of a language behave differently from every one after it.
    let config = language.config();

    let byte_ranges = options.lines.map(|lines| line_byte_ranges(source, lines));
    ts_highlighter.set_byte_ranges(byte_ranges.clone());

    let deadline = options.time_limit_value().map(Deadline::in_ms);
    let mut interrupt = Interrupt::none();
    if let Some(flag) = options.cancellation_flag() {
        interrupt = interrupt.cancellation(flag);
    }
    if let Some(at) = deadline.as_ref() {
        interrupt = interrupt.deadline(at);
    }

    let events = ts_highlighter
        .highlight(config, source.as_bytes(), interrupt, |injected| {
            // An injected language forces its own `LazyLock` here, in the
            // middle of the walk. Same reasoning, same exemption: what the
            // document contains should not decide whether it fits its
            // budget.
            let started = Instant::now();
            let config = injected_language(injected).map(|language| language.config());
            if let Some(at) = deadline.as_ref() {
                at.extend(started.elapsed());
            }
            config
        })
        .map_err(highlight_error)?;

    let mut collector = lumis_core::events::Coalescing::new();
    for event in events {
        match event.map_err(highlight_error)? {
            HighlightEvent::HighlightStart {
                highlight,
                language,
            } => collector.start(highlight.0, language),
            HighlightEvent::Source { start, end } => collector.source(start, end),
            HighlightEvent::HighlightEnd => collector.end(),
        }
    }
    let core_events = collector.finish();

    let exceeded = ts_highlighter.exceeded_match_limit();
    let core_events = if options.word_diff_enabled() && language == Language::Diff {
        let mut ranges = query_diff_word_ranges(source, interrupt);
        if let Some(bytes) = &byte_ranges {
            ranges.retain(|word| bytes.iter().any(|range| range.contains(&word.start)));
        }
        if let Some(error) = interrupt.stopped() {
            return Err(highlight_error(error));
        }
        compose_diff_word_decorations(source, &core_events, &ranges)
    } else {
        core_events
    };
    if !options.rainbow_brackets_enabled() {
        return Ok((core_events, exceeded));
    }

    // Rainbow brackets parse and query the document a second time, so this is
    // inside the budget too — a render that bounded its highlight and then ran
    // an unbounded second pass is not bounded at all. It takes the whole
    // `Interrupt` rather than the deadline alone, so a caller that cancels
    // during this pass is answered here as it is anywhere else.
    let (mut ranges, rainbow_exceeded) =
        query_rainbow_ranges(source, language, match_limit, interrupt);
    if let Some(bytes) = &byte_ranges {
        ranges.retain(|bracket| bytes.iter().any(|range| range.contains(&bracket.start)));
    }
    let rainbow = compose_rainbow_decorations(source, &core_events, &ranges);
    if let Some(error) = interrupt.stopped() {
        return Err(highlight_error(error));
    }

    // The bracket cursor drops matches like any other. Reporting the highlight
    // query's exhaustion and not this one's would call a document complete that
    // lost brackets here.
    Ok((rainbow, exceeded || rainbow_exceeded))
}

/// Highlight for a formatter, reporting whether the match limit bound it.
#[doc(hidden)]
pub fn highlight_events_for_render<T>(
    source: &str,
    language: Language,
    options: HighlightOptions<'_, '_, T>,
) -> Result<(Vec<CoreHighlightEvent<'static>>, bool), HighlightError> {
    DOCUMENT_TS_HIGHLIGHTER.with(|ts_highlighter| {
        let mut ts_highlighter = ts_highlighter.borrow_mut();
        highlight_events_reporting(&mut ts_highlighter, source, language, options, |injected| {
            Some(Language::guess(Some(injected), ""))
        })
    })
}

/// Keep the cancelled case out of the opaque message the others share.
fn highlight_error(error: lumis_wasm_runtime::tree_sitter_highlight::Error) -> HighlightError {
    match error {
        lumis_wasm_runtime::tree_sitter_highlight::Error::Cancelled => HighlightError::Cancelled,
        lumis_wasm_runtime::tree_sitter_highlight::Error::TimeLimit => HighlightError::TimeLimit,
        lumis_wasm_runtime::tree_sitter_highlight::Error::ParseFailed(language) => {
            HighlightError::ParseFailed(language)
        }
        other => HighlightError::EventProcessing(format!("{other:?}")),
    }
}

/// Parse `source` as a diff again, inside the render's budget, and compare
/// each run of removed and added lines.
fn query_diff_word_ranges(source: &str, interrupt: Interrupt<'_>) -> Vec<DiffWordRange> {
    let config = Language::Diff.config();
    RAINBOW_PARSER.with(|parser| {
        let mut parser = parser.borrow_mut();
        let tree = parse_interruptible(&mut parser, &config.language, source, interrupt);
        tree.and_then(|tree| {
            diff_word_ranges_in(tree.root_node(), source, || interrupt.stopped().is_some())
        })
        .unwrap_or_default()
    })
}

/// Parse with the render's interrupt, leaving the parser reusable either way.
pub(crate) fn parse_interruptible(
    parser: &mut Parser,
    language: &tree_sitter::Language,
    source: &str,
    interrupt: Interrupt<'_>,
) -> Option<tree_sitter::Tree> {
    parser.set_language(language).ok()?;
    let tree = parser.parse_with_options(
        &mut |i, _| {
            if i < source.len() {
                &source.as_bytes()[i..]
            } else {
                &[]
            }
        },
        None,
        Some(ParseOptions::new().progress_callback(&mut |_| {
            if interrupt.stopped().is_some() {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            }
        })),
    );
    if tree.is_none() {
        // A stopped parse leaves the parser holding this document, and
        // tree-sitter resumes it on the next call unless it is reset. This
        // parser is a thread-local reused by every render on this thread.
        parser.reset();
    }
    tree
}

fn query_rainbow_ranges(
    source: &str,
    language: Language,
    match_limit: u32,
    interrupt: Interrupt<'_>,
) -> (Vec<RainbowRange>, bool) {
    let config = language.config();
    let tree = RAINBOW_PARSER.with(|parser| {
        parse_interruptible(
            &mut parser.borrow_mut(),
            &config.language,
            source,
            interrupt,
        )
    });
    let Some(tree) = tree else {
        return (Vec::new(), false);
    };

    with_bracket_query_config(config, |bracket_config| {
        let Some(query) = bracket_config else {
            return (Vec::new(), false);
        };

        let found = bracket_pairs_within(
            query,
            tree.root_node(),
            source.as_bytes(),
            match_limit,
            interrupt,
        );
        (
            colorize_bracket_pairs(found.pairs),
            found.exceeded_match_limit,
        )
    })
}

fn with_bracket_query_config<R>(
    config: &'static lumis_wasm_runtime::tree_sitter_highlight::HighlightConfiguration,
    f: impl FnOnce(Option<&Query>) -> R,
) -> R {
    BRACKET_QUERY_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        let entry = cache
            .entry(config.language_name.as_str())
            .or_insert_with(|| {
                let query_source = bracket_query_for_language(config.language_name.as_str());
                if query_source.trim().is_empty() {
                    return None;
                }

                compile(&config.language, query_source)
            });

        f(entry.as_ref())
    })
}

#[cfg(test)]
mod tests {

    use super::*;
    use crate::themes;

    #[test]
    fn options_default_to_every_switch_off() {
        let options = HighlightOptions::new().rainbow_brackets(true);

        assert!(options.rainbow_brackets_enabled());
        assert!(!HighlightOptions::default().rainbow_brackets_enabled());
        assert_eq!(HighlightOptions::default().annotation_items(), []);
    }

    #[test]
    fn a_wrapper_element_keeping_thousands_of_matches_open_keeps_its_trailing_text() {
        // Each html `(element (start_tag (tag_name) @_tag) (text) @markup.*)` pattern
        // stays in progress from `<code>` until a `(text)` child arrives, so every
        // capture inside the element finishes behind it. Streaming `captures()`
        // buffers all of them until the capture list pool is exhausted and then
        // evicts the `<code>` match itself, so its trailing text loses `markup.raw`.
        use std::fmt::Write as _;

        let mut source = String::from("<pre><code>");
        for i in 0..4000 {
            write!(source, "<span class=\"tok\">t{i}</span>").unwrap();
        }
        let trailing = "() {}";
        let start = source.len();
        source.push_str(trailing);
        source.push_str("</code></pre>\n");
        let end = start + trailing.len();

        let events = highlight_events(&source, Language::HTML).unwrap();
        let mut scopes = Vec::new();
        let mut raw_over_trailing = false;
        for event in &events {
            match event {
                CoreHighlightEvent::Start { scope_index, .. } => {
                    scopes.push(HIGHLIGHT_NAMES[*scope_index]);
                }
                CoreHighlightEvent::End => {
                    scopes.pop();
                }
                CoreHighlightEvent::Source { start: s, end: e }
                    if *s < end && *e > start && scopes.contains(&"markup.raw") =>
                {
                    raw_over_trailing = true;
                }
                _ => {}
            }
        }
        assert!(
            raw_over_trailing,
            "trailing text of <code> lost its markup.raw scope"
        );
    }

    #[test]
    fn capture_stream_preserves_tree_sitter_tie_order_for_other_queries() {
        let events = highlight_events("* { }", Language::CSS).unwrap();
        let mut active_scopes = Vec::new();

        for event in events {
            match event {
                CoreHighlightEvent::Start { scope_index, .. } => {
                    active_scopes.push(HIGHLIGHT_NAMES[scope_index]);
                }
                CoreHighlightEvent::End => {
                    active_scopes.pop();
                }
                CoreHighlightEvent::Source { start: 0, end } if end > 0 => {
                    assert_eq!(active_scopes, ["character.special", "operator"]);
                    return;
                }
                _ => {}
            }
        }

        panic!("CSS wildcard did not produce a source event");
    }

    #[test]
    fn capture_stream_survives_a_rewritten_match_capture_list() {
        // The cursor reuses a match's capture list and rewrites it in place, so the
        // same match id can come back holding different captures. A position recorded
        // against the earlier contents then resolves to the wrong capture, which
        // displaces later captures out of document order. Kotlin's package
        // declaration is where that surfaces: each segment stays a module.
        let source = "package com.learnxinyminutes.kotlin\n";
        let events = highlight_events(source, Language::Kotlin).unwrap();
        let mut open_scopes: Vec<&str> = Vec::new();
        let mut scope_of_com = None;

        for event in events {
            match event {
                CoreHighlightEvent::Start { scope_index, .. } => {
                    open_scopes.push(HIGHLIGHT_NAMES[scope_index]);
                }
                CoreHighlightEvent::End => {
                    open_scopes.pop();
                }
                CoreHighlightEvent::Source { start, end } if &source[start..end] == "com" => {
                    scope_of_com = Some(open_scopes.last().copied());
                }
                _ => {}
            }
        }

        assert_eq!(scope_of_com, Some(Some("module")));
    }

    #[test]
    fn match_limit_defaults_and_overrides() {
        assert_eq!(
            HighlightOptions::default().match_limit_value(),
            DEFAULT_MATCH_LIMIT
        );
        assert_eq!(
            HighlightOptions::new()
                .budget(Budget::new().match_limit(64))
                .match_limit_value(),
            64
        );
    }

    #[test]
    fn match_limit_reaches_the_formatter_entry_point() {
        // Elements nested deeply enough that every level holds an `html_tags`
        // pattern open at once, so a cursor starved below that depth drops
        // scopes and this fails if the option stops short of the highlighter.
        // The document has to nest rather than merely be large: replaying a
        // layer's captures from its finished matches leaves only the matches
        // genuinely in progress in the pool, which is the nesting depth.
        let depth = 400;
        let source = format!(
            "<html><body>{}{}</body></html>\n",
            "<b>x".repeat(depth),
            "y</b>".repeat(depth)
        );
        let render = |limit: u32| {
            crate::highlight_with_options(
                &source,
                crate::formatter::HtmlLinked::new(Language::HTML, None, None, false, None),
                HighlightOptions::new().budget(Budget::new().match_limit(limit)),
            )
        };

        let reference = render(u32::from(u16::MAX));

        assert_ne!(render(1024), reference);
        assert_eq!(render(DEFAULT_MATCH_LIMIT), reference);
    }

    #[test]
    fn a_lower_match_limit_binds_on_a_highlighter_that_already_ran_a_higher_one() {
        // Highlighters are reused across documents, and a cursor's capture list
        // pool never shrinks, so a lowered bound has to drop the pooled cursors
        // or the first document's bound is the one every later document gets.
        let depth = 400;
        let source = format!(
            "<html><body>{}{}</body></html>\n",
            "<b>x".repeat(depth),
            "y</b>".repeat(depth)
        );
        let render = |limit: u32| {
            highlight_events_with_options(
                &source,
                Language::HTML,
                HighlightOptions::new().budget(Budget::new().match_limit(limit)),
            )
            .unwrap()
        };

        let starved_first =
            std::thread::scope(|scope| scope.spawn(|| render(1024)).join().unwrap());
        let _ = render(MAX_MATCH_LIMIT);
        let starved_after = render(1024);

        assert_eq!(starved_after, starved_first);
    }

    #[test]
    fn match_limit_outside_the_tree_sitter_range_is_rejected() {
        let code = "fn main() {}\n";
        for limit in [0, MAX_MATCH_LIMIT + 1] {
            let result = highlight_events_with_options(
                code,
                Language::Rust,
                HighlightOptions::new().budget(Budget::new().match_limit(limit)),
            );
            assert_eq!(result, Err(HighlightError::InvalidMatchLimit(limit)));
        }
        assert!(highlight_events_with_options(
            code,
            Language::Rust,
            HighlightOptions::new().budget(Budget::new().match_limit(MAX_MATCH_LIMIT)),
        )
        .is_ok());
    }

    #[test]
    fn match_limit_reaches_the_rainbow_bracket_query() {
        // Every open bracket keeps a bracket-query match in progress until its
        // close arrives, so starving the cursor drops pairs from deep nesting.
        let code = format!("{}1{}\n", "(".repeat(8), ")".repeat(8));
        let render = |limit: u32| {
            highlight_events_with_options(
                &code,
                Language::Rust,
                HighlightOptions::new()
                    .rainbow_brackets(true)
                    .budget(Budget::new().match_limit(limit)),
            )
            .unwrap()
        };

        assert_ne!(render(1), render(DEFAULT_MATCH_LIMIT));
        assert_eq!(render(MAX_MATCH_LIMIT), render(DEFAULT_MATCH_LIMIT));
    }

    #[test]
    fn match_limit_does_not_change_output_on_ordinary_source() {
        let code = "fn main() { let xs = vec![1, 2, 3]; }\n";
        let default = highlight_events(code, Language::Rust).unwrap();
        let raised = highlight_events_with_options(
            code,
            Language::Rust,
            HighlightOptions::new().budget(Budget::new().match_limit(DEFAULT_MATCH_LIMIT * 4)),
        )
        .unwrap();

        assert_eq!(default, raised);
    }

    #[test]
    fn test_highlighter_without_theme() {
        let code = "fn main() {}";
        let highlighter = Highlighter::new(Language::Rust, None);
        let segments = highlighter.highlight(code).unwrap();

        assert!(!segments.is_empty(), "highlighting produced no segments");
        // Segments should have text but no styling
        for (style, _text) in &segments {
            assert_eq!(style.fg, None);
            assert_eq!(style.bg, None);
        }
    }

    #[test]
    fn test_highlighter_with_theme() {
        let code = "fn main() {}";
        let theme = themes::get("dracula").unwrap();
        let highlighter = Highlighter::new(Language::Rust, Some(theme));
        let segments = highlighter.highlight(code).unwrap();

        assert!(!segments.is_empty(), "highlighting produced no segments");

        // At least some segments should have styling
        let has_styling = segments.iter().any(|(style, _text)| style.fg.is_some());
        assert!(has_styling, "Expected at least some styled segments");
    }

    #[test]
    fn test_highlight_preserves_source_text() {
        let code = "fn main() { println!(\"Hello\"); }";
        let highlighter = Highlighter::new(Language::Rust, None);
        let segments = highlighter.highlight(code).unwrap();

        // Concatenating all segments should give back original code
        let reconstructed: String = segments.iter().map(|(_, text)| *text).collect();
        assert_eq!(reconstructed, code);
    }

    #[test]
    fn test_streaming_api() {
        let code = "let x = 42;";
        let mut segments = Vec::new();

        highlight_iter(
            code,
            Language::Rust,
            None,
            |text, language, range, scope, style| {
                segments.push((text.to_string(), language, range, scope, style.clone()));
                Ok::<_, std::io::Error>(())
            },
        )
        .unwrap();

        assert!(!segments.is_empty(), "highlighting produced no segments");

        // Check that ranges are valid and scopes are present
        for (text, language, range, _scope, _style) in &segments {
            assert_eq!(&code[range.clone()], text.as_str());
            assert_eq!(*language, Language::Rust);
        }
    }

    #[test]
    fn test_streaming_with_theme() {
        let code = "let x = 42;";
        let theme = themes::get("github_light").unwrap();
        let mut has_colors = false;
        let mut count = 0;

        highlight_iter(
            code,
            Language::Rust,
            Some(theme),
            |_text, _language, _range, _scope, style| {
                count += 1;
                if style.fg.is_some() {
                    has_colors = true;
                }
                Ok::<_, std::io::Error>(())
            },
        )
        .unwrap();

        assert!(count > 0, "Expected at least some segments");
        assert!(has_colors, "Expected at least some segments with colors");
    }

    fn iter_scopes(code: &str, options: HighlightOptions<'_, '_>) -> Vec<&'static str> {
        let mut scopes = Vec::new();
        highlight_iter_with_options(
            code,
            Language::Rust,
            None,
            options,
            |_text, _language, _range, scope, _style| {
                scopes.push(scope);
                Ok::<_, std::io::Error>(())
            },
        )
        .unwrap();
        scopes
    }

    #[test]
    fn highlight_iter_reports_rainbow_bracket_scopes_when_enabled() {
        let code = "fn main() { let x = (1); }";

        let plain = iter_scopes(code, HighlightOptions::default());
        assert!(plain.contains(&"punctuation.bracket"));
        assert!(!plain
            .iter()
            .any(|scope| scope.starts_with("punctuation.bracket.rainbow")));

        let rainbow = iter_scopes(code, HighlightOptions::new().rainbow_brackets(true));
        assert!(rainbow.contains(&"punctuation.bracket.rainbow.1"));
        assert!(rainbow.contains(&"punctuation.bracket.rainbow.2"));
    }

    #[test]
    fn highlight_iter_with_rainbow_brackets_preserves_source_text() {
        let code = "fn main() { let x = (1); }";
        let mut text = String::new();

        highlight_iter_with_options(
            code,
            Language::Rust,
            None,
            HighlightOptions::new().rainbow_brackets(true),
            |token, _language, range, _scope, _style| {
                assert_eq!(&code[range], token);
                text.push_str(token);
                Ok::<_, std::io::Error>(())
            },
        )
        .unwrap();

        assert_eq!(text, code);
    }

    #[test]
    fn highlight_events_keep_unwrapped_rainbow_depth() {
        let code = "let x = [[[[[[[0]]]]]]];";
        let events = highlight_events_with_options(
            code,
            Language::Rust,
            HighlightOptions::new().rainbow_brackets(true),
        )
        .unwrap();
        let depths = events
            .iter()
            .filter_map(|event| match event {
                CoreHighlightEvent::DecorationStart {
                    decoration: Decoration::RainbowBracket { depth },
                } => Some(*depth),
                _ => None,
            })
            .collect::<Vec<_>>();

        assert!(depths.contains(&6));
        assert_eq!(depths.iter().copied().max(), Some(6));
        assert!(!events.iter().any(|event| {
            event
                .scope()
                .is_some_and(|scope| scope.starts_with("punctuation.bracket.rainbow."))
        }));
    }

    #[test]
    fn test_empty_source() {
        let code = "";
        let highlighter = Highlighter::new(Language::Rust, None);
        let segments = highlighter.highlight(code).unwrap();

        assert!(segments.is_empty(), "empty source produced segments");
    }

    #[test]
    fn test_multiline_code() {
        let code = "fn main() {\n    println!(\"Hello\");\n}";
        let highlighter = Highlighter::new(Language::Rust, None);
        let segments = highlighter.highlight(code).unwrap();

        let reconstructed: String = segments.iter().map(|(_, text)| *text).collect();
        assert_eq!(reconstructed, code);
    }

    #[test]
    fn test_stateful_highlighter_supports_multiple_calls() {
        let highlighter = Highlighter::new(Language::Rust, None);

        let first = highlighter.highlight("fn first() {}\n").unwrap();
        let second = highlighter.highlight("let second = 2;\n").unwrap();

        let first_text: String = first.iter().map(|(_, text)| *text).collect();
        let second_text: String = second.iter().map(|(_, text)| *text).collect();

        assert_eq!(first_text, "fn first() {}\n");
        assert_eq!(second_text, "let second = 2;\n");
    }

    #[test]
    fn test_highlight_events_preserve_unicode_byte_ranges() {
        let code = "{\"emoji\": \"😀 café\"}";
        let events = highlight_events(code, Language::JSON).unwrap();

        let total_source_bytes = events
            .iter()
            .filter_map(|event| match event {
                CoreHighlightEvent::Source { start, end } => Some(end - start),
                _ => None,
            })
            .sum::<usize>();

        assert_eq!(total_source_bytes, code.len());
    }

    #[test]
    fn test_highlight_events_support_multiple_calls() {
        let first = highlight_events("{\"first\": 1}", Language::JSON).unwrap();
        let second = highlight_events("{\"second\": 2}", Language::JSON).unwrap();

        assert!(!first.is_empty(), "the first call produced no events");
        assert!(!second.is_empty(), "the second call produced no events");
    }

    #[test]
    fn options_compare_annotations_by_value_and_cancellation_by_identity() {
        use lumis_core::annotations::AnnotationRange;

        let annotation = || [Annotation::new(AnnotationRange::Offset(0..1), ()).unwrap()];
        // Separately allocated, equal contents: callers build these per render.
        let left = annotation();
        let right = annotation();
        assert_eq!(
            HighlightOptions::new().annotations(&left),
            HighlightOptions::new().annotations(&right)
        );

        let other = [Annotation::new(AnnotationRange::Offset(0..2), ()).unwrap()];
        assert_ne!(
            HighlightOptions::new().annotations(&left),
            HighlightOptions::new().annotations(&other)
        );

        // A flag is the caller's, and what it holds changes under them, so two
        // options share one only by pointing at it.
        let flag = AtomicUsize::new(0);
        let same = AtomicUsize::new(0);
        assert_eq!(
            HighlightOptions::new().cancellation(&flag),
            HighlightOptions::new().cancellation(&flag)
        );
        assert_ne!(
            HighlightOptions::new().cancellation(&flag),
            HighlightOptions::new().cancellation(&same)
        );
        assert_ne!(
            HighlightOptions::new().cancellation(&flag),
            HighlightOptions::new()
        );
    }

    #[test]
    fn a_run_of_one_scope_renders_as_one_span() {
        let events = highlight_events(&"[".repeat(64), Language::JSON).unwrap();

        // 64 unclosed brackets are 64 `punctuation.bracket` captures in a row.
        assert_eq!(events.len(), 3, "{events:?}");
        assert_eq!(events[0].scope(), Some("punctuation.bracket"));
        assert_eq!(events[1], CoreHighlightEvent::Source { start: 0, end: 64 });
        assert_eq!(events[2], CoreHighlightEvent::End);
    }

    #[test]
    fn a_cancelled_render_fails_instead_of_returning_a_short_document() {
        let flag = AtomicUsize::new(1);
        let options = HighlightOptions::new().cancellation(&flag);

        let result = highlight_events_with_options(&"[".repeat(64), Language::JSON, options);

        assert_eq!(result, Err(HighlightError::Cancelled));
    }

    #[test]
    fn a_render_nobody_cancels_still_completes() {
        let flag = AtomicUsize::new(0);
        let options = HighlightOptions::new().cancellation(&flag);

        let events = highlight_events_with_options("{\"a\": 1}", Language::JSON, options).unwrap();

        assert_ne!(events.len(), 0);
    }

    #[test]
    fn highlight_events_cover_source_contiguously() {
        let code = "fn main() {\n    println!(\"hi\");\n}\n";
        let events = highlight_events(code, Language::Rust).unwrap();

        let mut cursor = 0;
        for event in events {
            if let CoreHighlightEvent::Source { start, end } = event {
                assert_eq!(start, cursor);
                assert!(end >= start);
                cursor = end;
            }
        }

        assert_eq!(cursor, code.len());
    }
}
