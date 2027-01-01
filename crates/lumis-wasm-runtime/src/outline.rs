//! Outline queries: the named definitions of a parsed document.
//!
//! A query captures a whole definition as `@definition.<kind>` and its name as
//! `@name`. `@ignore` on a name leaves it out. Callers own the cache their
//! compiled [`OutlineQuery`] lives in.

use crate::tree_sitter_highlight::Interrupt;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::{ControlFlow, Range, RangeInclusive};
use streaming_iterator::StreamingIterator;
use thiserror::Error;
use tree_sitter::{
    Language, Node, Query, QueryCursor, QueryCursorOptions, QueryError, QueryErrorKind, QueryMatch,
};

/// What a [`Definition`] defines.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
#[non_exhaustive]
pub enum DefinitionKind {
    Class,
    Enum,
    Function,
    Interface,
    /// A function that belongs to a class, an interface or an object.
    Method,
    /// A namespace or a module.
    Module,
    /// A type alias.
    Type,
    /// A variable declared outside every function, whose value is not a function
    /// or a class.
    Variable,
}

impl DefinitionKind {
    const ALL: [Self; 8] = [
        Self::Class,
        Self::Enum,
        Self::Function,
        Self::Interface,
        Self::Method,
        Self::Module,
        Self::Type,
        Self::Variable,
    ];

    /// The kind's lowercase name, such as `"function"`.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Class => "class",
            Self::Enum => "enum",
            Self::Function => "function",
            Self::Interface => "interface",
            Self::Method => "method",
            Self::Module => "module",
            Self::Type => "type",
            Self::Variable => "variable",
        }
    }
}

/// One named definition.
#[derive(Clone, Debug, Eq, PartialEq)]
#[non_exhaustive]
pub struct Definition {
    /// The name as the source spells it, such as `load`, `#secret` or
    /// `[Symbol.iterator]`.
    pub name: String,
    pub kind: DefinitionKind,
    /// The UTF-8 bytes the definition covers, from its first decorator or its
    /// own first word. An `export` before it is not part of it.
    pub range: Range<usize>,
    /// The one-based lines the whole definition covers.
    pub lines: RangeInclusive<usize>,
    /// The index of the innermost definition around this one.
    pub parent: Option<usize>,
    /// Whether the definition contains a syntax error. Its range is then a
    /// guess, and so is what it appears to enclose.
    pub has_error: bool,
}

/// Why a source has no outline.
#[derive(Clone, Debug, Eq, Error, PartialEq)]
#[non_exhaustive]
pub enum OutlineError {
    /// Lumis has no outline query for this language.
    #[error("no outline query for language '{0}'")]
    NoQuery(String),

    /// The parser failed without running out of time.
    #[error("parser returned no tree for language '{0}'")]
    ParseFailed(String),

    /// The source took longer than
    /// [`DEFAULT_TIME_LIMIT`](crate::tree_sitter_highlight::DEFAULT_TIME_LIMIT).
    #[error("outline ran out of its time limit")]
    TimeLimit,

    /// The source kept more than
    /// [`DEFAULT_MATCH_LIMIT`](crate::tree_sitter_highlight::DEFAULT_MATCH_LIMIT)
    /// query matches in progress, so definitions would be missing.
    #[error("outline ran out of its match limit")]
    MatchLimit,
}

/// A compiled outline query.
#[derive(Debug)]
pub struct OutlineQuery {
    query: Query,
    captures: Vec<Capture>,
}

#[derive(Clone, Copy, Debug)]
enum Capture {
    Name,
    Definition(DefinitionKind),
    Ignore,
    Other,
}

impl OutlineQuery {
    /// Compile `source` against `grammar`.
    ///
    /// # Errors
    /// Fails when the grammar rejects the query, or when a `@definition.*`
    /// capture is not a [`DefinitionKind`].
    pub fn new(grammar: &Language, source: &str) -> Result<Self, QueryError> {
        let query = Query::new(grammar, source)?;
        let captures = query
            .capture_names()
            .iter()
            .map(|name| capture(name))
            .collect::<Result<_, _>>()?;
        Ok(Self { query, captures })
    }

    /// Where the name `query_match` leaves out starts.
    fn ignored(&self, query_match: &QueryMatch<'_, '_>) -> Option<usize> {
        query_match
            .captures()
            .iter()
            .find(|found| matches!(self.captures[found.index as usize], Capture::Ignore))
            .map(|found| found.node.start_byte())
    }

    /// The definition `query_match` found, keyed by where its name starts.
    fn definition(
        &self,
        query_match: &QueryMatch<'_, '_>,
        source: &str,
    ) -> Option<(usize, Definition)> {
        let mut name = None;
        let mut definition: Option<(DefinitionKind, Node<'_>, Node<'_>)> = None;
        let mut has_error = false;
        for found in query_match.captures() {
            match self.captures[found.index as usize] {
                Capture::Name => name = Some(found.node),
                Capture::Definition(kind) => {
                    let first = definition.map_or(found.node, |(_, first, _)| first);
                    definition = Some((kind, first, found.node));
                    has_error |= found.node.has_error();
                }
                Capture::Ignore | Capture::Other => {}
            }
        }
        let (name, (kind, first, last)) = (name?, definition?);
        Some((
            name.start_byte(),
            Definition {
                name: source[name.byte_range()].to_string(),
                kind,
                range: first.start_byte()..last.end_byte(),
                lines: first.start_position().row + 1..=last.end_position().row + 1,
                parent: None,
                has_error,
            },
        ))
    }
}

fn capture(name: &str) -> Result<Capture, QueryError> {
    match name {
        "name" => return Ok(Capture::Name),
        "ignore" => return Ok(Capture::Ignore),
        _ => {}
    }
    let Some(wanted) = name.strip_prefix("definition.") else {
        return Ok(Capture::Other);
    };
    DefinitionKind::ALL
        .into_iter()
        .find(|kind| kind.as_str() == wanted)
        .map(Capture::Definition)
        .ok_or_else(|| QueryError {
            row: 0,
            column: 0,
            offset: 0,
            message: name.to_string(),
            kind: QueryErrorKind::Capture,
        })
}

/// What one outline query produced, and whether the match limit bound it.
pub struct Definitions {
    /// Every definition, in source order with a parent before its children.
    pub definitions: Vec<Definition>,
    /// The cursor dropped matches at the limit, so definitions may be missing.
    pub exceeded_match_limit: bool,
}

/// Run `query` over `root`, bounded by `interrupt`.
///
/// Two matches that name the same node are one definition. The wider one is
/// kept, and of two that cover the same source, the one whose pattern comes
/// first. An interrupted run returns what it found so far.
#[must_use]
pub fn definitions_within(
    query: &OutlineQuery,
    root: Node<'_>,
    source: &str,
    match_limit: u32,
    interrupt: Interrupt<'_>,
) -> Definitions {
    let mut cursor = QueryCursor::new();
    cursor.set_match_limit(match_limit);
    let mut stopped = |_: &tree_sitter::QueryCursorState| {
        if interrupt.stopped().is_some() {
            ControlFlow::Break(())
        } else {
            ControlFlow::Continue(())
        }
    };
    let mut matches = cursor.matches_with_options(
        &query.query,
        root,
        source.as_bytes(),
        QueryCursorOptions::new().progress_callback(&mut stopped),
    );

    let mut by_name = BTreeMap::new();
    let mut ignored = BTreeSet::new();
    while let Some(query_match) = matches.next() {
        ignored.extend(query.ignored(query_match));
        let Some((name, definition)) = query.definition(query_match, source) else {
            continue;
        };
        let rank = (definition.range.len(), Reverse(query_match.pattern_index));
        if by_name.get(&name).is_none_or(|(kept, _)| *kept < rank) {
            by_name.insert(name, (rank, definition));
        }
    }
    drop(matches);

    by_name.retain(|name, _| !ignored.contains(name));

    Definitions {
        definitions: nest(by_name.into_values().map(|(_, found)| found).collect()),
        exceeded_match_limit: cursor.did_exceed_match_limit(),
    }
}

/// Order `definitions` and point each at the innermost one around it.
fn nest(mut definitions: Vec<Definition>) -> Vec<Definition> {
    definitions.sort_by_key(|definition| (definition.range.start, Reverse(definition.range.end)));
    let mut open: Vec<usize> = Vec::new();
    for index in 0..definitions.len() {
        let end = definitions[index].range.end;
        while open
            .last()
            .is_some_and(|&outer| definitions[outer].range.end < end)
        {
            open.pop();
        }
        definitions[index].parent = open.last().copied();
        open.push(index);
    }
    definitions
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each match stays in progress until its object closes.
    const OBJECTS: &str = r#"(object (pair key: (_) @name) "}") @definition.method"#;

    fn json() -> Language {
        tree_sitter_json::LANGUAGE.into()
    }

    #[test]
    fn an_unknown_kind_fails_to_compile() {
        assert!(OutlineQuery::new(&json(), OBJECTS).is_ok());
        let error = OutlineQuery::new(&json(), "(pair key: (_) @name) @definition.gizmo")
            .expect_err("gizmo is not a kind");
        assert_eq!(error.message, "definition.gizmo");
    }

    #[test]
    fn a_spent_match_limit_is_reported() {
        let source = r#"{"a": {"b": {"c": {"d": 1}}}}"#;
        let mut parser = tree_sitter::Parser::new();
        parser.set_language(&json()).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let query = OutlineQuery::new(&json(), OBJECTS).unwrap();
        let run =
            |limit| definitions_within(&query, tree.root_node(), source, limit, Interrupt::none());

        let generous = run(64);
        assert!(!generous.exceeded_match_limit);
        assert_eq!(generous.definitions.len(), 4);
        assert!(run(1).exceeded_match_limit);
    }
}
