//! The named definitions in a source file.

use crate::highlight::parse_interruptible;
use crate::languages::{Language, LanguageConfig, OUTLINE_QUERIES};
use lumis_wasm_runtime::outline::{definitions_within, OutlineQuery};
pub use lumis_wasm_runtime::outline::{Definition, DefinitionKind};
use lumis_wasm_runtime::tree_sitter_highlight::{
    Deadline, HighlightConfiguration, Interrupt, DEFAULT_MATCH_LIMIT, DEFAULT_TIME_LIMIT,
};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};
use thiserror::Error;
use tree_sitter::Parser;

/// Why [`outline`] has no outline to return.
#[derive(Clone, Debug, Eq, Error, PartialEq)]
#[non_exhaustive]
pub enum OutlineError {
    /// Lumis has no outline query for this language.
    #[error("no outline query for language '{0}'")]
    NoQuery(String),

    /// The parser failed without running out of time.
    #[error("parser returned no tree for language '{0}'")]
    ParseFailed(String),

    /// The source took longer than [`DEFAULT_TIME_LIMIT`].
    #[error("outline ran out of its time limit")]
    TimeLimit,

    /// The source kept more than [`DEFAULT_MATCH_LIMIT`] query matches in
    /// progress, so definitions would be missing.
    #[error("outline ran out of its match limit")]
    MatchLimit,
}

// Shared by every thread, because compiling one takes longer than outlining most
// files.
static QUERIES: Mutex<BTreeMap<&str, Arc<OutlineQuery>>> = Mutex::new(BTreeMap::new());

thread_local! {
    static PARSER: RefCell<Parser> = RefCell::new(Parser::new());
}

/// List the named functions, methods, classes, types and top-level variables
/// `source` defines.
///
/// Definitions come in source order, each after the one around it, and
/// [`Definition::parent`] links the two. So the last definition whose
/// [`lines`](Definition::lines) contain a line is the innermost one there, and
/// its parents complete the path:
///
/// ```rust
/// # #[cfg(feature = "lang-typescript")] {
/// use lumis::{languages::Language, outline::outline};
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
/// Returns [`OutlineError::NoQuery`] for a language Lumis cannot outline yet,
/// which is every language but JavaScript, TypeScript and TSX, and for one whose
/// Cargo feature is disabled. An empty list means the source has no named
/// definitions.
///
/// Returns the other errors instead of an outline with definitions missing.
pub fn outline(source: &str, language: Language) -> Result<Vec<Definition>, OutlineError> {
    let config = language.config();
    let (_, query_source) = OUTLINE_QUERIES
        .iter()
        .find(|(name, _)| *name == config.language_name)
        .ok_or_else(|| OutlineError::NoQuery(language.id_name().to_string()))?;
    let query = compiled(config, query_source);

    // Starts after the query is compiled, which is not the document's cost.
    let deadline = Deadline::in_ms(DEFAULT_TIME_LIMIT);
    let interrupt = Interrupt::none().deadline(&deadline);
    let tree = PARSER
        .with_borrow_mut(|parser| parse_interruptible(parser, &config.language, source, interrupt));
    if interrupt.stopped().is_some() {
        return Err(OutlineError::TimeLimit);
    }
    let tree = tree.ok_or_else(|| OutlineError::ParseFailed(language.id_name().to_string()))?;

    let found = definitions_within(
        &query,
        tree.root_node(),
        source,
        DEFAULT_MATCH_LIMIT,
        interrupt,
    );
    if interrupt.stopped().is_some() {
        return Err(OutlineError::TimeLimit);
    }
    if found.exceeded_match_limit {
        return Err(OutlineError::MatchLimit);
    }
    Ok(found.definitions)
}

fn compiled(config: &'static HighlightConfiguration, source: &str) -> Arc<OutlineQuery> {
    let mut queries = QUERIES.lock().unwrap_or_else(PoisonError::into_inner);
    let query = queries.entry(&config.language_name).or_insert_with(|| {
        let query = OutlineQuery::new(&config.language, source)
            .unwrap_or_else(|error| panic!("{} outline query: {error}", config.language_name));
        Arc::new(query)
    });
    Arc::clone(query)
}
