//! Outline queries: the named definitions of a parsed document.
//!
//! A query captures a whole definition as `@definition.<kind>` and its name as
//! `@name`. `@ignore` on a name leaves it out. `@container` is the type a
//! definition belongs to when that type is not around it. `@doc` is a node that
//! documents the definition below it. Callers own the cache their compiled
//! [`OutlineQuery`] lives in.

use crate::tree_sitter_highlight::Interrupt;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::{ControlFlow, Range, RangeInclusive};
use streaming_iterator::StreamingIterator;
use thiserror::Error;
use tree_sitter::{Language, Node, Query, QueryCursor, QueryCursorOptions, QueryError, QueryMatch};

/// What a [`Definition`] defines.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
#[non_exhaustive]
pub enum DefinitionKind {
    Class,
    /// A value the language itself calls a constant, such as a Rust or Go
    /// `const`, or a Java enum constant with a body. A JavaScript `const` is a
    /// [`Variable`](Self::Variable).
    Constant,
    Enum,
    /// A function, or a macro that is called like one.
    Function,
    /// An implementation of a type or an interface, such as a Rust `impl` or an
    /// Elixir `defimpl`. Its name can repeat the name of what it implements.
    Impl,
    /// An interface, a trait or a protocol.
    Interface,
    /// A function that belongs to a type, an implementation or an object.
    Method,
    /// A namespace or a module.
    Module,
    /// A struct or a union.
    Struct,
    /// A type alias, or a named type that no other kind describes.
    Type,
    /// A variable declared outside every function, whose value is not a function
    /// or a class.
    Variable,
    /// A kind this version of Lumis has no name for. The definition's other
    /// fields are right. Only an outline query released after this version, and
    /// loaded at run time, produces one.
    Unknown,
}

impl DefinitionKind {
    const NAMED: [Self; 11] = [
        Self::Class,
        Self::Constant,
        Self::Enum,
        Self::Function,
        Self::Impl,
        Self::Interface,
        Self::Method,
        Self::Module,
        Self::Struct,
        Self::Type,
        Self::Variable,
    ];

    /// The kind's lowercase name, such as `"function"`.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Class => "class",
            Self::Constant => "constant",
            Self::Enum => "enum",
            Self::Function => "function",
            Self::Impl => "impl",
            Self::Interface => "interface",
            Self::Method => "method",
            Self::Module => "module",
            Self::Struct => "struct",
            Self::Type => "type",
            Self::Variable => "variable",
            Self::Unknown => "unknown",
        }
    }

    fn from_name(name: &str) -> Self {
        Self::NAMED
            .into_iter()
            .find(|kind| kind.as_str() == name)
            .unwrap_or(Self::Unknown)
    }
}

/// One named definition.
#[derive(Clone, Debug, Eq, PartialEq)]
#[non_exhaustive]
pub struct Definition {
    /// The name as the source spells it, such as `load`, `#secret` or
    /// `[Symbol.iterator]`.
    pub name: String,
    /// The UTF-8 bytes the name covers, inside [`range`](Self::range).
    pub name_range: Range<usize>,
    pub kind: DefinitionKind,
    /// The UTF-8 bytes the definition covers, from its first decorator or its
    /// own first word. An `export` before it is not part of it, except for a
    /// default export without a name, which is named `default`.
    pub range: Range<usize>,
    /// The one-based lines the whole definition covers.
    pub lines: RangeInclusive<usize>,
    /// The one-based lines directly above [`lines`](Self::lines) that hold only
    /// the definition's comments, or the attributes an Elixir definition has.
    /// Neither `lines` nor [`range`](Self::range) contains them.
    pub doc_lines: Option<RangeInclusive<usize>>,
    /// The index of the innermost definition around this one.
    pub parent: Option<usize>,
    /// The name of the type this definition belongs to, when the source declares
    /// it outside that type: `ByAge` for the Go method `func (a *ByAge) Len()`.
    /// The type can be in another file.
    pub container: Option<String>,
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

#[derive(Clone, Copy, Debug, PartialEq)]
enum Capture {
    Name,
    Definition(DefinitionKind),
    Container,
    Doc,
    Ignore,
    Other,
}

impl OutlineQuery {
    /// Compile `source` against `grammar`.
    ///
    /// A `@definition.*` capture that names no [`DefinitionKind`] still finds
    /// its definitions, as [`DefinitionKind::Unknown`], because a query can be
    /// newer than the runtime that loads it.
    ///
    /// # Errors
    /// Fails when the grammar rejects the query.
    pub fn new(grammar: &Language, source: &str) -> Result<Self, QueryError> {
        let query = Query::new(grammar, source)?;
        let captures = query
            .capture_names()
            .iter()
            .map(|name| capture(name))
            .collect();
        Ok(Self { query, captures })
    }

    /// The `@definition.*` captures that name no [`DefinitionKind`].
    pub fn unknown_kinds(&self) -> impl Iterator<Item = &str> {
        self.query
            .capture_names()
            .iter()
            .zip(&self.captures)
            .filter(|(_, capture)| matches!(capture, Capture::Definition(DefinitionKind::Unknown)))
            .map(|(name, _)| *name)
    }

    /// The node `query_match` captured as `wanted`.
    fn captured<'tree>(
        &self,
        query_match: &QueryMatch<'_, 'tree>,
        wanted: Capture,
    ) -> Option<Node<'tree>> {
        query_match
            .captures()
            .iter()
            .find(|found| self.captures[found.index as usize] == wanted)
            .map(|found| found.node)
    }

    fn definition(&self, query_match: &QueryMatch<'_, '_>, source: &str) -> Option<Definition> {
        let mut name = None;
        let mut definition: Option<(DefinitionKind, Node<'_>, Node<'_>)> = None;
        let mut container = None;
        let mut has_error = false;
        for found in query_match.captures() {
            match self.captures[found.index as usize] {
                Capture::Name => name = Some(found.node),
                Capture::Definition(kind) => {
                    let first = definition.map_or(found.node, |(_, first, _)| first);
                    definition = Some((kind, first, found.node));
                    has_error |= found.node.has_error();
                }
                Capture::Container => container = Some(source[found.node.byte_range()].to_string()),
                Capture::Doc | Capture::Ignore | Capture::Other => {}
            }
        }
        let (name, (kind, first, last)) = (name?, definition?);
        Some(Definition {
            name: source[name.byte_range()].to_string(),
            name_range: name.byte_range(),
            kind,
            range: first.start_byte()..last.end_byte(),
            lines: first.start_position().row + 1..=last.end_position().row + 1,
            doc_lines: None,
            parent: None,
            container,
            has_error,
        })
    }
}

fn capture(name: &str) -> Capture {
    match name {
        "name" => Capture::Name,
        "container" => Capture::Container,
        "doc" => Capture::Doc,
        "ignore" => Capture::Ignore,
        _ => name
            .strip_prefix("definition.")
            .map_or(Capture::Other, |kind| {
                Capture::Definition(DefinitionKind::from_name(kind))
            }),
    }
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
    let mut docs = Vec::new();
    while let Some(query_match) = matches.next() {
        ignored.extend(
            query
                .captured(query_match, Capture::Ignore)
                .map(|name| name.start_byte()),
        );
        docs.extend(query.captured(query_match, Capture::Doc));
        let Some(definition) = query.definition(query_match, source) else {
            continue;
        };
        let name = definition.name_range.start;
        let rank = (definition.range.len(), Reverse(query_match.pattern_index));
        if by_name.get(&name).is_none_or(|(kept, _)| *kept < rank) {
            by_name.insert(name, (rank, definition));
        }
    }
    drop(matches);

    by_name.retain(|name, _| !ignored.contains(name));
    let mut definitions = nest(by_name.into_values().map(|(_, found)| found).collect());
    docs.sort_by_key(Node::start_byte);
    document(&mut definitions, root, &docs);

    Definitions {
        definitions,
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

/// Give each definition the docs directly above it. Of several definitions that
/// start on one line, the first takes them.
fn document(definitions: &mut [Definition], root: Node<'_>, docs: &[Node<'_>]) {
    let documented = documented_nodes(root, docs);
    let mut above = documented.iter().peekable();
    for definition in definitions {
        let line = *definition.lines.start();
        while above.next_if(|found| found.line < line).is_some() {}
        let found = above
            .next_if(|found| found.line == line && found.range.contains(&definition.range.start));
        definition.doc_lines = found.map(|found| found.first_doc_line..=line - 1);
    }
}

/// A node with docs on the lines directly above it.
struct Documented {
    range: Range<usize>,
    line: usize,
    first_doc_line: usize,
}

/// The nodes that follow a run of `docs` among their siblings, in source order.
///
/// A run starts its line, unlike a comment behind code, and no line is between
/// two of its docs or below the last one. `docs` is in source order. Only
/// the nodes around a doc are visited, each one once, because asking a node for
/// its sibling takes longer the more siblings it has.
fn documented_nodes(root: Node<'_>, docs: &[Node<'_>]) -> Vec<Documented> {
    let mut documented = Vec::new();
    let mut docs = docs.iter().peekable();
    let mut cursor = root.walk();
    // The rows of the docs so far, and the one the code before this node ends on.
    let mut run: Option<RangeInclusive<usize>> = None;
    let mut row_before = None;

    while docs.peek().is_some() || run.is_some() {
        let node = cursor.node();
        let row = node.start_position().row;
        let above = run.take().filter(|run| row <= run.end() + 1);

        if docs.next_if(|doc| doc.id() == node.id()).is_some() {
            run = above
                .map(|run| *run.start())
                .or((row_before < Some(row)).then_some(row))
                .map(|first| first..=last_row(node));
            while docs
                .next_if(|inside| inside.start_byte() < node.end_byte())
                .is_some()
            {}
        } else {
            let above = above.filter(|run| *run.start() < row);
            documented.extend(above.map(|run| Documented {
                range: node.byte_range(),
                line: row + 1,
                first_doc_line: run.start() + 1,
            }));
            let holds_a_doc = docs
                .peek()
                .is_some_and(|doc| doc.start_byte() < node.end_byte());
            if holds_a_doc && cursor.goto_first_child() {
                continue;
            }
        }

        row_before = Some(last_row(node));
        while !cursor.goto_next_sibling() {
            run = None;
            if !cursor.goto_parent() {
                return documented;
            }
        }
    }
    documented
}

/// The row `node` ends on. A Rust doc comment contains its line ending, which
/// does not put it on the next row.
fn last_row(node: Node<'_>) -> usize {
    let (start, end) = (node.start_position(), node.end_position());
    if end.column == 0 && end.row > start.row {
        end.row - 1
    } else {
        end.row
    }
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
    fn a_query_lists_the_kinds_it_cannot_name() {
        let query = |source| OutlineQuery::new(&json(), source).unwrap();
        assert_eq!(query(OBJECTS).unknown_kinds().count(), 0);
        let newer = query("(pair key: (_) @name) @definition.gizmo");
        assert!(newer.unknown_kinds().eq(["definition.gizmo"]));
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
