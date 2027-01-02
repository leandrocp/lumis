//! Syntax highlighter powered by Tree-sitter and Neovim themes.
//!
//! ## Quick Start
//!
//! Highlight code in three steps: pick a formatter, configure it, format your code.
//!
//! ```rust
//! use lumis::{HtmlInlineBuilder, languages::Language, themes, formatters::Formatter};
//!
//! let code = "fn main() { println!(\"Hello, world!\"); }";
//! let theme = themes::get("dracula").unwrap();
//!
//! let formatter = HtmlInlineBuilder::new()
//!     .language(Language::Rust)
//!     .theme(Some(theme))
//!     .build()
//!     .unwrap();
//!
//! let mut output = Vec::new();
//! lumis::write_highlight(&mut output, code, formatter).unwrap();
//! let html = String::from_utf8(output).unwrap();
//! ```
//!
//! ### Alternative: Using `highlight()` and `write_highlight()`
//!
//! ```rust
//! use lumis::{highlight, HtmlInlineBuilder, languages::Language, themes};
//!
//! let code = "print('Hello')";
//! let theme = themes::get("dracula").unwrap();
//!
//! let formatter = HtmlInlineBuilder::new()
//!     .language(Language::Python)
//!     .theme(Some(theme))
//!     .build()
//!     .unwrap();
//!
//! let html = highlight(code, formatter);
//! ```
//!
//! For large outputs, use `write_highlight()` to stream directly to a writer:
//!
//! ```rust,no_run
//! use lumis::{write_highlight, TerminalBuilder, languages::Language};
//! use std::fs::File;
//!
//! # let code = "x = 1";
//! # let formatter = TerminalBuilder::new().language(Language::Python).build().unwrap();
//! let mut file = File::create("output.txt").unwrap();
//!
//! write_highlight(&mut file, code, formatter).unwrap();
//! ```
//!
//! ## Language Feature Flags
//!
//! By default, Lumis includes support for all languages, which can result in longer
//! compilation times. You can reduce compilation time and binary size by enabling only
//! the languages you need:
//!
//! ```sh
//! cargo add lumis --no-default-features --features lang-rust,lang-javascript,lang-bundle-web
//! ```
//!
//! Available features include per-language flags like `lang-rust`, `lang-javascript`,
//! `lang-html`, and bundle flags like `lang-bundle-common`, `lang-bundle-web`,
//! `lang-bundle-web-extra`, `lang-bundle-system`, `lang-bundle-backend`, and `lang-bundle-full`.
//!
//! Use `all-languages` to enable all language support:
//!
//! ```sh
//! cargo add lumis --features all-languages
//! ```
//!
//! ## Formatters
//!
//! | Formatter | Output | Use When |
//! |-----------|--------|----------|
//! | [`HtmlInlineBuilder`] | HTML with inline styles | Need standalone HTML, email, no external CSS |
//! | [`HtmlMultiThemesBuilder`] | HTML (inline) with multiple themes | Support light/dark mode, theme switching |
//! | [`HtmlLinkedBuilder`] | HTML with CSS classes | Multiple code blocks, custom styling |
//! | [`TerminalBuilder`] | ANSI escape codes | CLI tools, terminal output |
//! | [`BBCodeScopedBuilder`] | `BBCode` with highlight scope tags | Scope-aware `BBCode` parsers, BBCode-based platforms |
//!
//! See the [`formatters`] module for advanced features like line highlighting and custom formatters.
//!
//! ## Themes
//!
//! 120+ themes from popular Neovim colorschemes. Use with HTML inline and terminal formatters.
//!
//! ```rust
//! use lumis::themes;
//!
//! // Get a theme by name
//! let theme = themes::get("dracula").unwrap();
//!
//! // Or parse from string
//! let theme: themes::Theme = "catppuccin_mocha".parse().unwrap();
//! ```
//!
//! See the [`themes`] module for loading custom themes from JSON files.
//! Available themes are listed below.
//!
//! ## Languages available
//!
//! See [Languages](https://docs.lumis.sh/reference/languages) for every supported
//! language and the files each one detects.
//!
//! ## Themes available
//!
//! See [Themes](https://docs.lumis.sh/reference/themes) for every built-in
//! theme with the plugin it comes from and its license. [`themes::Theme::license`]
//! holds the same license at runtime.

#[path = "formatter/mod.rs"]
pub mod formatters;
#[deprecated(since = "0.7.0", note = "use `formatters` instead")]
pub use formatters as formatter;
pub mod highlight;
pub mod languages;
pub mod outline;
pub mod themes;

/// The Tree-sitter highlighter that runs the configurations returned by
/// [`LanguageConfig::config`](languages::LanguageConfig::config).
pub mod vendor {
    pub use lumis_wasm_runtime::tree_sitter_highlight;
}

/// Caller-provided semantic ranges for formatter event streams.
///
/// Annotations use UTF-8 offsets or zero-based line and byte-column
/// positions, and keep caller-owned data typed:
///
/// ```rust
/// use lumis::{HighlightOptions, Annotation};
///
/// #[derive(Debug)]
/// struct Change {
///     id: u64,
/// }
///
/// let annotations = [
///     Annotation::new(4..9, Change { id: 7 })?,
/// ];
/// let options = HighlightOptions::new().annotations(&annotations);
///
/// # let _ = options;
/// # Ok::<(), lumis::annotations::AnnotationError>(())
/// ```
pub mod annotations {
    pub use lumis_core::annotations::{Annotation, AnnotationError, AnnotationRange, Position};
}

/// Lumis-owned overlays the built-in formatters render.
///
/// An [`Annotation`] carries data only the caller understands, so the built-in
/// formatters skip it. A [`Decoration`](decorations::Decoration) carries data
/// Lumis owns, which is how line highlighting and rainbow brackets reach the
/// same event stream. Each line arrives as a
/// [`DecorationStart`](events::HighlightEvent::DecorationStart) carrying its
/// number and whether the caller asked for it to be highlighted, and the
/// matching [`DecorationEnd`](events::HighlightEvent::DecorationEnd) closes it.
/// A rainbow bracket instead carries its real zero-based nesting depth; the
/// built-in formatters cycle that value through their six theme scopes. A
/// changed word in a diff, emitted when
/// [`HighlightOptions::word_diff`](crate::HighlightOptions::word_diff) is on,
/// carries the [`DiffWordKind`](decorations::DiffWordKind) side it is on.
///
/// ```rust
/// use lumis::decorations::Decoration;
/// use lumis::events::HighlightEvent;
///
/// let event: HighlightEvent<'_, ()> = HighlightEvent::DecorationStart {
///     decoration: Decoration::Line { number: 3, highlighted: true },
/// };
///
/// assert!(matches!(
///     event,
///     HighlightEvent::DecorationStart {
///         decoration: Decoration::Line { number: 3, .. }
///     }
/// ));
/// ```
pub mod decorations {
    pub use lumis_core::decorations::DiffWordKind;
    pub use lumis_core::events::Decoration;
}

/// Options written after a Markdown code fence's language.
///
/// ````markdown
/// ```elixir highlight_lines="1,3-5" theme=github_dark
/// ````
///
/// [`parse_meta`](code_fence::parse_meta) reads the text after the language
/// into the options a formatter takes, and returns every name it does not
/// recognise so other tools can read their own.
///
/// ```rust
/// use lumis::code_fence::parse_meta;
/// use lumis::formatters::html_inline::HighlightLines;
/// use lumis::{languages::Language, themes, HtmlInlineBuilder};
///
/// let meta = parse_meta(r#"highlight_lines="2" theme=github_dark"#);
/// let theme = meta.theme.as_deref().and_then(|name| themes::get(name).ok());
/// let highlight_lines = meta.highlight_lines.map(|lines| HighlightLines {
///     lines,
///     ..HighlightLines::default()
/// });
///
/// let formatter = HtmlInlineBuilder::new()
///     .language(Language::PlainText)
///     .theme(theme)
///     .highlight_lines(highlight_lines)
///     .build()
///     .unwrap();
/// let html = lumis::highlight("one\ntwo\n", formatter);
///
/// assert!(html.contains("background-color: #0d1117"));
/// ```
pub mod code_fence {
    pub use lumis_core::code_fence::{parse_meta, CodeFenceMeta, MetaAttribute};
}

pub use lumis_core::events;
pub use lumis_core::highlights;

// Re-export helper modules from formatters for convenience
pub use formatters::ansi;
pub use formatters::html;

use crate::formatters::Formatter;
use lumis_core::annotations::compose_annotations;
use std::io::{self, Write};

// Re-export builders for easier access
pub use crate::formatters::{
    BBCodeScopedBuilder, HtmlInlineBuilder, HtmlLinkedBuilder, HtmlMultiThemesBuilder,
    TerminalBackground, TerminalBuilder,
};
pub use crate::highlight::{Budget, HighlightOptions};
pub use lumis_core::annotations::{Annotation, AnnotationError, AnnotationRange};
pub use lumis_core::formatter::BudgetExhausted;

/// Highlights source code and returns it as a string.
///
/// This is a convenience wrapper that calls the formatter and returns the result as a String.
/// For streaming to files or other writers, use [`write_highlight()`] instead.
///
/// # Arguments
///
/// * `source` - The source code to highlight.
/// * `formatter` - A configured formatter (e.g., from [`HtmlInlineBuilder`], [`TerminalBuilder`]).
/// # Panics
///
/// Panics if the formatter fails to format the source code or produces invalid UTF-8 output.
/// For fallible formatting, use [`write_highlight()`] instead.
///
/// # Examples
///
/// ```rust
/// use lumis::{highlight, HtmlInlineBuilder, languages::Language, themes};
///
/// let code = r#"fn main() { println!("Hello!"); }"#;
///
/// let formatter = HtmlInlineBuilder::new()
///     .language(Language::Rust)
///     .theme(Some(themes::get("onedark").unwrap()))
///     .build()
///     .unwrap();
///
/// let html = highlight(code, formatter);
/// ```
pub fn highlight<F>(source: &str, formatter: F) -> String
where
    F: Formatter<()>,
{
    highlight_with_options(source, formatter, HighlightOptions::new())
}

/// Highlights source code with per-operation options and returns it as a string.
///
/// Use this variant when supplying annotations or enabling rainbow brackets.
///
/// # Panics
///
/// Annotation ranges are checked against `source`, not at construction, so an
/// annotation reaching past the end of the source or landing inside a UTF-8
/// character panics here. Call
/// [`write_highlight_with_options`] instead to handle that as an error.
pub fn highlight_with_options<T, F>(
    source: &str,
    formatter: F,
    options: HighlightOptions<'_, '_, T>,
) -> String
where
    F: Formatter<T>,
{
    let mut buffer = Vec::new();
    write_highlight_with_options(&mut buffer, source, formatter, options)
        .unwrap_or_else(|error| panic!("could not highlight source: {error}"));
    String::from_utf8(buffer).expect("formatter produced invalid UTF-8")
}

/// Write syntax highlighted output directly to a writer.
///
/// This function writes highlighted output directly to any [`Write`] implementation,
/// which is more memory efficient for large outputs than [`highlight()`].
///
/// # Arguments
///
/// * `output` - The writer to send highlighted output to.
/// * `source` - The source code to highlight.
/// * `formatter` - A configured formatter.
/// # Examples
///
/// ```rust,no_run
/// use lumis::{write_highlight, HtmlInlineBuilder, languages::Language, themes};
/// use std::fs::File;
///
/// let code = "fn main() { }";
/// let formatter = HtmlInlineBuilder::new()
///     .language(Language::Rust)
///     .theme(Some(themes::get("onedark").unwrap()))
///     .build()
///     .unwrap();
///
/// let mut file = File::create("output.html")?;
/// write_highlight(&mut file, code, formatter)?;
/// # Ok::<(), std::io::Error>(())
/// ```
pub fn write_highlight<F>(output: &mut dyn Write, source: &str, formatter: F) -> io::Result<()>
where
    F: Formatter<()>,
{
    write_highlight_with_options(output, source, formatter, HighlightOptions::new())
}

/// Writes syntax highlighted output with per-operation options.
///
/// Use this variant when supplying annotations or enabling rainbow brackets.
pub fn write_highlight_with_options<T, F>(
    output: &mut dyn Write,
    source: &str,
    formatter: F,
    options: HighlightOptions<'_, '_, T>,
) -> io::Result<()>
where
    F: Formatter<T>,
{
    let (syntax_events, exceeded_match_limit) = match crate::highlight::highlight_events_for_render(
        source,
        formatter.language(),
        options,
    ) {
        Ok(reported) => reported,
        // A render that ran out of time stopped part way through parsing or
        // querying, so there is no tree to salvage and nothing to highlight
        // with. The text is still the caller's document, so it goes back whole
        // and unhighlighted rather than as an error.
        Err(crate::highlight::HighlightError::TimeLimit) => {
            return formatter.render_budgeted(
                source,
                &[crate::events::HighlightEvent::Source {
                    start: 0,
                    end: source.len(),
                }],
                output,
                BudgetExhausted::Time,
            );
        }
        Err(error) => return Err(io::Error::other(error)),
    };
    let events = compose_annotations(source, &syntax_events, options.annotation_items())
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidInput, error))?;

    // The document is highlighted, but tree-sitter dropped matches to stay
    // inside the limit, so some scopes are missing and only the cursor knew.
    if exceeded_match_limit {
        return formatter.render_budgeted(source, &events, output, BudgetExhausted::Matches);
    }

    formatter.render(source, &events, output)
}

/// List the named functions, methods, classes, types and top-level variables
/// `source` defines.
///
/// Definitions come in source order, each after the one around it, and
/// [`Definition::parent`](outline::Definition::parent) links the two. So the
/// last definition whose [`lines`](outline::Definition::lines) contain a line
/// is the innermost one there, and its parents complete the path:
///
/// ```rust
/// # #[cfg(feature = "lang-typescript")] {
/// use lumis::{languages::Language, outline};
///
/// let source = "class Store {\n  load() {\n    return 1;\n  }\n}\n";
/// let definitions = outline(source, Language::TypeScript).unwrap();
///
/// let mut path = Vec::new();
/// let mut next = definitions.iter().rposition(|definition| definition.lines.contains(&3));
/// while let Some(index) = next {
///     path.insert(0, definitions[index].name.as_str());
///     next = definitions[index].parent;
/// }
/// assert_eq!(path, ["Store", "load"]);
/// # }
/// ```
///
/// A function or class without a name of its own takes the one it is assigned
/// to, as in `const load = () => {}`. Assigned to a property, it takes the
/// property's name, except that `module.exports = function () {}` is named
/// `module.exports`. One that is only passed along, such as a callback, has no
/// name and is left out, and so is code in an injected language.
///
/// Variables are listed when they are declared outside every function and
/// block. A destructuring declaration is left out, because no one name covers
/// its value.
///
/// # Errors
///
/// Returns [`OutlineError::NoQuery`](outline::OutlineError::NoQuery) for a
/// language Lumis cannot outline yet, which is every language but Elixir, Go,
/// Java, JavaScript, Python, Rust, TSX and TypeScript, and for one whose Cargo
/// feature is disabled. [`has_outline`] answers that without a source. An empty
/// list means the source has no named definitions.
///
/// Returns the other errors instead of an outline with definitions missing.
pub fn outline(
    source: &str,
    language: languages::Language,
) -> Result<Vec<outline::Definition>, outline::OutlineError> {
    crate::outline::definitions(source, language)
}

/// Whether [`outline()`](crate::outline()) has a query for `language`.
///
/// Nothing is parsed or compiled, so this is cheap to ask for every file before
/// outlining any. It is `false` for plain text, and for a language whose Cargo
/// feature is disabled.
///
/// ```rust
/// # #[cfg(feature = "lang-typescript")] {
/// use lumis::{has_outline, languages::Language};
///
/// assert!(has_outline(Language::TypeScript));
/// assert!(!has_outline(Language::guess(Some("notes.txt"), "")));
/// # }
/// ```
pub fn has_outline(language: languages::Language) -> bool {
    crate::outline::query(language).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::languages::Language;

    fn test_theme() -> themes::Theme {
        themes::from_json(
            r##"{
                "name": "test_theme",
                "appearance": "dark",
                "revision": "test",
                "highlights": {
                    "normal": {"fg": "#c6d0f6", "bg": "#303447"},
                    "character": {"fg": "#81c8bf"},
                    "comment": {"fg": "#949cbc"},
                    "comment.documentation": {"fg": "#949cbc"},
                    "constant": {"fg": "#ef9f77"},
                    "function": {"fg": "#8caaef"},
                    "function.call": {"fg": "#8caaef"},
                    "keyword": {"fg": "#ca9ee7"},
                    "keyword.function": {"fg": "#ca9ee7"},
                    "module": {"fg": "#e5c891"},
                    "number": {"fg": "#ef9f77"},
                    "operator": {"fg": "#99d1dc"},
                    "punctuation.bracket": {"fg": "#949cbc"},
                    "punctuation.delimiter": {"fg": "#949cbc"},
                    "string": {"fg": "#a6d18a"},
                    "string.special.symbol": {"fg": "#eebebf"}
                }
            }"##,
        )
        .unwrap()
    }

    #[test]
    fn test_write_highlight() {
        let code = r"const = 1";

        let expected = r#"<pre class="lumis" style="color: #c6d0f6; background-color: #303447;"><code class="language-javascript" translate="no" tabindex="0"><span class="l-line" data-line="1"><span style="color: #ca9ee7;">const</span> <span style="color: #99d1dc;">=</span> <span style="color: #ef9f77;">1</span></span></code></pre>"#;

        let mut buffer = Vec::new();

        let formatter = HtmlInlineBuilder::default()
            .language(Language::JavaScript)
            .theme(Some(test_theme()))
            .build()
            .unwrap();

        write_highlight(&mut buffer, code, formatter).unwrap();

        let result = String::from_utf8(buffer).unwrap();

        assert_eq!(result, expected);
    }

    #[test]
    fn test_highlight_html_inline() {
        let code = r#"defmodule Foo do
  @moduledoc """
  Test Module
  """

  @projects ["Phoenix", "MDEx"]

  def projects, do: @projects
end
"#;

        let expected = r#"<pre class="lumis" style="color: #c6d0f6; background-color: #303447;"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span style="color: #ca9ee7;">defmodule</span> <span style="color: #e5c891;">Foo</span> <span style="color: #ca9ee7;">do</span></span>
<span class="l-line" data-line="2">  <span style="color: #99d1dc;"><span style="color: #949cbc;"><span style="color: #949cbc;">@moduledoc</span> <span style="color: #949cbc;">&quot;&quot;&quot;</span></span></span></span>
<span class="l-line" data-line="3"><span style="color: #99d1dc;"><span style="color: #949cbc;"><span style="color: #949cbc;">  Test Module</span></span></span></span>
<span class="l-line" data-line="4"><span style="color: #99d1dc;"><span style="color: #949cbc;"><span style="color: #949cbc;">  &quot;&quot;&quot;</span></span></span></span>
<span class="l-line" style="display: inline-block; width: 100%; min-height: 1lh; vertical-align: top;" data-line="5"></span>
<span class="l-line" data-line="6">  <span style="color: #99d1dc;"><span style="color: #ef9f77;">@<span style="color: #8caaef;"><span style="color: #ef9f77;">projects <span style="color: #949cbc;">[</span><span style="color: #a6d18a;">&quot;Phoenix&quot;</span><span style="color: #949cbc;">,</span> <span style="color: #a6d18a;">&quot;MDEx&quot;</span><span style="color: #949cbc;">]</span></span></span></span></span></span>
<span class="l-line" style="display: inline-block; width: 100%; min-height: 1lh; vertical-align: top;" data-line="7"></span>
<span class="l-line" data-line="8">  <span style="color: #ca9ee7;">def</span> <span style="color: #8caaef;">projects</span><span style="color: #949cbc;">,</span> <span style="color: #eebebf;">do: </span><span style="color: #99d1dc;"><span style="color: #ef9f77;">@<span style="color: #ef9f77;">projects</span></span></span></span>
<span class="l-line" data-line="9"><span style="color: #ca9ee7;">end</span></span></code></pre>"#;

        let formatter = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .theme(Some(test_theme()))
            .build()
            .unwrap();

        let result = highlight(code, formatter);

        assert_eq!(result, expected);
    }

    #[test]
    fn test_highlight_html_inline_include_highlights() {
        let code = r"defmodule Foo do
  @lang :elixir
end
";

        let expected = r#"<pre class="lumis" style="color: #c6d0f6; background-color: #303447;"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span data-highlight="keyword.function" style="color: #ca9ee7;">defmodule</span> <span data-highlight="module" style="color: #e5c891;">Foo</span> <span data-highlight="keyword.function" style="color: #ca9ee7;">do</span></span>
<span class="l-line" data-line="2">  <span data-highlight="operator" style="color: #99d1dc;"><span data-highlight="constant" style="color: #ef9f77;">@<span data-highlight="function.call" style="color: #8caaef;"><span data-highlight="constant" style="color: #ef9f77;">lang <span data-highlight="string.special.symbol" style="color: #eebebf;">:elixir</span></span></span></span></span></span>
<span class="l-line" data-line="3"><span data-highlight="keyword" style="color: #ca9ee7;">end</span></span></code></pre>"#;

        let formatter = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .include_highlights(true)
            .theme(Some(test_theme()))
            .build()
            .unwrap();

        let result = highlight(code, formatter);

        assert_eq!(result, expected);
    }

    #[test]
    fn test_highlight_html_inline_preserves_curly_braces() {
        let code = "{:ok, char: '{'}";
        let expected = r#"<pre class="lumis" style="color: #c6d0f6; background-color: #303447;"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span style="color: #949cbc;">{</span><span style="color: #eebebf;">:ok</span><span style="color: #949cbc;">,</span> <span style="color: #eebebf;">char: </span><span style="color: #81c8bf;">&#39;{&#39;</span><span style="color: #949cbc;">}</span></span></code></pre>"#;

        let formatter = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .theme(Some(test_theme()))
            .build()
            .unwrap();

        let result = highlight(code, formatter);

        assert_eq!(result, expected);
    }

    #[test]
    fn test_highlight_html_linked() {
        let code = r#"defmodule Foo do
  @moduledoc """
  Test Module
  """

  @projects ["Phoenix", "MDEx"]

  def projects, do: @projects
end
"#;

        let expected = r#"<pre class="lumis"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span class="l-keyword-function">defmodule</span> <span class="l-module">Foo</span> <span class="l-keyword-function">do</span></span>
<span class="l-line" data-line="2">  <span class="l-operator"><span class="l-comment-documentation"><span class="l-comment">@moduledoc</span> <span class="l-comment">&quot;&quot;&quot;</span></span></span></span>
<span class="l-line" data-line="3"><span class="l-operator"><span class="l-comment-documentation"><span class="l-comment">  Test Module</span></span></span></span>
<span class="l-line" data-line="4"><span class="l-operator"><span class="l-comment-documentation"><span class="l-comment">  &quot;&quot;&quot;</span></span></span></span>
<span class="l-line" data-line="5"></span>
<span class="l-line" data-line="6">  <span class="l-operator"><span class="l-constant">@<span class="l-function-call"><span class="l-constant">projects <span class="l-punctuation-bracket">[</span><span class="l-string">&quot;Phoenix&quot;</span><span class="l-punctuation-delimiter">,</span> <span class="l-string">&quot;MDEx&quot;</span><span class="l-punctuation-bracket">]</span></span></span></span></span></span>
<span class="l-line" data-line="7"></span>
<span class="l-line" data-line="8">  <span class="l-keyword-function">def</span> <span class="l-function">projects</span><span class="l-punctuation-delimiter">,</span> <span class="l-string-special-symbol">do: </span><span class="l-operator"><span class="l-constant">@<span class="l-constant">projects</span></span></span></span>
<span class="l-line" data-line="9"><span class="l-keyword">end</span></span></code></pre>"#;

        let formatter = HtmlLinkedBuilder::default()
            .language(Language::Elixir)
            .build()
            .unwrap();

        let result = highlight(code, formatter);

        assert_eq!(result, expected);
    }

    #[test]
    fn test_highlight_html_linked_preserves_curly_braces() {
        let code = "{:ok, char: '{'}";
        let expected = r#"<pre class="lumis"><code class="language-elixir" translate="no" tabindex="0"><span class="l-line" data-line="1"><span class="l-punctuation-bracket">{</span><span class="l-string-special-symbol">:ok</span><span class="l-punctuation-delimiter">,</span> <span class="l-string-special-symbol">char: </span><span class="l-character">&#39;{&#39;</span><span class="l-punctuation-bracket">}</span></span></code></pre>"#;

        let formatter = HtmlLinkedBuilder::default()
            .language(Language::Elixir)
            .build()
            .unwrap();

        let result = highlight(code, formatter);

        assert_eq!(result, expected);
    }

    #[test]
    fn test_guess_language_by_file_name() {
        let code = "foo = 1";
        let formatter = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .theme(themes::get("catppuccin_frappe").ok())
            .build()
            .unwrap();

        let result = highlight(code, formatter);
        assert!(result.contains("language-elixir"));
    }

    #[test]
    fn test_guess_language_by_file_extension() {
        let code1 = "# Title";
        let formatter1 = HtmlInlineBuilder::default()
            .language(Language::Markdown)
            .theme(themes::get("catppuccin_frappe").ok())
            .build()
            .unwrap();

        let result = highlight(code1, formatter1);
        assert!(result.contains("language-markdown"));

        let code2 = "foo = 1";
        let formatter2 = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .theme(themes::get("catppuccin_frappe").ok())
            .build()
            .unwrap();

        let result = highlight(code2, formatter2);
        assert!(result.contains("language-elixir"));
    }

    #[test]
    fn test_guess_language_by_shebang() {
        let code = "#!/usr/bin/env elixir";
        let formatter = HtmlInlineBuilder::default()
            .language(Language::Elixir)
            .theme(themes::get("catppuccin_frappe").ok())
            .build()
            .unwrap();

        let result = highlight(code, formatter);
        assert!(result.contains("language-elixir"));
    }

    #[test]
    fn test_fallback_to_plain_text() {
        let code = "source code";
        let formatter = HtmlInlineBuilder::default()
            .language(Language::PlainText)
            .theme(themes::get("catppuccin_frappe").ok())
            .build()
            .unwrap();

        let result = highlight(code, formatter);
        assert!(result.contains("language-plaintext"));
    }

    #[test]
    fn test_highlight_terminal() {
        let code = "puts 'Hello from Ruby!'";
        let formatter = TerminalBuilder::default()
            .language(Language::Ruby)
            .theme(themes::get("dracula").ok())
            .build()
            .unwrap();

        let ansi = highlight(code, formatter);

        assert!(ansi.contains("[38;2;241;250;140m'Hello from Ruby!'"));
    }

    #[test]
    fn test_formatter_option_with_header() {
        let code = "fn main() { println!(\"Hello\"); }";

        // Test HtmlInline with header
        let inline_formatter = HtmlInlineBuilder::default()
            .language(Language::Rust)
            .header(Some(formatter::HtmlElement {
                open_tag: "<div class=\"code-container\">".to_string(),
                close_tag: "</div>".to_string(),
            }))
            .build()
            .unwrap();

        let inline_result = highlight(code, inline_formatter);

        assert!(inline_result.starts_with("<div class=\"code-container\">"));
        assert!(inline_result.ends_with("</div>"));
        assert!(inline_result.contains("<pre class=\"lumis\">"));

        // Test HtmlLinked with header
        let linked_formatter = HtmlLinkedBuilder::default()
            .language(Language::Rust)
            .header(Some(formatter::HtmlElement {
                open_tag: "<section class=\"code-section\">".to_string(),
                close_tag: "</section>".to_string(),
            }))
            .build()
            .unwrap();

        let linked_result = highlight(code, linked_formatter);

        assert!(linked_result.starts_with("<section class=\"code-section\">"));
        assert!(linked_result.ends_with("</section>"));
        assert!(linked_result.contains("<pre class=\"lumis\">"));
    }
}
