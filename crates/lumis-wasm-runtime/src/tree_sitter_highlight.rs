// Cognitive complexity is not enforced here, for the same reason `next` is in
// `.lizard-whitelist`: this file tracks upstream, and the local deltas listed
// below are the only ones it should carry.
#![allow(clippy::cognitive_complexity)]
// Vendored from tree-sitter `crates/highlight/src/highlight.rs`.
//
// Shared by Lumis runtimes. The only change Lumis fundamentally needs is
// language-aware highlight events so injected-language layers keep the grammar that
// produced each scope in the event stream itself.
//
// Current local deltas:
// - `HighlightEvent::HighlightStart` carries `language: String`
// - `String::from_utf8_lossy` is used where upstream uses newer tree-sitter helpers
// - Only exclude named children from injections like nvim (https://github.com/leandrocp/lumis/issues/429)
// - `#offset!` is applied to injection ranges and highlight capture ranges, which upstream
//   ignores entirely. nvim-treesitter queries rely on it to strip delimiters (backticks,
//   `${`/`}`, code-fence lines) before the injected grammar sees the text. Neovim applies it
//   in both places: `highlighter.lua` -> `get_range`, and `languagetree.lua` ->
//   `get_node_ranges` -> `get_range`. Note the stale TODO at `languagetree.lua:1087` claiming
//   injections do not support offsets; the code above it does.
//   A same-row offset may reach its own newline, which `(#offset! @c 0 1 0 1)` in the diff
//   injection queries needs to keep joined hunk lines apart, and no further, so the byte and
//   the point keep describing one place. Neovim clamps to neither.
// - Queries inheriting `html_tags` run to completion through `matches` and replay their captures
//   (`CaptureStream`) instead of streaming `captures`, which keeps every finished match buffered
//   behind an element whose `(element … (text))` pattern is still open, makes a capture pass
//   quadratic in that element's size, and under a match limit evicts that element's own match.
//   Other queries retain `next_capture` order, which cannot be reconstructed from finished
//   matches in general. Eager collection removes upstream's `_QueryCaptures` transmute of the
//   streaming cursor in both cases.
// - `Highlighter` carries a query match limit, settable per highlighter
// - The cancellation flag reaches the query cursor, not just the parser and the event loop.
//   A layer collects every capture before it can yield one event, so upstream's
//   per-event check is unreachable until that finishes, and a caller that timed out
//   still waits for it. That is nearly the whole render on a document where query work
//   dominates: 100,000 unclosed `[` spend 8.2s of 8.2s inside `next_capture`.
//   The combined-injection pass needs the same callback and must reject partial results
//   before resolving languages, or it can keep scanning and loading after interruption.
// - `Interrupt` replaces upstream's `Option<&AtomicUsize>` so a render can also carry a
//   deadline, which is the only bound that holds when cost does not track input size.
//   It reports which one fired: `Error::Cancelled` or `Error::TimeLimit`. The deadline is
//   a `Deadline` the caller can push forward mid-walk rather than a plain `Instant`,
//   because the injection callback loads and compiles languages the document named, and
//   charging that to the render makes the first document to inject a cold language come
//   back plain for a reason that has nothing to do with the document.
// - `Highlighter::exceeded_match_limit` aggregates `QueryCursor::did_exceed_match_limit`
//   across layers. Upstream drops matches at the limit and says nothing, so a document
//   highlighted with scopes missing is indistinguishable from one that had few.
// - An interrupted parse resets the parser. tree-sitter resumes a stopped parse on the
//   next call, and these parsers are pooled and reused, so the render after an
//   interrupted one would otherwise continue that document under its own fresh clock.
//   Upstream has no test for this because upstream's callers do not reuse a parser
//   after cancelling one.
//   A missing tree without an interrupt is `ParseFailed`, because a Wasm scanner
//   can trap without the caller cancelling or exhausting its time limit.
// - `@injection.filename` resolves an injected language from a path, as Neovim's
//   `LanguageTree:_get_injection` does through `vim.filetype.match`. It sits beside the
//   `injection.language` capture it is an alternative to, and is the only reason this file
//   references `lumis_core`. Upstream has no equivalent, so the diff hunk injection queries
//   cannot work without it. The path ends at the first tab, because the diff grammar's
//   `filename` node includes the timestamp `diff -u` writes after one.
// - `injection.combined` joins the matches of one pattern that name the same language, as
//   Neovim's `add_injection` keys its regions by language and pattern. Upstream keys them by
//   pattern alone and parses every match in the last language named, so a diff of a Python
//   file and an Elixir file read the Python as Elixir.
// - Every `@injection.content` capture of a match joins one injected document, as Neovim's
//   `LanguageTree:_get_injection` adds each content node of a match to the same region.
//   Upstream keeps only the last, so nvim-treesitter's ecma queries, which capture each
//   `string_fragment` of `` html`<div>${a}</div>` `` around its substitutions, would parse
//   `</div>` alone as an erroneous end tag. A pattern whose content capture repeats, as in
//   `[(string_fragment) @injection.content (template_substitution)]+`, is read from
//   `matches` in the combined-injections pass but still makes one layer per match. The
//   capture stream also reports each shorter prefix of the repetition as its own match,
//   which would stack one layer per prefix; Neovim reads injections from `iter_matches`.
// - The combined-injections query is a `deep_clone` of the main query with every pattern but
//   the combined injections disabled, where upstream compiles `injection_query` a second time.
//   Injections come first in the concatenated source, so their pattern and capture indices are
//   the same in both. Almost all of `Query::new` is `ts_query__analyze_patterns` walking the
//   grammar's parse table, so the second compile was a fifth of Elixir's load (107 ms to 88 ms).
// - `Highlighter::highlight` wraps the iterator in `NestedHighlights`, so every `HighlightEnd`
//   closes the span it belongs to. Upstream lets an injected layer's span overlap a parent
//   layer's span without nesting in it, which happens wherever a combined injection's node
//   covers a gap the injection left out: in a diff hunk, an injected node runs across the
//   `+`/`-` markers. Its ends are anonymous, so every reader of the stream, the HTML renderer
//   in this file included, closes the wrong span and drops the parent's scope from the rest of
//   the line. `emit_event` records which layer produced each start and end, by its tree's root
//   node, and the adapter closes that layer's innermost span, reopening any span another layer
//   opened inside it before the next text or start. Within one layer the order is upstream's.
// - `Highlighter::set_byte_ranges` limits a highlight to some bytes, which then come out as
//   they do from the whole source. Upstream cannot: its one cursor runs over the whole tree,
//   and a cursor given a byte range drops the definitions outside it, so references to them
//   take the wrong highlight. `CaptureStream::collect_ranges` therefore queries each range for
//   every pattern and the tree up to the last range for the locals patterns that open a scope
//   or define a name, and merges the two. It also queries the first byte of every node that
//   starts before a range and reaches into it, because the cursor leaves those captures out,
//   and starts each query at the end of the sibling before, because a pattern can match two
//   siblings. A definition outside the ranges takes its highlight from patterns that were not
//   run on it, so `definition_highlight` looks it up when a reference first resolves to it,
//   one `DEFINITION_BLOCK` at a time. A layer is queried whole instead when the ranges would
//   cost more, by `BYTES_PER_WORK`: before the first query from how many there are and the
//   bytes they cover, and after each from the work they report, projected over those left.
//   Injections outside the ranges are neither resolved nor parsed. A combined injection is
//   still found over the whole tree, and parsed whole when a range meets any byte from its
//   first content to its last. `NestedHighlights` closes open spans where a range ends and
//   reopens them where the next one starts. Two things can differ from the whole source: a
//   match with captures on two nodes is not dropped when a later pattern takes the one outside
//   the ranges, and an `#offset!` that moves a highlight out of its node and into a range is
//   missed. Matching them exactly takes a query of the whole layer. No shipped highlight has
//   such an offset, and comparing 460,000 lines of real diffs found no color the first changed.
// - `Highlighter::highlight` sorts the layers it starts with. `HighlightIterLayer::new` returns
//   the combined injections in pattern order, and upstream's `sort_layers` places only the
//   first layer, so one that starts before its neighbour waits behind it and its highlights
//   arrive after their text. Diff has two combined patterns, and a file that mixed `diff -u`
//   and `git diff` blocks lost the colors of whole hunks.
// - `HighlightConfiguration` is `Send + Sync` on `target_os = "wasi"`. tree-sitter implements
//   both for `Language` only outside `target_family = "wasm"`, a cfg meant for the browser,
//   which also catches `wasm32-wasip1-threads`, where the C library is linked as on native
//   targets. Without it `lumis` cannot hold its statically linked grammars in `LazyLock`
//   statics there. Upstream has no such statics, so it never meets this.
// - A module-level `allow` holds the workspace lint levels off this file. Upstream is not
//   written to them, and restyling it to satisfy `clippy::pedantic` would grow the diff for
//   nothing. Lumis code in here is still reviewed against those lints by hand.
//
// Synced against upstream v0.27.0. Of the 25 hunks upstream landed on this file between
// v0.26.13 and v0.27.0, one reaches here: `QueryMatch::captures` became a method, so the
// field reads below are calls. The rest do not apply. Upstream's let-chains and `#[expect]`
// attributes arrived with its move to edition 2024, which this crate is not on, and the
// `#[expect]`s are moot under the module-level `allow` above. Its `_QueryCaptures` and
// `_QueryMatch` transmute changes land on the streaming-cursor code `CaptureStream` already
// replaced. Its `encoding: Option<u32>` parameter threads UTF-16 through `highlight`, which
// this file's callers, which hand it `&str`, have no use for; taking it would widen the
// public signature for a capability Lumis does not offer. Its
// `Error::InvalidLanguage(LanguageError)` is a better message worth adopting whenever the
// error type is next touched, left alone here to keep the sync minimal.
//
// When touching this file, prefer minimizing the diff against upstream rather than extending it,
// and add what you did to the list above in the same change. The list is the only record of why
// this file differs, so an undocumented edit is what makes the next upstream sync guesswork.
//
// Reference:
// https://github.com/tree-sitter/tree-sitter/blob/master/crates/highlight/src/highlight.rs
#![allow(clippy::all, clippy::pedantic, dead_code, elided_lifetimes_in_paths)]

use std::{
    cell::Cell,
    cmp::Reverse,
    collections::{BinaryHeap, HashMap, HashSet, VecDeque},
    mem, ops, str,
    sync::{
        atomic::{AtomicUsize, Ordering},
        LazyLock, OnceLock,
    },
    time::{Duration, Instant},
};

use streaming_iterator::StreamingIterator;
use thiserror::Error;
use tree_sitter::{
    CaptureQuantifier, Language, Node, ParseOptions, Parser, Point, Query, QueryCapture,
    QueryCursor, QueryCursorOptions, QueryError, QueryPredicateArg, Range, Tree,
};

const CANCELLATION_CHECK_INTERVAL: usize = 100;
const BUFFER_HTML_RESERVE_CAPACITY: usize = 10 * 1024;
const BUFFER_LINES_RESERVE_CAPACITY: usize = 1000;

/// Default bound on the number of in-progress query matches.
///
/// `capture_list_pool_acquire` walks the whole pool looking for a free capture
/// list, and the pool grows up to this bound, so a pattern that stays in
/// progress across a large subtree makes every capture cost as much as there
/// are matches open. Queries that replay a layer's captures from its finished
/// matches do not reach that state, because the pool then holds only the
/// matches genuinely in progress; every other query relies on this bound to
/// stay linear. Reported upstream as
/// <https://github.com/tree-sitter/tree-sitter/issues/5951>.
///
/// The bound also decides when tree-sitter starts discarding matches, which it
/// does silently. What fills the pool on the replay path is one match per
/// pattern per level of nesting, not document length, so this leaves room for
/// several hundred levels where documents in the wild nest tens. A 9 MB source
/// highlights identically at this bound and at 65536; a document nested eight
/// hundred levels deep does not. Raise it for one of those, at the cost above.
pub const DEFAULT_MATCH_LIMIT: u32 = 8192;

/// How long a render may take by default, in milliseconds.
///
/// Five seconds is about five megabytes of ordinary source and roughly a
/// hundred times what the slowest file in `samples/` needs, so a document that
/// reaches it is not a large document but a pathological one. Callers serving
/// requests will want less; callers rendering one file at a time will not
/// notice it.
pub const DEFAULT_TIME_LIMIT: u64 = 5_000;

/// Largest match limit accepted here. tree-sitter takes any `u32` and its Rust
/// binding documents `1..=65536`, though nothing in the C library enforces
/// either bound; this keeps callers inside the documented range.
pub const MAX_MATCH_LIMIT: u32 = 65536;

static STANDARD_CAPTURE_NAMES: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    vec![
        "attribute",
        "boolean",
        "carriage-return",
        "comment",
        "comment.documentation",
        "constant",
        "constant.builtin",
        "constructor",
        "constructor.builtin",
        "embedded",
        "error",
        "escape",
        "function",
        "function.builtin",
        "keyword",
        "markup",
        "markup.bold",
        "markup.heading",
        "markup.italic",
        "markup.link",
        "markup.link.url",
        "markup.list",
        "markup.list.checked",
        "markup.list.numbered",
        "markup.list.unchecked",
        "markup.list.unnumbered",
        "markup.quote",
        "markup.raw",
        "markup.raw.block",
        "markup.raw.inline",
        "markup.strikethrough",
        "module",
        "number",
        "operator",
        "property",
        "property.builtin",
        "punctuation",
        "punctuation.bracket",
        "punctuation.delimiter",
        "punctuation.special",
        "string",
        "string.escape",
        "string.regexp",
        "string.special",
        "string.special.symbol",
        "tag",
        "type",
        "type.builtin",
        "variable",
        "variable.builtin",
        "variable.member",
        "variable.parameter",
    ]
    .into_iter()
    .collect()
});

/// Indicates which highlight should be applied to a region of source code.
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub struct Highlight(pub usize);

/// Represents the reason why syntax highlighting failed.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum Error {
    #[error("Cancelled")]
    Cancelled,
    #[error("Time limit exhausted")]
    TimeLimit,
    #[error("Invalid language")]
    InvalidLanguage,
    #[error("parser returned no tree for language '{0}'")]
    ParseFailed(String),
    #[error("Match limit {0} is outside 1..=65536")]
    InvalidMatchLimit(u32),
    #[error("Unknown error")]
    Unknown,
}

/// Represents a single step in rendering a syntax-highlighted document.
///
/// Modified from upstream to include language context in `HighlightStart`.
#[derive(Clone, Debug)]
pub enum HighlightEvent {
    Source {
        start: usize,
        end: usize,
    },
    HighlightStart {
        highlight: Highlight,
        /// The language name this highlight belongs to (e.g., "markdown", "elixir").
        language: String,
    },
    HighlightEnd,
}

/// Contains the data needed to highlight code written in a particular language.
///
/// This struct is immutable and can be shared between threads.
pub struct HighlightConfiguration {
    pub language: Language,
    pub language_name: String,
    pub query: Query,
    combined_injections_query: Option<Query>,
    /// The locals patterns that open a scope or define a name, compiled when a
    /// highlight limited to byte ranges first needs them.
    definitions_query: OnceLock<Option<Query>>,
    locals_pattern_index: usize,
    highlights_pattern_index: usize,
    highlight_indices: Vec<Option<Highlight>>,
    non_local_variable_patterns: Vec<bool>,
    injection_content_capture_index: Option<u32>,
    injection_language_capture_index: Option<u32>,
    injection_filename_capture_index: Option<u32>,
    local_scope_capture_index: Option<u32>,
    local_def_capture_index: Option<u32>,
    local_def_value_capture_index: Option<u32>,
    local_ref_capture_index: Option<u32>,
    replay_captures_from_matches: bool,
    /// `(#offset! @capture start_row start_col end_row end_col)` per pattern and capture.
    offsets: HashMap<(usize, u32), [i64; 4]>,
}

// SAFETY: `Language` is the only field that is not `Send + Sync` on WASI, and
// only because tree-sitter withholds those impls from every `target_family =
// "wasm"` target for the single-threaded browser build. On WASI tree-sitter's C
// library is linked as on native targets, where `Language` is `Send + Sync`:
// a statically linked grammar is a pointer to immutable tables.
#[cfg(target_os = "wasi")]
unsafe impl Send for HighlightConfiguration {}
#[cfg(target_os = "wasi")]
unsafe impl Sync for HighlightConfiguration {}

/// An `@injection.content` capture together with its `#offset!`-adjusted range.
#[derive(Clone, Copy)]
struct InjectionContent<'a> {
    node: Node<'a>,
    range: Range,
}

/// Applies Neovim's `#offset!` directive to a node's range.
///
/// The four deltas are added to `(start_row, start_col, end_row, end_col)` as in
/// Neovim. Lumis keeps the original range when the adjusted endpoints cannot be
/// represented safely. Tree-sitter columns are byte offsets within a row, so a
/// same-row shift is a plain byte shift; a row shift has to walk to the target line.
fn apply_range_offset(node: Node, offset: [i64; 4], source: &[u8]) -> Range {
    offset_range(node.range(), offset, source)
}

/// The range arithmetic of [`apply_range_offset`], on a range rather than a node,
/// so `fixtures/offset-directive.json` can pin Neovim-compatible results and
/// Lumis's invalid-range safety policy across both runtimes.
fn offset_range(original: Range, offset: [i64; 4], source: &[u8]) -> Range {
    let start = shift_point(
        source,
        original.start_byte,
        original.start_point,
        offset[0],
        offset[1],
    );
    let end = shift_point(
        source,
        original.end_byte,
        original.end_point,
        offset[2],
        offset[3],
    );

    match (start, end) {
        (Some((start_byte, start_point)), Some((end_byte, end_point)))
            if start_byte <= end_byte
                && is_utf8_boundary(source, start_byte)
                && is_utf8_boundary(source, end_byte) =>
        {
            Range {
                start_byte,
                start_point,
                end_byte,
                end_point,
            }
        }
        // Event byte ranges must be ordered UTF-8 slice boundaries.
        _ => original,
    }
}

fn is_utf8_boundary(source: &[u8], byte: usize) -> bool {
    byte == source.len()
        || source
            .get(byte)
            .is_some_and(|value| value & 0b1100_0000 != 0b1000_0000)
}

/// Shifts one endpoint by `row_delta` rows and `column_delta` byte columns.
fn shift_point(
    source: &[u8],
    byte: usize,
    point: Point,
    row_delta: i64,
    column_delta: i64,
) -> Option<(usize, Point)> {
    let row = add_offset_delta(point.row, row_delta)?;
    let column = add_offset_delta(point.column, column_delta)?;

    // A column one past the end addresses that line's newline, which
    // `(#offset! @c 0 1 0 1)` in the diff injection queries depends on: the marker
    // column is dropped and the newline is kept, so joined hunk lines still parse
    // as separate lines. Stopping at the newline rather than at the document end
    // keeps the byte and the point describing one place. Neovim clamps to neither
    // and will return a point whose row no longer holds its byte.
    let same_row = row_delta == 0;
    let line_start = if same_row {
        byte.checked_sub(point.column)?
    } else {
        // Neovim adds the column delta to the endpoint's own column whatever the
        // row delta is, so the column survives the row shift.
        line_start_byte(source, byte, point, row)?
    };
    let line_length = source
        .get(line_start..)?
        .iter()
        .position(|byte| *byte == b'\n')
        .unwrap_or(source.len() - line_start);
    if column > line_length + usize::from(same_row && line_start + line_length < source.len()) {
        return None;
    }
    let byte = line_start.checked_add(column)?;
    Some((byte, Point::new(row, column)))
}

fn add_offset_delta(value: usize, delta: i64) -> Option<usize> {
    let value = i128::try_from(value).ok()?;
    usize::try_from(value + i128::from(delta)).ok()
}

/// The four numeric operands of `#offset!`.
///
/// Neovim reads exactly `pred[3]` through `pred[6]` and never looks further, so
/// an omitted operand is zero and anything after the fourth is untouched —
/// including a non-numeric one. Operands use `LuaJIT`'s numeric-string coercion;
/// values that cannot form an integral Tree-sitter point make the directive
/// unusable instead of reaching range arithmetic.
fn parse_offset_operands(deltas: &[&str]) -> Option<[i64; 4]> {
    let mut offset = [0i64; 4];
    for (slot, value) in offset.iter_mut().zip(deltas) {
        *slot = parse_offset_delta(value)?;
    }
    Some(offset)
}

fn parse_query_offset_operands(deltas: &[QueryPredicateArg]) -> Option<[i64; 4]> {
    let mut offset = [0i64; 4];
    for (slot, value) in offset.iter_mut().zip(deltas) {
        *slot = match value {
            QueryPredicateArg::String(value) => parse_offset_delta(value)?,
            QueryPredicateArg::Capture(capture) => i64::from(*capture) + 1,
        };
    }
    Some(offset)
}

const MAX_EXACT_OFFSET: f64 = 9_007_199_254_740_991.0;
const MAX_LUA_EXPONENT: &str = "1048575";

fn parse_offset_delta(value: &str) -> Option<i64> {
    let value = value.trim_ascii();
    if value.is_empty() {
        return None;
    }

    let unsigned = value.strip_prefix(['+', '-']).unwrap_or(value);
    let parsed = if unsigned.starts_with("0b") || unsigned.starts_with("0B") {
        parse_binary_integer(value)?
    } else if unsigned.starts_with("0x") || unsigned.starts_with("0X") {
        parse_hex_float(value)?
    } else {
        if !is_decimal_float(value) {
            return None;
        }
        value.parse::<f64>().ok()?
    };

    (parsed.is_finite()
        && parsed.fract() == 0.0
        && (-MAX_EXACT_OFFSET..=MAX_EXACT_OFFSET).contains(&parsed))
    .then_some(parsed as i64)
}

fn parse_binary_integer(value: &str) -> Option<f64> {
    let (sign, value) = if let Some(value) = value.strip_prefix('-') {
        (-1.0, value)
    } else {
        (1.0, value.strip_prefix('+').unwrap_or(value))
    };
    let value = value
        .strip_prefix("0b")
        .or_else(|| value.strip_prefix("0B"))?;
    if value.is_empty() {
        return None;
    }

    let mut result = 0.0;
    for byte in value.bytes() {
        result = result * 2.0
            + match byte {
                b'0' => 0.0,
                b'1' => 1.0,
                _ => return None,
            };
    }
    Some(sign * result)
}

fn is_decimal_float(value: &str) -> bool {
    let value = value.strip_prefix(['+', '-']).unwrap_or(value);
    let (mantissa, exponent) = value.find(['e', 'E']).map_or((value, None), |index| {
        (&value[..index], Some(&value[index + 1..]))
    });

    if exponent.is_some_and(|exponent| !is_lua_exponent(exponent)) || mantissa.contains(['e', 'E'])
    {
        return false;
    }

    let mut parts = mantissa.split('.');
    let before = parts.next().unwrap_or_default();
    let after = parts.next();
    if parts.next().is_some() {
        return false;
    }

    let before_is_digits = before.bytes().all(|byte| byte.is_ascii_digit());
    let after_is_digits = after.is_none_or(|part| part.bytes().all(|byte| byte.is_ascii_digit()));
    before_is_digits
        && after_is_digits
        && (!before.is_empty() || after.is_some_and(|part| !part.is_empty()))
}

fn is_signed_decimal(value: &str) -> bool {
    let value = value.strip_prefix(['+', '-']).unwrap_or(value);
    !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit())
}

fn is_lua_exponent(value: &str) -> bool {
    if !is_signed_decimal(value) {
        return false;
    }
    let value = value
        .strip_prefix(['+', '-'])
        .unwrap_or(value)
        .trim_start_matches('0');
    value.len() < MAX_LUA_EXPONENT.len()
        || (value.len() == MAX_LUA_EXPONENT.len() && value <= MAX_LUA_EXPONENT)
}

fn parse_hex_float(value: &str) -> Option<f64> {
    let (negative, value) = if let Some(value) = value.strip_prefix('-') {
        (true, value)
    } else {
        (false, value.strip_prefix('+').unwrap_or(value))
    };
    let value = value
        .strip_prefix("0x")
        .or_else(|| value.strip_prefix("0X"))?;
    let (mantissa, exponent) = value.find(['p', 'P']).map_or((value, None), |index| {
        (&value[..index], Some(&value[index + 1..]))
    });
    if mantissa.contains(['p', 'P']) || exponent.is_some_and(|value| !is_lua_exponent(value)) {
        return None;
    }

    let mut significand = 0u128;
    let mut binary_exponent =
        i64::from(exponent.map_or(Some(0), |value| value.parse::<i32>().ok())?);
    let mut seen_point = false;
    let mut inexact = false;
    let mut digits = 0;
    for byte in mantissa.bytes() {
        if byte == b'.' {
            if seen_point {
                return None;
            }
            seen_point = true;
            continue;
        }

        let digit = u128::from(char::from(byte).to_digit(16)?);
        digits += 1;
        if significand >> 124 == 0 {
            significand = (significand << 4) | digit;
        } else {
            binary_exponent += 4;
            inexact |= digit != 0;
        }
        if seen_point {
            binary_exponent -= 4;
        }
    }
    if digits == 0 {
        return None;
    }

    if significand == 0 {
        return Some(if negative { -0.0 } else { 0.0 });
    }
    significand |= u128::from(inexact);

    let mut bits = rounded_hex_f64_bits(significand, binary_exponent);
    if negative {
        bits |= 1 << 63;
    }
    Some(f64::from_bits(bits))
}

fn rounded_hex_f64_bits(mut significand: u128, mut exponent: i64) -> u64 {
    const SIGNIFICAND_BITS: i64 = 52;
    const MIN_SUBNORMAL_EXPONENT: i64 = -1074;
    const INFINITY_BITS: u128 = 0x7ff << SIGNIFICAND_BITS;

    let mut round_bits = i64::from(significand.ilog2()) - SIGNIFICAND_BITS;
    if exponent < MIN_SUBNORMAL_EXPONENT - round_bits {
        round_bits = MIN_SUBNORMAL_EXPONENT - exponent;
    }
    exponent += round_bits;

    if round_bits > 0 {
        if round_bits == 1 {
            significand <<= 1;
        } else if round_bits > 2 {
            significand = if round_bits - 2 < 128 {
                let shift = u32::try_from(round_bits - 2).expect("bounded significand shift");
                (significand >> shift) | u128::from(significand.trailing_zeros() < shift)
            } else {
                1
            };
        }

        let trailing = (significand & 0b111) as u32;
        significand >>= 2;
        significand += u128::from((0b1100_1000_u8 >> trailing) & 1);
    } else if round_bits < 0 {
        significand <<= u32::try_from(-round_bits).expect("bounded significand shift");
    }

    let encoded_exponent = u128::try_from(exponent - MIN_SUBNORMAL_EXPONENT)
        .expect("rounded exponent is representable")
        << SIGNIFICAND_BITS;
    significand
        .checked_add(encoded_exponent)
        .filter(|bits| *bits < INFINITY_BITS)
        .unwrap_or(INFINITY_BITS) as u64
}

/// Byte offset of the first character of `target_row`, walking from a known anchor.
fn line_start_byte(source: &[u8], byte: usize, point: Point, target_row: usize) -> Option<usize> {
    let mut cursor = byte.checked_sub(point.column)?;
    let mut row = point.row;

    while row < target_row {
        let newline = source.get(cursor..)?.iter().position(|b| *b == b'\n')?;
        cursor += newline + 1;
        row += 1;
    }
    while row > target_row {
        // `cursor` sits on a line start, so step back over that newline and find the
        // start of the line before it.
        let previous = cursor.checked_sub(1)?;
        cursor = source
            .get(..previous)?
            .iter()
            .rposition(|b| *b == b'\n')
            .map_or(0, |index| index + 1);
        row -= 1;
    }
    Some(cursor)
}

/// Performs syntax highlighting, recognizing a given list of highlight names.
///
/// For the best performance `Highlighter` values should be reused between
/// syntax highlighting calls. A separate highlighter is needed for each thread that
/// is performing highlighting.
pub struct Highlighter {
    pub parser: Parser,
    cursors: Vec<QueryCursor>,
    match_limit: u32,
    record_parsed_layers: bool,
    parsed_layers: Vec<ParsedLayer>,
    exceeded_match_limit: bool,
    byte_ranges: Option<Vec<ops::Range<usize>>>,
}

/// A syntax tree produced while highlighting a host or injected language.
pub struct ParsedLayer {
    pub tree: Tree,
    pub language: String,
    pub ranges: Vec<Range>,
    pub depth: usize,
}

/// Converts a general-purpose syntax highlighting iterator into a sequence of lines of HTML.
///
/// Modified from upstream to track language with highlights and pass to callback.
pub struct HtmlRenderer {
    pub html: Vec<u8>,
    pub line_offsets: Vec<u32>,
    carriage_return_highlight: Option<Highlight>,
    // The offset in `self.html` of the last carriage return.
    last_carriage_return: Option<usize>,
}

#[derive(Debug)]
struct LocalDef<'a> {
    name: &'a str,
    value_range: ops::Range<usize>,
    highlight: Option<Highlight>,
    /// The node, while its highlight captures are not in the stream and have not
    /// been looked up.
    outside: Option<Node<'a>>,
}

#[derive(Debug)]
struct LocalScope<'a> {
    inherits: bool,
    range: ops::Range<usize>,
    local_defs: Vec<LocalDef<'a>>,
}

struct HighlightIter<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
{
    source: &'a [u8],
    language_name: &'a str,
    byte_offset: usize,
    highlighter: &'a mut Highlighter,
    injection_callback: F,
    interrupt: Interrupt<'a>,
    layers: Vec<HighlightIterLayer<'a>>,
    iter_count: usize,
    next_event: Option<HighlightEvent>,
    last_highlight_range: Option<(usize, usize, usize)>,
    /// The layer that produced the latest start or end, for `NestedHighlights`.
    event_layer: Option<usize>,
}

struct HighlightIterLayer<'a> {
    _tree: Tree,
    captures: CaptureStream<'a>,
    config: &'a HighlightConfiguration,
    highlight_end_stack: Vec<usize>,
    scope_stack: Vec<LocalScope<'a>>,
    ranges: Vec<Range>,
    depth: usize,
    /// The highlights of the nodes in each block of source that a definition
    /// outside the byte ranges was looked up in.
    definition_highlights: HashMap<usize, HashMap<usize, Option<Highlight>>>,
}

/// A layer's query results, detached from the cursor so it can be reused.
///
/// Queries with the long-running `html_tags` element patterns collect finished
/// matches and replay their captures. Other queries collect `next_capture`
/// directly because its ordering cannot be reconstructed from finished matches
/// in general.
///
/// One entry in `order` is one capture the stream produced, holding the slot of
/// the match it came from and where its capture sits in `entries`. A match's
/// whole capture list is kept only when something reads it, which is the
/// injection and locals patterns; for a highlight pattern the emitted capture is
/// all `next` ever looks at, and on a large document those patterns are nearly
/// all of the stream.
#[derive(Default)]
struct CaptureStream<'a> {
    patterns: Vec<u32>,
    list_starts: Vec<u32>,
    list_ends: Vec<u32>,
    entries: Vec<QueryCapture<'a>>,
    removed: Vec<bool>,
    order: Vec<(u32, u32)>,
    position: usize,
    /// The cursor hit its match limit and discarded matches, so this layer may
    /// be missing scopes. tree-sitter reports it and nothing else surfaces it.
    exceeded_match_limit: bool,
    /// Where the captures start, or `None` when they are all here. Scopes and
    /// definitions are here wherever they start.
    queried: Option<Vec<ops::Range<usize>>>,
    /// How often the cursor reported progress, which it does after a fixed
    /// amount of work.
    work: usize,
}

/// Bytes of a layer for each unit of [`CaptureStream::work`] that querying
/// byte ranges and definitions one by one may take. A query for one node still
/// visits that node's earlier siblings, and all of them when a pattern stays
/// open, so on a flat document each costs as much as querying everything.
const BYTES_PER_WORK: usize = 300;

/// Bytes queried around a definition to look up its highlight. Definitions sit
/// together, as in imports and parameters, so the next one is often there too.
const DEFINITION_BLOCK: usize = 1024;

/// Whether `range` shares a byte with one of `ranges`, or is empty and inside one.
fn overlaps_any(ranges: &[ops::Range<usize>], range: &ops::Range<usize>) -> bool {
    let first = ranges.partition_point(|candidate| candidate.end <= range.start);
    ranges
        .get(first)
        .is_some_and(|candidate| candidate.start <= range.start || candidate.start < range.end)
}

/// The ranges whose captures reproduce `byte_ranges`, in order, each after the
/// byte to query from.
///
/// They are `byte_ranges` and the first byte of every node that starts before
/// one of them and reaches into it. A query starts at the last byte of the
/// sibling before, because a pattern can match two siblings and the cursor may
/// skip the first when it ends before the range.
fn queried_ranges(
    root: Node,
    byte_ranges: &[ops::Range<usize>],
) -> Vec<(usize, ops::Range<usize>)> {
    let mut result = Vec::with_capacity(byte_ranges.len());
    let mut pending = byte_ranges.iter().cloned().peekable();
    let mut cursor = root.walk();
    let mut sibling_end = usize::MAX;
    'walk: loop {
        let node = cursor.node();
        while let Some(range) = pending.next_if(|range| range.start <= node.start_byte()) {
            result.push((range.start.min(sibling_end), range));
        }
        let Some(range) = pending.peek() else {
            break;
        };
        if range.start < node.end_byte() {
            let start = node.start_byte();
            result.push((start.min(sibling_end), start..start + 1));
            if cursor.goto_first_child() {
                sibling_end = usize::MAX;
                continue;
            }
        }
        sibling_end = node.end_byte();
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                break 'walk;
            }
            sibling_end = cursor.node().end_byte();
        }
    }
    result.extend(pending.map(|range| (range.start, range)));

    result.sort_by_key(|(_, range)| (range.start, Reverse(range.end)));
    let mut end = 0;
    result.retain(|(_, range)| {
        let new = range.start >= end;
        end = end.max(range.end);
        new
    });
    result
}

/// A match whose capture list nothing reads.
const NO_LIST: u32 = u32::MAX;

/// When a highlight has run out of time.
///
/// Movable, because a walk does work the document did not ask for: an injection
/// query can name a language this process has never loaded, and loading it
/// costs a disk read and a Wasmtime compile — hundreds of milliseconds, against
/// a render measured in single digits. Charging that to the budget would make
/// the first render of an injected document degrade for a reason that has
/// nothing to do with the document. The caller gives the time back with
/// [`extend`](Self::extend).
///
/// A `Cell` rather than an atomic: one walk runs on one thread, and
/// [`Interrupt`] borrows this rather than owning it precisely so the caller can
/// keep adjusting it while the walk reads it.
///
/// `None` means the limit is further out than this platform's `Instant` can
/// name, which is a limit no render can reach. `Instant + Duration` panics on
/// an unrepresentable result and the limit comes from a caller, so the sum is
/// checked; a saturating fallback of "now" would be the opposite of what the
/// caller asked for.
pub struct Deadline(Cell<Option<Instant>>);

impl Deadline {
    /// A deadline `ms` milliseconds from now.
    #[must_use]
    pub fn in_ms(ms: u64) -> Self {
        Self(Cell::new(
            Instant::now().checked_add(Duration::from_millis(ms)),
        ))
    }

    /// Push the deadline back by `by`, for work the budget should not pay for.
    pub fn extend(&self, by: Duration) {
        self.0.set(self.0.get().and_then(|at| at.checked_add(by)));
    }

    /// Whether the deadline has passed.
    #[must_use]
    pub fn passed(&self) -> bool {
        self.0.get().is_some_and(|at| Instant::now() >= at)
    }
}

/// What may stop a highlight before it finishes.
///
/// A caller that has abandoned the work sets the flag; a caller that bounded
/// the work sets the deadline. Both are read in the same places, so they travel
/// together rather than as two arguments through every signature here.
#[derive(Clone, Copy, Default)]
pub struct Interrupt<'a> {
    flag: Option<&'a AtomicUsize>,
    deadline: Option<&'a Deadline>,
}

impl<'a> Interrupt<'a> {
    /// Nothing stops this highlight.
    #[must_use]
    pub const fn none() -> Self {
        Self {
            flag: None,
            deadline: None,
        }
    }

    /// Stop when `flag` holds anything but zero.
    #[must_use]
    pub const fn cancellation(mut self, flag: &'a AtomicUsize) -> Self {
        self.flag = Some(flag);
        self
    }

    /// Stop at `deadline`.
    #[must_use]
    pub const fn deadline(mut self, deadline: &'a Deadline) -> Self {
        self.deadline = Some(deadline);
        self
    }

    /// Whether this highlight should stop, and why.
    #[must_use]
    pub fn stopped(&self) -> Option<Error> {
        if self
            .flag
            .is_some_and(|flag| flag.load(Ordering::Relaxed) != 0)
        {
            return Some(Error::Cancelled);
        }
        if self.deadline.is_some_and(Deadline::passed) {
            return Some(Error::TimeLimit);
        }
        None
    }

    fn check(&self) -> Result<(), Error> {
        self.stopped().map_or(Ok(()), Err)
    }
}

/// Stop a query cursor when the caller has abandoned the highlight.
///
/// A layer collects every capture before it can produce one event, and the
/// event loop is the only place the cancellation flag was read, so a caller
/// that gave up waited for the whole query. That is nearly the whole render on
/// a document whose query work dominates it. The cursor reports its abort by
/// ending the stream, so what it collected is discarded by the check that
/// follows the walk rather than returned as a short document.
fn progress<'a>(
    interrupt: Interrupt<'a>,
    work: &'a Cell<usize>,
) -> impl FnMut(&tree_sitter::QueryCursorState) -> ops::ControlFlow<()> + 'a {
    move |_| {
        work.set(work.get() + 1);
        if interrupt.stopped().is_some() {
            ops::ControlFlow::Break(())
        } else {
            ops::ControlFlow::Continue(())
        }
    }
}

impl<'a> CaptureStream<'a> {
    fn collect(
        cursor: &mut QueryCursor,
        query: &'a Query,
        root: Node<'a>,
        source: &'a [u8],
        replay_from_matches: bool,
        highlights_pattern_index: usize,
        covered_bytes: usize,
        interrupt: Interrupt<'_>,
    ) -> Result<Self, Error> {
        if !replay_from_matches {
            return Self::collect_captures(
                cursor,
                query,
                root,
                source,
                highlights_pattern_index,
                covered_bytes,
                interrupt,
            );
        }

        Self::collect_matches(cursor, query, root, source, interrupt)
    }

    /// The captures of every node that reaches into `byte_ranges`, and the scopes
    /// and local definitions before the end of the last one, which references
    /// in the ranges resolve against.
    ///
    /// A cursor limited to a range leaves out the captures before it, including
    /// those that start where a node reaching into the range does, and the walk
    /// needs them to nest that node's highlights. So the first byte of each such
    /// node is queried too. A capture then belongs to the query its node starts
    /// in.
    ///
    /// Queries everything instead when that costs less. The captures outside the
    /// ranges are then here too, and [`NestedHighlights`] drops their highlights.
    fn collect_ranges(
        cursor: &mut QueryCursor,
        config: &'a HighlightConfiguration,
        root: Node<'a>,
        source: &'a [u8],
        byte_ranges: &[ops::Range<usize>],
        interrupt: Interrupt<'_>,
    ) -> Result<Self, Error> {
        let layer = root.byte_range();
        let first = byte_ranges.partition_point(|range| range.end <= layer.start);
        let last = byte_ranges.partition_point(|range| range.start < layer.end);
        let byte_ranges = byte_ranges.get(first..last).unwrap_or_default();
        let whole = |cursor: &mut QueryCursor| {
            cursor.set_byte_range(0..usize::MAX);
            Self::collect(
                cursor,
                &config.query,
                root,
                source,
                config.replay_captures_from_matches,
                config.highlights_pattern_index,
                layer.len(),
                interrupt,
            )
        };

        let (query_starts, queried): (Vec<_>, Vec<_>) =
            queried_ranges(root, byte_ranges).into_iter().unzip();
        let covered = queried.last().map_or(0, |range| range.end);
        let bytes: usize = queried.iter().map(|range| range.len()).sum();
        // Each query is at least one unit of work.
        let estimate = bytes
            .saturating_mul(2)
            .saturating_add(queried.len() * BYTES_PER_WORK);
        if estimate > layer.len() {
            return whole(cursor);
        }

        let mut result = Self::default();
        let mut seen = HashMap::new();
        for (done, (range, start)) in queried.iter().zip(query_starts).enumerate() {
            // One query never visits more than querying everything does.
            let left = queried.len() - done;
            if left > 1 && result.work * left > layer.len() / BYTES_PER_WORK * done {
                return whole(cursor);
            }
            // One byte early, or the cursor skips an empty node at the start.
            cursor.set_byte_range(start.saturating_sub(1)..range.end);
            let found = Self::collect(
                cursor,
                &config.query,
                root,
                source,
                config.replay_captures_from_matches,
                config.query.pattern_count(),
                range.len(),
                interrupt,
            )?;
            result.append(found, &mut seen, |capture| {
                range.contains(&capture.node.start_byte())
            });
        }

        let (Some(query), false) = (config.definitions_query(), queried.is_empty()) else {
            return Ok(result);
        };
        cursor.set_byte_range(0..covered);
        let definitions = Self::collect(
            cursor,
            query,
            root,
            source,
            config.replay_captures_from_matches,
            config.highlights_pattern_index,
            0,
            interrupt,
        )?;
        let inside = mem::take(&mut result.order);
        result.append(definitions, &mut seen, |capture| {
            let start = capture.node.start_byte();
            [
                config.local_scope_capture_index,
                config.local_def_capture_index,
            ]
            .contains(&Some(capture.index))
                && !overlaps_any(&queried, &(start..start))
        });
        let outside = mem::take(&mut result.order);

        let mut inside = inside.into_iter().peekable();
        for (slot, entry) in outside {
            let start = result.entries[entry as usize].node.start_byte();
            while let Some(next) = inside
                .next_if(|(_, entry)| result.entries[*entry as usize].node.start_byte() < start)
            {
                result.order.push(next);
            }
            result.order.push((slot, entry));
        }
        result.order.extend(inside);
        result.queried = Some(queried);
        Ok(result)
    }

    /// Adds the captures of `other` that `keep` accepts.
    ///
    /// A match that reaches past what its pass keeps comes back from another
    /// pass too, and `seen` gives both the same slot, so removing it removes all
    /// of its captures.
    fn append(
        &mut self,
        other: Self,
        seen: &mut HashMap<(u32, Vec<(u32, usize)>), u32>,
        keep: impl Fn(&QueryCapture) -> bool,
    ) {
        let base = self.entries.len() as u32;
        let slots: Vec<u32> = (0..other.patterns.len())
            .map(|slot| {
                let next = self.patterns.len() as u32;
                let captures = other.captures_of(slot);
                let known = if captures.iter().all(&keep) {
                    next
                } else {
                    let captures = captures.iter().map(|c| (c.index, c.node.id())).collect();
                    *seen.entry((other.patterns[slot], captures)).or_insert(next)
                };
                if known == next {
                    self.patterns.push(other.patterns[slot]);
                    self.list_starts.push(other.list_starts[slot] + base);
                    self.list_ends.push(other.list_ends[slot] + base);
                    self.removed.push(false);
                }
                known
            })
            .collect();
        self.order.extend(
            other
                .order
                .iter()
                .filter(|(_, entry)| keep(&other.entries[*entry as usize]))
                .map(|&(slot, entry)| (slots[slot as usize], entry + base)),
        );
        self.entries.extend(other.entries);
        self.exceeded_match_limit |= other.exceeded_match_limit;
        self.work += other.work;
    }

    fn collect_matches(
        cursor: &mut QueryCursor,
        query: &'a Query,
        root: Node<'a>,
        source: &'a [u8],
        interrupt: Interrupt<'_>,
    ) -> Result<Self, Error> {
        let mut patterns = Vec::new();
        let mut list_starts = Vec::new();
        let mut list_ends = Vec::new();
        let mut entries: Vec<QueryCapture<'a>> = Vec::new();
        let work = Cell::new(1);
        let mut abandoned = progress(interrupt, &work);
        let mut matches = cursor.matches_with_options(
            query,
            root,
            source,
            QueryCursorOptions::new().progress_callback(&mut abandoned),
        );
        while let Some(m) = matches.next() {
            let start = entries.len() as u32;
            entries.extend_from_slice(m.captures());
            patterns.push(m.pattern_index as u32);
            list_starts.push(start);
            list_ends.push(entries.len() as u32);
        }

        // `next_capture` hands back whichever match has the earliest next capture,
        // breaking ties by pattern index and then by the order the matches
        // finished, and takes that match's captures in list order rather than in
        // byte order. Merging the finished matches reproduces that; sorting the
        // captures flat would not, because it would also reorder a match's own
        // captures among themselves.
        let mut heap: BinaryHeap<Reverse<(usize, u32, u32, u32)>> =
            BinaryHeap::with_capacity(patterns.len());
        for slot in 0..patterns.len() {
            let head = list_starts[slot];
            if head < list_ends[slot] {
                heap.push(Reverse((
                    entries[head as usize].node.start_byte(),
                    patterns[slot],
                    slot as u32,
                    head,
                )));
            }
        }
        let mut order = Vec::with_capacity(entries.len());
        while let Some(Reverse((_, pattern, slot, entry))) = heap.pop() {
            order.push((slot, entry));
            let next = entry + 1;
            if next < list_ends[slot as usize] {
                heap.push(Reverse((
                    entries[next as usize].node.start_byte(),
                    pattern,
                    slot,
                    next,
                )));
            }
        }

        let removed = vec![false; patterns.len()];
        interrupt.check()?;
        Ok(Self {
            patterns,
            list_starts,
            list_ends,
            entries,
            removed,
            order,
            position: 0,
            exceeded_match_limit: cursor.did_exceed_match_limit(),
            queried: None,
            work: work.get(),
        })
    }

    fn collect_captures(
        cursor: &mut QueryCursor,
        query: &'a Query,
        root: Node<'a>,
        source: &'a [u8],
        highlights_pattern_index: usize,
        covered_bytes: usize,
        interrupt: Interrupt<'_>,
    ) -> Result<Self, Error> {
        let mut patterns: Vec<u32> = Vec::new();
        let mut list_starts: Vec<u32> = Vec::new();
        let mut list_ends: Vec<u32> = Vec::new();
        let mut entries: Vec<QueryCapture<'a>> = Vec::new();
        let mut order: Vec<(u32, u32)> = Vec::new();
        // Growing these by doubling would hold the old buffer alongside the new one
        // at every step, and on a large document the captures outweigh everything
        // else here. Start near the size the bytes this layer covers imply, which
        // is the injected span rather than the whole document for an injection.
        let expected = (covered_bytes / 4).min(1 << 22);
        entries.reserve(expected);
        order.reserve(expected);
        // The cursor numbers its matches from zero and upwards, so the slot each id
        // maps to is a lookup rather than a hash of one entry per match.
        let mut slot_of_id: Vec<u32> = Vec::new();
        let work = Cell::new(1);
        let mut abandoned = progress(interrupt, &work);
        let mut query_captures = cursor.captures_with_options(
            query,
            root,
            source,
            QueryCursorOptions::new().progress_callback(&mut abandoned),
        );

        while let Some((query_match, capture_index)) = query_captures.next() {
            let pattern = query_match.pattern_index as u32;
            let id = query_match.id() as usize;
            if id >= slot_of_id.len() {
                slot_of_id.resize(id + 1, NO_LIST);
            }
            // The cursor reuses a state id only while it describes the same pattern.
            let slot = match slot_of_id[id] {
                slot if slot != NO_LIST && patterns[slot as usize] == pattern => slot,
                _ => {
                    let slot = patterns.len() as u32;
                    slot_of_id[id] = slot;
                    patterns.push(pattern);
                    list_starts.push(NO_LIST);
                    list_ends.push(NO_LIST);
                    slot
                }
            };

            if query_match.pattern_index < highlights_pattern_index {
                // `next` reads the whole match for injection content and
                // local-definition values, and the cursor rewrites that list as it
                // finds more of it, so keep the newest. Nothing in `order` points
                // into a stored list, so one of the same length is rewritten where
                // it lies rather than appended again.
                let stored = list_starts[slot as usize];
                let same_length = stored != NO_LIST
                    && (list_ends[slot as usize] - stored) as usize == query_match.captures().len();
                if same_length {
                    let at = stored as usize;
                    entries[at..at + query_match.captures().len()]
                        .copy_from_slice(query_match.captures());
                } else {
                    let start = entries.len() as u32;
                    entries.extend_from_slice(query_match.captures());
                    list_starts[slot as usize] = start;
                    list_ends[slot as usize] = entries.len() as u32;
                }
            }

            let entry = entries.len() as u32;
            entries.push(query_match.captures()[*capture_index]);
            order.push((slot, entry));
        }

        let removed = vec![false; patterns.len()];
        interrupt.check()?;
        Ok(Self {
            patterns,
            list_starts,
            list_ends,
            entries,
            removed,
            order,
            position: 0,
            exceeded_match_limit: cursor.did_exceed_match_limit(),
            queried: None,
            work: work.get(),
        })
    }

    /// The next capture and the slot of its match, skipping removed matches.
    fn peek(&mut self) -> Option<(usize, QueryCapture<'a>)> {
        while let Some(&(slot, entry)) = self.order.get(self.position) {
            if self.removed[slot as usize] {
                self.position += 1;
                continue;
            }
            return Some((slot as usize, self.entries[entry as usize]));
        }
        None
    }

    fn pop(&mut self) -> Option<(usize, QueryCapture<'a>)> {
        let next = self.peek()?;
        self.position += 1;
        Some(next)
    }

    fn pattern_index(&self, slot: usize) -> usize {
        self.patterns[slot] as usize
    }

    /// The match's captures, for the injection and locals patterns that read them.
    fn captures_of(&self, slot: usize) -> &[QueryCapture<'a>] {
        let start = self.list_starts[slot];
        if start == NO_LIST {
            return &[];
        }
        &self.entries[start as usize..self.list_ends[slot] as usize]
    }

    /// Drop the match's remaining captures from the stream, as
    /// `QueryMatch::remove` does for a streaming cursor.
    fn remove(&mut self, slot: usize) {
        self.removed[slot] = true;
    }
}

impl Default for Highlighter {
    fn default() -> Self {
        Self::new()
    }
}

impl Highlighter {
    #[must_use]
    pub fn new() -> Self {
        Self {
            parser: Parser::new(),
            cursors: Vec::new(),
            match_limit: DEFAULT_MATCH_LIMIT,
            record_parsed_layers: false,
            parsed_layers: Vec::new(),
            exceeded_match_limit: false,
            byte_ranges: None,
        }
    }

    pub fn parser(&mut self) -> &mut Parser {
        &mut self.parser
    }

    /// Bound the number of in-progress query matches for subsequent highlights.
    ///
    /// See [`DEFAULT_MATCH_LIMIT`] for what the bound costs and buys.
    pub fn set_match_limit(&mut self, match_limit: u32) -> Result<(), Error> {
        if !(1..=MAX_MATCH_LIMIT).contains(&match_limit) {
            return Err(Error::InvalidMatchLimit(match_limit));
        }
        if match_limit < self.match_limit {
            // A cursor's capture list pool never shrinks, and acquiring a list
            // takes an already-grown one before it consults the limit, so a
            // lower bound only binds on a cursor that starts empty. Highlighters
            // are reused, so without this a worker keeps whatever bound its
            // first document asked for.
            self.cursors.clear();
        }
        self.match_limit = match_limit;
        Ok(())
    }

    /// Whether any layer's query cursor discarded matches at the match limit.
    ///
    /// Reset by each [`highlight`](Self::highlight). tree-sitter reports this
    /// per cursor and nothing else reads it, so a document that quietly lost
    /// scopes looked exactly like one that had none to lose.
    #[must_use]
    pub const fn exceeded_match_limit(&self) -> bool {
        self.exceeded_match_limit
    }

    /// Highlight only these bytes in subsequent highlights, or everything for
    /// `None`. The ranges must be sorted, disjoint and not empty.
    ///
    /// The events still cover the whole source. Bytes in the ranges keep the
    /// highlights the whole source gives them, and the rest have none.
    pub fn set_byte_ranges(&mut self, byte_ranges: Option<Vec<ops::Range<usize>>>) {
        self.byte_ranges = byte_ranges;
    }

    fn covers(&self, range: &ops::Range<usize>) -> bool {
        self.byte_ranges
            .as_deref()
            .is_none_or(|ranges| overlaps_any(ranges, range))
    }

    /// Whether the injected layer can highlight a covered byte. Its nodes may
    /// run on between two contents, so what lies between them counts.
    fn covers_injection(&self, contents: &[InjectionContent]) -> bool {
        let start = contents
            .iter()
            .map(|content| content.range.start_byte)
            .min();
        let end = contents.iter().map(|content| content.range.end_byte).max();
        start
            .zip(end)
            .is_some_and(|(start, end)| self.covers(&(start..end)))
    }

    pub fn record_parsed_layers(&mut self, record: bool) {
        self.record_parsed_layers = record;
    }

    pub fn take_parsed_layers(&mut self) -> Vec<ParsedLayer> {
        mem::take(&mut self.parsed_layers)
    }

    /// The highlight `HighlightIter::next` stores on the local definition `node`,
    /// whose own captures were not collected.
    ///
    /// Queries the block of source the node starts in and keeps what it finds in
    /// `blocks`. Once the layer's `work` is over its budget, one block is the
    /// whole layer.
    #[allow(clippy::too_many_arguments)]
    fn definition_highlight(
        &mut self,
        config: &HighlightConfiguration,
        root: Node,
        node: Node,
        source: &[u8],
        interrupt: Interrupt,
        blocks: &mut HashMap<usize, HashMap<usize, Option<Highlight>>>,
        work: &mut usize,
    ) -> Result<Option<Highlight>, Error> {
        let over_budget = *work > root.byte_range().len() / BYTES_PER_WORK;
        let (block, range) = if over_budget {
            (usize::MAX, 0..usize::MAX)
        } else {
            let block = node.start_byte() / DEFINITION_BLOCK;
            let start = block * DEFINITION_BLOCK;
            (block, start..start + DEFINITION_BLOCK)
        };
        if let Some(highlights) = blocks.get(&block) {
            return Ok(highlights.get(&node.id()).copied().flatten());
        }

        let mut cursor = self.cursors.pop().unwrap_or_default();
        cursor.set_match_limit(self.match_limit);
        cursor.set_byte_range(range);
        let captures = CaptureStream::collect(
            &mut cursor,
            &config.query,
            root,
            source,
            config.replay_captures_from_matches,
            0,
            0,
            interrupt,
        );
        self.cursors.push(cursor);
        let captures = captures?;
        self.exceeded_match_limit |= captures.exceeded_match_limit;
        *work += captures.work;

        let highlights = blocks.entry(block).or_default();
        for &(slot, entry) in &captures.order {
            let capture = captures.entries[entry as usize];
            let pattern = captures.pattern_index(slot as usize);
            if pattern < config.highlights_pattern_index {
                continue;
            }
            let highlight = config.highlight_indices[capture.index as usize];
            let winner = highlights.entry(capture.node.id()).or_insert(highlight);
            if highlight.is_some() && !config.non_local_variable_patterns[pattern] {
                *winner = highlight;
            }
        }
        Ok(highlights.get(&node.id()).copied().flatten())
    }

    /// Iterate over the highlighted regions for a given slice of source code.
    pub fn highlight<'a>(
        &'a mut self,
        config: &'a HighlightConfiguration,
        source: &'a [u8],
        interrupt: Interrupt<'a>,
        mut injection_callback: impl FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
    ) -> Result<impl Iterator<Item = Result<HighlightEvent, Error>> + 'a, Error> {
        self.parsed_layers.clear();
        self.exceeded_match_limit = false;
        let layers = HighlightIterLayer::new(
            source,
            None,
            self,
            interrupt,
            &mut injection_callback,
            config,
            0,
            vec![Range {
                start_byte: 0,
                end_byte: usize::MAX,
                start_point: Point::new(0, 0),
                end_point: Point::new(usize::MAX, usize::MAX),
            }],
        )?;
        assert_ne!(layers.len(), 0);
        let mut layers: Vec<_> = layers
            .into_iter()
            .filter_map(|mut layer| Some((layer.sort_key()?, layer)))
            .collect();
        layers.sort_by_key(|(sort_key, _)| *sort_key);
        let result = HighlightIter {
            source,
            language_name: &config.language_name,
            byte_offset: 0,
            injection_callback,
            interrupt,
            highlighter: self,
            iter_count: 0,
            layers: layers.into_iter().map(|(_, layer)| layer).collect(),
            next_event: None,
            last_highlight_range: None,
            event_layer: None,
        };
        Ok(NestedHighlights::new(result))
    }
}

impl HighlightConfiguration {
    /// Creates a `HighlightConfiguration` for a given `Language` and set of highlighting
    /// queries.
    ///
    /// # Parameters
    ///
    /// * `language`  - The Tree-sitter `Language` that should be used for parsing.
    /// * `highlights_query` - A string containing tree patterns for syntax highlighting. This
    ///   should be non-empty, otherwise no syntax highlights will be added.
    /// * `injections_query` -  A string containing tree patterns for injecting other languages into
    ///   the document. This can be empty if no injections are desired.
    /// * `locals_query` - A string containing tree patterns for tracking local variable definitions
    ///   and references. This can be empty if local variable tracking is not needed.
    ///
    /// Returns a `HighlightConfiguration` that can then be used with the `highlight` method.
    pub fn new(
        language: Language,
        name: impl Into<String>,
        highlights_query: &str,
        injection_query: &str,
        locals_query: &str,
    ) -> Result<Self, QueryError> {
        // These inherited patterns can remain open across an entire wrapper element.
        // Restrict match replay to that query family: completed matches do not contain
        // enough information to reproduce `next_capture` ordering for arbitrary queries.
        let replay_captures_from_matches = highlights_query.contains("inherits: html_tags");

        // Concatenate the query strings, keeping track of the start offset of each section.
        let mut query_source = String::with_capacity(
            injection_query.len() + locals_query.len() + highlights_query.len(),
        );
        query_source.push_str(injection_query);
        let locals_query_offset = injection_query.len();
        query_source.push_str(locals_query);
        let highlights_query_offset = injection_query.len() + locals_query.len();
        query_source.push_str(highlights_query);

        // Construct a single query by concatenating the three query strings, but record the
        // range of pattern indices that belong to each individual string.
        let mut query = Query::new(&language, &query_source)?;
        let mut locals_pattern_index = 0;
        let mut highlights_pattern_index = 0;
        for i in 0..(query.pattern_count()) {
            let pattern_offset = query.start_byte_for_pattern(i);
            if pattern_offset < highlights_query_offset {
                if pattern_offset < highlights_query_offset {
                    highlights_pattern_index += 1;
                }
                if pattern_offset < locals_query_offset {
                    locals_pattern_index += 1;
                }
            }
        }

        // Construct a separate query only when the injections actually contain
        // `injection.combined` or repeated-content patterns. Compiling large injection
        // queries twice is otherwise pure initialization overhead.
        let content_capture_index = query.capture_index_for_name("injection.content");
        let read_from_matches: Vec<bool> = (0..locals_pattern_index)
            .map(|pattern_index| {
                is_combined_injection(&query, pattern_index)
                    || content_capture_index.is_some_and(|capture_index| {
                        matches!(
                            query.capture_quantifiers(pattern_index)[capture_index as usize],
                            CaptureQuantifier::OneOrMore | CaptureQuantifier::ZeroOrMore
                        )
                    })
            })
            .collect();
        let combined_injections_query = if read_from_matches.contains(&true) {
            let mut combined_injections_query = query.deep_clone();
            for pattern_index in locals_pattern_index..query.pattern_count() {
                combined_injections_query.disable_pattern(pattern_index);
            }
            for (pattern_index, read_from_matches) in read_from_matches.into_iter().enumerate() {
                if read_from_matches {
                    query.disable_pattern(pattern_index);
                } else {
                    combined_injections_query.disable_pattern(pattern_index);
                }
            }
            Some(combined_injections_query)
        } else {
            None
        };

        // Find all of the highlighting patterns that are disabled for nodes that
        // have been identified as local variables.
        let non_local_variable_patterns = (0..query.pattern_count())
            .map(|i| {
                query
                    .property_predicates(i)
                    .iter()
                    .any(|(prop, positive)| !*positive && prop.key.as_ref() == "local")
            })
            .collect();

        // Store the numeric ids for all of the special captures.
        let mut injection_content_capture_index = None;
        let mut injection_language_capture_index = None;
        let mut injection_filename_capture_index = None;
        let mut local_def_capture_index = None;
        let mut local_def_value_capture_index = None;
        let mut local_ref_capture_index = None;
        let mut local_scope_capture_index = None;
        for (i, name) in query.capture_names().iter().enumerate() {
            let i = Some(i as u32);
            match *name {
                "injection.content" => injection_content_capture_index = i,
                "injection.language" => injection_language_capture_index = i,
                "injection.filename" => injection_filename_capture_index = i,
                "local.definition" => local_def_capture_index = i,
                "local.definition-value" => local_def_value_capture_index = i,
                "local.reference" => local_ref_capture_index = i,
                "local.scope" => local_scope_capture_index = i,
                _ => {}
            }
        }

        // `#offset!` is a directive, so tree-sitter leaves it in `general_predicates`
        // rather than parsing it into `property_settings` like `#set!`.
        let mut offsets = HashMap::new();
        for pattern_index in 0..query.pattern_count() {
            for predicate in query.general_predicates(pattern_index) {
                if predicate.operator.as_ref() != "offset!" {
                    continue;
                }
                let [QueryPredicateArg::Capture(capture), deltas @ ..] = &*predicate.args else {
                    continue;
                };
                if let Some(offset) = parse_query_offset_operands(deltas) {
                    offsets.insert((pattern_index, *capture), offset);
                }
            }
        }

        let highlight_indices = vec![None; query.capture_names().len()];
        Ok(Self {
            offsets,
            language,
            language_name: name.into(),
            query,
            combined_injections_query,
            definitions_query: OnceLock::new(),
            locals_pattern_index,
            highlights_pattern_index,
            highlight_indices,
            non_local_variable_patterns,
            injection_content_capture_index,
            injection_language_capture_index,
            injection_filename_capture_index,
            local_def_capture_index,
            local_def_value_capture_index,
            local_ref_capture_index,
            local_scope_capture_index,
            replay_captures_from_matches,
        })
    }

    fn definitions_query(&self) -> Option<&Query> {
        self.definitions_query
            .get_or_init(|| {
                let tracked = [self.local_scope_capture_index, self.local_def_capture_index];
                let tracks = |pattern: usize| {
                    (self.locals_pattern_index..self.highlights_pattern_index).contains(&pattern)
                        && tracked.iter().flatten().any(|&capture| {
                            !matches!(
                                self.query.capture_quantifiers(pattern)[capture as usize],
                                CaptureQuantifier::Zero
                            )
                        })
                };
                if !(0..self.query.pattern_count()).any(tracks) {
                    return None;
                }
                let mut query = self.query.deep_clone();
                for pattern in (0..query.pattern_count()).filter(|pattern| !tracks(*pattern)) {
                    query.disable_pattern(pattern);
                }
                Some(query)
            })
            .as_ref()
    }

    /// Get a slice containing all of the highlight names used in the configuration.
    #[must_use]
    pub const fn names(&self) -> &[&str] {
        self.query.capture_names()
    }

    /// Set the list of recognized highlight names.
    ///
    /// Tree-sitter syntax-highlighting queries specify highlights in the form of dot-separated
    /// highlight names like `punctuation.bracket` and `function.method.builtin`. Consumers of
    /// these queries can choose to recognize highlights with different levels of specificity.
    /// For example, the string `function.builtin` will match against `function.method.builtin`
    /// and `function.builtin.constructor`, but will not match `function.method`.
    ///
    /// When highlighting, results are returned as `Highlight` values, which contain the index
    /// of the matched highlight this list of highlight names.
    pub fn configure(&mut self, recognized_names: &[impl AsRef<str>]) {
        let mut capture_parts = Vec::new();
        self.highlight_indices.clear();
        self.highlight_indices
            .extend(self.query.capture_names().iter().map(move |capture_name| {
                capture_parts.clear();
                capture_parts.extend(capture_name.split('.'));

                let mut best_index = None;
                let mut best_match_len = 0;
                for (i, recognized_name) in recognized_names.iter().enumerate() {
                    let mut len = 0;
                    let mut matches = true;
                    for part in recognized_name.as_ref().split('.') {
                        len += 1;
                        if !capture_parts.contains(&part) {
                            matches = false;
                            break;
                        }
                    }
                    if matches && len > best_match_len {
                        best_index = Some(i);
                        best_match_len = len;
                    }
                }
                best_index.map(Highlight)
            }));
    }

    // Return the list of this configuration's capture names that are neither present in the
    // list of predefined 'canonical' names nor start with an underscore (denoting 'private'
    // captures used as part of capture internals).
    #[must_use]
    pub fn nonconformant_capture_names(&self, capture_names: &HashSet<&str>) -> Vec<&str> {
        let capture_names = if capture_names.is_empty() {
            &*STANDARD_CAPTURE_NAMES
        } else {
            capture_names
        };
        self.names()
            .iter()
            .filter(|&n| !(n.starts_with('_') || capture_names.contains(n)))
            .copied()
            .collect()
    }
}

impl<'a> HighlightIterLayer<'a> {
    /// Create a new 'layer' of highlighting for this document.
    ///
    /// In the event that the new layer contains "combined injections" (injections where multiple
    /// disjoint ranges are parsed as one syntax tree), these will be eagerly processed and
    /// added to the returned vector.
    #[allow(clippy::too_many_arguments)]
    fn new<F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a>(
        source: &'a [u8],
        parent_name: Option<&str>,
        highlighter: &mut Highlighter,
        interrupt: Interrupt<'a>,
        injection_callback: &mut F,
        mut config: &'a HighlightConfiguration,
        mut depth: usize,
        mut ranges: Vec<Range>,
    ) -> Result<Vec<Self>, Error> {
        let mut result = Vec::with_capacity(1);
        let mut queue = Vec::new();
        loop {
            if highlighter.parser.set_included_ranges(&ranges).is_ok() {
                highlighter
                    .parser
                    .set_language(&config.language)
                    .map_err(|_| Error::InvalidLanguage)?;

                // tree-sitter 0.26 uses ControlFlow for cancellation checks.
                let tree = highlighter.parser.parse_with_options(
                    &mut |i, _| {
                        if i < source.len() {
                            &source[i..]
                        } else {
                            &[]
                        }
                    },
                    None,
                    Some(ParseOptions::new().progress_callback(&mut |_| {
                        if interrupt.stopped().is_some() {
                            ops::ControlFlow::Break(())
                        } else {
                            ops::ControlFlow::Continue(())
                        }
                    })),
                );

                // A parse the callback stopped leaves the parser holding
                // this document, and tree-sitter resumes it on the next call
                // unless it is reset. Highlighters are pooled and reused, so
                // without this the render after an interrupted one continues
                // this document instead of parsing its own — under a fresh
                // clock, so it is not bounded either.
                let Some(tree) = tree else {
                    highlighter.parser.reset();
                    return Err(interrupt
                        .stopped()
                        .unwrap_or_else(|| Error::ParseFailed(config.language_name.clone())));
                };
                let mut cursor = highlighter.cursors.pop().unwrap_or_default();
                cursor.set_match_limit(highlighter.match_limit);
                cursor.set_byte_range(0..usize::MAX);

                // Process combined injections and injections whose content repeats.
                if let Some(combined_injections_query) = &config.combined_injections_query {
                    let mut combined_injections =
                        vec![
                            Vec::<(Option<&str>, Vec<InjectionContent>, bool)>::new();
                            combined_injections_query.pattern_count()
                        ];
                    let mut separate_injections = Vec::new();
                    let work = Cell::new(0);
                    let mut abandoned = progress(interrupt, &work);
                    let mut matches = cursor.matches_with_options(
                        combined_injections_query,
                        tree.root_node(),
                        source,
                        QueryCursorOptions::new().progress_callback(&mut abandoned),
                    );
                    while let Some(mat) = matches.next() {
                        let (language_name, contents, include_children) = injection_for_match(
                            config,
                            parent_name,
                            combined_injections_query,
                            mat.pattern_index,
                            mat.captures(),
                            source,
                        );
                        if !is_combined_injection(combined_injections_query, mat.pattern_index) {
                            separate_injections.push((language_name, contents, include_children));
                            continue;
                        }
                        let by_language = &mut combined_injections[mat.pattern_index];
                        match by_language.iter_mut().find(|e| e.0 == language_name) {
                            Some(entry) => entry.1.extend(contents),
                            None => by_language.push((language_name, contents, include_children)),
                        }
                    }
                    interrupt.check()?;
                    for (lang_name, content_nodes, includes_children) in combined_injections
                        .into_iter()
                        .flatten()
                        .chain(separate_injections)
                    {
                        if !highlighter.covers_injection(&content_nodes) {
                            continue;
                        }
                        if let (Some(lang_name), false) = (lang_name, content_nodes.is_empty()) {
                            if let Some(next_config) = (injection_callback)(lang_name) {
                                let ranges = Self::intersect_ranges(
                                    &ranges,
                                    &content_nodes,
                                    includes_children,
                                );
                                if !ranges.is_empty() {
                                    queue.push((next_config, depth + 1, ranges));
                                }
                            }
                        }
                    }
                }

                // The captures borrow the `Tree`, which prevents it from being moved. But
                // it is really just a pointer, so it's actually ok to move it.
                let tree_ref = unsafe { mem::transmute::<&Tree, &'static Tree>(&tree) };
                let captures = if let Some(byte_ranges) = &highlighter.byte_ranges {
                    CaptureStream::collect_ranges(
                        &mut cursor,
                        config,
                        tree_ref.root_node(),
                        source,
                        byte_ranges,
                        interrupt,
                    )
                } else {
                    CaptureStream::collect(
                        &mut cursor,
                        &config.query,
                        tree_ref.root_node(),
                        source,
                        config.replay_captures_from_matches,
                        config.highlights_pattern_index,
                        ranges
                            .iter()
                            .map(|range| {
                                // A layer's last range runs to `usize::MAX` rather than to
                                // the end of the document, so it has to be clamped before
                                // it can stand in for a size.
                                let end = range.end_byte.min(source.len());
                                end.saturating_sub(range.start_byte.min(end))
                            })
                            .sum(),
                        interrupt,
                    )
                };
                highlighter.cursors.push(cursor);
                let captures = captures?;
                highlighter.exceeded_match_limit |= captures.exceeded_match_limit;

                if highlighter.record_parsed_layers {
                    highlighter.parsed_layers.push(ParsedLayer {
                        tree: tree.clone(),
                        language: config.language_name.clone(),
                        ranges: ranges.clone(),
                        depth,
                    });
                }

                result.push(HighlightIterLayer {
                    highlight_end_stack: Vec::new(),
                    scope_stack: vec![LocalScope {
                        inherits: false,
                        range: 0..usize::MAX,
                        local_defs: Vec::new(),
                    }],
                    depth,
                    definition_highlights: HashMap::new(),
                    _tree: tree,
                    captures,
                    config,
                    ranges,
                });
            }

            if queue.is_empty() {
                break;
            }

            let (next_config, next_depth, next_ranges) = queue.remove(0);
            config = next_config;
            depth = next_depth;
            ranges = next_ranges;
        }

        Ok(result)
    }

    // Compute the ranges that should be included when parsing an injection.
    // This takes into account three things:
    // * `parent_ranges` - The ranges must all fall within the *current* layer's ranges.
    // * `nodes` - Every injection takes place within a set of nodes. The injection ranges are the
    //   ranges of those nodes.
    // * `includes_children` - For some injections, the content nodes' children should be excluded
    //   from the nested document, so that only the content nodes' *own* content is reparsed. For
    //   other injections, the content nodes' entire ranges should be reparsed, including the ranges
    //   of their children.
    fn intersect_ranges(
        parent_ranges: &[Range],
        contents: &[InjectionContent],
        includes_children: bool,
    ) -> Vec<Range> {
        let mut cursor = contents[0].node.walk();
        let mut result = Vec::new();
        let mut parent_range_iter = parent_ranges.iter();
        let mut parent_range = parent_range_iter
            .next()
            .expect("Layers should only be constructed with non-empty ranges vectors");
        for content in contents {
            let node = content.node;
            // The outer bounds come from the `#offset!`-adjusted range; children are still
            // masked out from the node itself, as in Neovim's `get_node_ranges`.
            let mut preceding_range = Range {
                start_byte: 0,
                start_point: Point::new(0, 0),
                end_byte: content.range.start_byte,
                end_point: content.range.start_point,
            };
            let following_range = Range {
                start_byte: content.range.end_byte,
                start_point: content.range.end_point,
                end_byte: usize::MAX,
                end_point: Point::new(usize::MAX, usize::MAX),
            };

            for excluded_range in node
                .children(&mut cursor)
                .filter_map(|child| {
                    if includes_children || !child.is_named() {
                        None
                    } else {
                        Some(child.range())
                    }
                })
                .chain(std::iter::once(following_range))
            {
                let mut range = Range {
                    start_byte: preceding_range.end_byte,
                    start_point: preceding_range.end_point,
                    end_byte: excluded_range.start_byte,
                    end_point: excluded_range.start_point,
                };
                preceding_range = excluded_range;

                if range.end_byte < parent_range.start_byte {
                    continue;
                }

                while parent_range.start_byte <= range.end_byte {
                    if parent_range.end_byte > range.start_byte {
                        if range.start_byte < parent_range.start_byte {
                            range.start_byte = parent_range.start_byte;
                            range.start_point = parent_range.start_point;
                        }

                        if parent_range.end_byte < range.end_byte {
                            if range.start_byte < parent_range.end_byte {
                                result.push(Range {
                                    start_byte: range.start_byte,
                                    start_point: range.start_point,
                                    end_byte: parent_range.end_byte,
                                    end_point: parent_range.end_point,
                                });
                            }
                            range.start_byte = parent_range.end_byte;
                            range.start_point = parent_range.end_point;
                        } else {
                            if range.start_byte < range.end_byte {
                                result.push(range);
                            }
                            break;
                        }
                    }

                    if let Some(next_range) = parent_range_iter.next() {
                        parent_range = next_range;
                    } else {
                        return result;
                    }
                }
            }
        }
        result
    }

    // First, sort scope boundaries by their byte offset in the document. At a
    // given position, emit scope endings before scope beginnings. Finally, emit
    // scope boundaries from deeper layers first.
    fn sort_key(&mut self) -> Option<(usize, bool, isize)> {
        let depth = -(self.depth as isize);
        let next_start = self
            .captures
            .peek()
            .map(|(_, capture)| capture.node.start_byte());
        let next_end = self.highlight_end_stack.last().copied();
        match (next_start, next_end) {
            (Some(start), Some(end)) => {
                if start < end {
                    Some((start, true, depth))
                } else {
                    Some((end, false, depth))
                }
            }
            (Some(i), None) => Some((i, true, depth)),
            (None, Some(j)) => Some((j, false, depth)),
            _ => None,
        }
    }
}

impl<'a, F> HighlightIter<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
{
    fn emit_event(
        &mut self,
        offset: usize,
        event: Option<HighlightEvent>,
    ) -> Option<Result<HighlightEvent, Error>> {
        let result;
        if self.byte_offset < offset {
            result = Some(Ok(HighlightEvent::Source {
                start: self.byte_offset,
                end: offset,
            }));
            self.byte_offset = offset;
            self.next_event = event;
        } else {
            result = event.map(Ok);
        }
        // MODIFICATION: the event came from the first layer, before re-sorting.
        self.event_layer = self
            .layers
            .first()
            .map(|layer| layer._tree.root_node().id());
        self.sort_layers();
        result
    }

    fn sort_layers(&mut self) {
        while !self.layers.is_empty() {
            if let Some(sort_key) = self.layers[0].sort_key() {
                let mut i = 0;
                while i + 1 < self.layers.len() {
                    if let Some(next_offset) = self.layers[i + 1].sort_key() {
                        if next_offset < sort_key {
                            i += 1;
                            continue;
                        }
                    }
                    break;
                }
                if i > 0 {
                    self.layers[0..=i].rotate_left(1);
                }
                break;
            }
            self.layers.remove(0);
        }
    }

    fn insert_layer(&mut self, mut layer: HighlightIterLayer<'a>) {
        if let Some(sort_key) = layer.sort_key() {
            let mut i = 1;
            while i < self.layers.len() {
                if let Some(sort_key_i) = self.layers[i].sort_key() {
                    if sort_key_i > sort_key {
                        self.layers.insert(i, layer);
                        return;
                    }
                    i += 1;
                } else {
                    self.layers.remove(i);
                }
            }
            self.layers.push(layer);
        }
    }
}

impl<'a, F> Iterator for HighlightIter<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
{
    type Item = Result<HighlightEvent, Error>;

    fn next(&mut self) -> Option<Self::Item> {
        'main: loop {
            // If we've already determined the next highlight boundary, just return it.
            if let Some(e) = self.next_event.take() {
                return Some(Ok(e));
            }

            // Periodically check whether this highlight should stop, returning
            // why it stopped.
            self.iter_count += 1;
            if self.iter_count >= CANCELLATION_CHECK_INTERVAL {
                self.iter_count = 0;
                if let Some(stopped) = self.interrupt.stopped() {
                    return Some(Err(stopped));
                }
            }

            // If none of the layers have any more highlight boundaries, terminate.
            if self.layers.is_empty() {
                return if self.byte_offset < self.source.len() {
                    let result = Some(Ok(HighlightEvent::Source {
                        start: self.byte_offset,
                        end: self.source.len(),
                    }));
                    self.byte_offset = self.source.len();
                    result
                } else {
                    None
                };
            }

            // Get the next capture from whichever layer has the earliest highlight boundary.
            let range;
            let layer = &mut self.layers[0];
            if let Some((next_match, next_capture)) = layer.captures.peek() {
                // Neovim's highlighter resolves a capture's range through `get_range`, so
                // `#offset!` narrows the highlighted span too, not just injections.
                range = layer
                    .config
                    .offsets
                    .get(&(layer.captures.pattern_index(next_match), next_capture.index))
                    .map_or_else(
                        || next_capture.node.byte_range(),
                        |offset| {
                            let adjusted =
                                apply_range_offset(next_capture.node, *offset, self.source);
                            adjusted.start_byte..adjusted.end_byte
                        },
                    );

                // If any previous highlight ends before this node starts, then before
                // processing this capture, emit the source code up until the end of the
                // previous highlight, and an end event for that highlight.
                if let Some(end_byte) = layer.highlight_end_stack.last().copied() {
                    if end_byte <= range.start {
                        layer.highlight_end_stack.pop();
                        return self.emit_event(end_byte, Some(HighlightEvent::HighlightEnd));
                    }
                }
            }
            // If there are no more captures, then emit any remaining highlight end events.
            // And if there are none of those, then just advance to the end of the document.
            else {
                if let Some(end_byte) = layer.highlight_end_stack.last().copied() {
                    layer.highlight_end_stack.pop();
                    return self.emit_event(end_byte, Some(HighlightEvent::HighlightEnd));
                }
                return self.emit_event(self.source.len(), None);
            }

            let (mut match_, mut capture) = layer.captures.pop().unwrap();

            // If this capture represents an injection, then process the injection.
            if layer.captures.pattern_index(match_) < layer.config.locals_pattern_index {
                let (language_name, contents, include_children) = injection_for_match(
                    layer.config,
                    Some(self.language_name),
                    &layer.config.query,
                    layer.captures.pattern_index(match_),
                    layer.captures.captures_of(match_),
                    self.source,
                );

                // A match carries its whole capture list by the time it is read here,
                // because a layer's query results are collected before any of them is
                // iterated. Upstream streams instead, so a match reaches this point as
                // soon as its first capture is found and its content capture may still
                // be ahead: Rust's macro rule captures `@_macro_name` before
                // `(token_tree) @injection.content`, and its `#not-any-of?` can be
                // decided from the name alone, so upstream sees the match holding only
                // the name. Either way a match can arrive with no content capture at
                // all, and removing it would take its remaining captures with it, so
                // leave it in the stream.
                if contents.is_empty() {
                    self.sort_layers();
                    continue 'main;
                }

                // Explicitly remove this match so that none of its other captures will remain
                // in the stream of captures.
                layer.captures.remove(match_);

                // If a language is found with the given name, then add a new language layer
                // to the highlighted document.
                let language_name =
                    language_name.filter(|_| self.highlighter.covers_injection(&contents));
                if let Some(language_name) = language_name {
                    if let Some(config) = (self.injection_callback)(language_name) {
                        let ranges = HighlightIterLayer::intersect_ranges(
                            &self.layers[0].ranges,
                            &contents,
                            include_children,
                        );
                        if !ranges.is_empty() {
                            match HighlightIterLayer::new(
                                self.source,
                                Some(self.language_name),
                                self.highlighter,
                                self.interrupt,
                                &mut self.injection_callback,
                                config,
                                self.layers[0].depth + 1,
                                ranges,
                            ) {
                                Ok(layers) => {
                                    for layer in layers {
                                        self.insert_layer(layer);
                                    }
                                }
                                Err(e) => return Some(Err(e)),
                            }
                        }
                    }
                }

                self.sort_layers();
                continue 'main;
            }

            // Remove from the local scope stack any local scopes that have already ended.
            while range.start > layer.scope_stack.last().unwrap().range.end {
                layer.scope_stack.pop();
            }

            // If this capture is for tracking local variables, then process the
            // local variable info.
            let mut reference_highlight = None;
            let mut definition_highlight = None;
            while layer.captures.pattern_index(match_) < layer.config.highlights_pattern_index {
                // If the node represents a local scope, push a new local scope onto
                // the scope stack.
                if Some(capture.index) == layer.config.local_scope_capture_index {
                    definition_highlight = None;
                    let mut scope = LocalScope {
                        inherits: true,
                        range: range.clone(),
                        local_defs: Vec::new(),
                    };
                    for prop in layer
                        .config
                        .query
                        .property_settings(layer.captures.pattern_index(match_))
                    {
                        if prop.key.as_ref() == "local.scope-inherits" {
                            scope.inherits =
                                prop.value.as_ref().is_none_or(|r| r.as_ref() == "true");
                        }
                    }
                    layer.scope_stack.push(scope);
                }
                // If the node represents a definition, add a new definition to the
                // local scope at the top of the scope stack.
                else if Some(capture.index) == layer.config.local_def_capture_index {
                    reference_highlight = None;
                    definition_highlight = None;
                    let mut value_range = 0..0;
                    for capture in layer.captures.captures_of(match_) {
                        if Some(capture.index) == layer.config.local_def_value_capture_index {
                            value_range = capture.node.byte_range();
                        }
                    }
                    let scope = layer.scope_stack.last_mut().unwrap();

                    if let Ok(name) = str::from_utf8(&self.source[range.clone()]) {
                        scope.local_defs.push(LocalDef {
                            name,
                            value_range,
                            highlight: None,
                            outside: layer.captures.queried.as_deref().and_then(|queried| {
                                (!overlaps_any(queried, &(range.start..range.start)))
                                    .then_some(capture.node)
                            }),
                        });
                        definition_highlight =
                            scope.local_defs.last_mut().map(|s| &mut s.highlight);
                    }
                }
                // If the node represents a reference, then try to find the corresponding
                // definition in the scope stack.
                else if Some(capture.index) == layer.config.local_ref_capture_index
                    && definition_highlight.is_none()
                {
                    definition_highlight = None;
                    if let Ok(name) = str::from_utf8(&self.source[range.clone()]) {
                        for scope in layer.scope_stack.iter_mut().rev() {
                            if let Some(def) =
                                scope.local_defs.iter_mut().rev().find(|def| {
                                    def.name == name && range.start >= def.value_range.end
                                })
                            {
                                if let Some(node) = def.outside.take() {
                                    match self.highlighter.definition_highlight(
                                        layer.config,
                                        layer._tree.root_node(),
                                        node,
                                        self.source,
                                        self.interrupt,
                                        &mut layer.definition_highlights,
                                        &mut layer.captures.work,
                                    ) {
                                        Ok(highlight) => def.highlight = highlight,
                                        Err(error) => return Some(Err(error)),
                                    }
                                }
                                reference_highlight = def.highlight;
                                break;
                            }
                            if !scope.inherits {
                                break;
                            }
                        }
                    }
                }

                // Continue processing any additional matches for the same node.
                if let Some((_, next_capture)) = layer.captures.peek() {
                    if next_capture.node == capture.node {
                        capture = next_capture;
                        match_ = layer.captures.pop().unwrap().0;
                        continue;
                    }
                }

                self.sort_layers();
                continue 'main;
            }

            // Otherwise, this capture must represent a highlight.
            // If this exact range has already been highlighted by an earlier pattern, or by
            // a different layer, then skip over this one.
            if let Some((last_start, last_end, last_depth)) = self.last_highlight_range {
                if range.start == last_start && range.end == last_end && layer.depth < last_depth {
                    self.sort_layers();
                    continue 'main;
                }
            }

            // Once a highlighting pattern is found for the current node, keep iterating over
            // any later highlighting patterns that also match this node and set the match to it.
            // Captures for a given node are ordered by pattern index, so these subsequent
            // captures are guaranteed to be for highlighting, not injections or
            // local variables.
            while let Some((_, next_capture)) = layer.captures.peek() {
                if next_capture.node == capture.node {
                    let following_match = layer.captures.pop().unwrap().0;
                    // If the current node was found to be a local variable, then ignore
                    // the following match if it's a highlighting pattern that is disabled
                    // for local variables.
                    if (definition_highlight.is_some() || reference_highlight.is_some())
                        && layer.config.non_local_variable_patterns
                            [layer.captures.pattern_index(following_match)]
                    {
                        continue;
                    }
                    // MODIFICATION: a capture with no recognized highlight does not
                    // win the node. nvim-treesitter marks helper captures `@_name`,
                    // and Neovim skips them because they resolve to no highlight
                    // group. Letting one win here would blank the node and, through
                    // `remove()`, discard its match's other captures as well.
                    if layer.config.highlight_indices[next_capture.index as usize].is_none() {
                        continue;
                    }
                    layer.captures.remove(match_);
                    capture = next_capture;
                    match_ = following_match;
                } else {
                    break;
                }
            }

            // A MISSING node is synthesised by error recovery, spans no bytes, and so
            // can only ever produce an empty span. Skip it: this runtime and
            // `web-tree-sitter` do not recover identically — given `write!(x, "y")`,
            // the injected macro body parses to an `ERROR` here and to a
            // `MISSING ";"` there — and highlighting the artefact would leak that
            // disagreement into output the two are required to render identically.
            if capture.node.is_missing() {
                self.sort_layers();
                continue 'main;
            }

            let current_highlight = layer.config.highlight_indices[capture.index as usize];

            // If this node represents a local definition, then store the current
            // highlight value on the local scope entry representing this node.
            if let Some(definition_highlight) = definition_highlight {
                *definition_highlight = current_highlight;
            }

            // Emit a scope start event and push the node's end position to the stack.
            // MODIFICATION: Include the layer's language name in the event.
            if let Some(highlight) = reference_highlight.or(current_highlight) {
                self.last_highlight_range = Some((range.start, range.end, layer.depth));
                let language = layer.config.language_name.clone();
                layer.highlight_end_stack.push(range.end);
                return self.emit_event(
                    range.start,
                    Some(HighlightEvent::HighlightStart {
                        highlight,
                        language,
                    }),
                );
            }

            self.sort_layers();
        }
    }
}

/// [`HighlightIter`]'s events, with every end closing the span it belongs to.
///
/// A layer ends its own innermost span, but the stream's ends are anonymous, so
/// a reader closes whichever span opened last. When a span from another layer
/// opened inside it and is still open, that is the wrong one. This closes the
/// layer's own span instead, along with the spans opened inside it, and reopens
/// those before the next text or start. A span that ends before then is never
/// reopened. A stream from a single layer passes through unchanged.
struct NestedHighlights<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration>,
{
    iter: HighlightIter<'a, F>,
    open: Vec<OpenHighlight>,
    languages: Vec<String>,
    queued: VecDeque<HighlightEvent>,
}

struct OpenHighlight {
    highlight: Highlight,
    language: usize,
    layer: Option<usize>,
    written: bool,
}

impl<'a, F> NestedHighlights<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
{
    const fn new(iter: HighlightIter<'a, F>) -> Self {
        Self {
            iter,
            open: Vec::new(),
            languages: Vec::new(),
            queued: VecDeque::new(),
        }
    }

    fn push(&mut self, event: HighlightEvent) {
        match event {
            HighlightEvent::HighlightStart {
                highlight,
                language,
            } => {
                let at = self.iter.byte_offset;
                if !self.iter.highlighter.covers(&(at..at)) {
                    self.open_span(highlight, &language, false);
                    return;
                }
                self.reopen();
                self.open_span(highlight, &language, true);
                self.queued.push_back(HighlightEvent::HighlightStart {
                    highlight,
                    language,
                });
            }
            HighlightEvent::HighlightEnd => self.close_layer_span(),
            HighlightEvent::Source { start, end } => self.push_source(start, end),
        }
    }

    /// Queues the source, split where the byte ranges start and end, with the
    /// open spans around the parts inside them only.
    fn push_source(&mut self, mut start: usize, end: usize) {
        while start < end {
            let ranges = self.iter.highlighter.byte_ranges.as_deref();
            let range =
                ranges.map(|ranges| ranges.get(ranges.partition_point(|range| range.end <= start)));
            let (inside, until) = match range {
                None => (true, end),
                Some(Some(range)) if range.start <= start => (true, range.end),
                Some(Some(range)) => (false, range.start),
                Some(None) => (false, end),
            };
            if inside {
                self.reopen();
            } else {
                self.suspend(0);
            }
            let until = until.min(end);
            self.queued
                .push_back(HighlightEvent::Source { start, end: until });
            start = until;
        }
    }

    /// Closes the open spans from `index` on, to be reopened later.
    fn suspend(&mut self, index: usize) {
        for open in &mut self.open[index..] {
            if open.written {
                open.written = false;
                self.queued.push_back(HighlightEvent::HighlightEnd);
            }
        }
    }

    fn open_span(&mut self, highlight: Highlight, language: &str, written: bool) {
        let language = self
            .languages
            .iter()
            .position(|known| known == language)
            .unwrap_or_else(|| {
                self.languages.push(language.to_owned());
                self.languages.len() - 1
            });
        self.open.push(OpenHighlight {
            highlight,
            language,
            layer: self.iter.event_layer,
            written,
        });
    }

    /// Closes the innermost open span of the layer that ended one, and the
    /// spans other layers opened inside it, which stay open to be reopened.
    fn close_layer_span(&mut self) {
        let layer = self.iter.event_layer;
        let index = self
            .open
            .iter()
            .rposition(|open| open.layer == layer)
            .unwrap_or(self.open.len().saturating_sub(1));
        self.suspend(index);
        if index < self.open.len() {
            self.open.remove(index);
        }
    }

    fn reopen(&mut self) {
        for open in self.open.iter_mut().filter(|open| !open.written) {
            open.written = true;
            self.queued.push_back(HighlightEvent::HighlightStart {
                highlight: open.highlight,
                language: self.languages[open.language].clone(),
            });
        }
    }
}

impl<'a, F> Iterator for NestedHighlights<'a, F>
where
    F: FnMut(&str) -> Option<&'a HighlightConfiguration> + 'a,
{
    type Item = Result<HighlightEvent, Error>;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if let Some(event) = self.queued.pop_front() {
                return Some(Ok(event));
            }
            match self.iter.next()? {
                Ok(event) => self.push(event),
                Err(error) => return Some(Err(error)),
            }
        }
    }
}

impl Default for HtmlRenderer {
    fn default() -> Self {
        Self::new()
    }
}

impl HtmlRenderer {
    #[must_use]
    pub fn new() -> Self {
        let mut result = Self {
            html: Vec::with_capacity(BUFFER_HTML_RESERVE_CAPACITY),
            line_offsets: Vec::with_capacity(BUFFER_LINES_RESERVE_CAPACITY),
            carriage_return_highlight: None,
            last_carriage_return: None,
        };
        result.line_offsets.push(0);
        result
    }

    pub fn set_carriage_return_highlight(&mut self, highlight: Option<Highlight>) {
        self.carriage_return_highlight = highlight;
    }

    pub fn reset(&mut self) {
        shrink_and_clear(&mut self.html, BUFFER_HTML_RESERVE_CAPACITY);
        shrink_and_clear(&mut self.line_offsets, BUFFER_LINES_RESERVE_CAPACITY);
        self.line_offsets.push(0);
    }

    pub fn render<F>(
        &mut self,
        highlighter: impl Iterator<Item = Result<HighlightEvent, Error>>,
        source: &[u8],
        attribute_callback: &F,
    ) -> Result<(), Error>
    where
        F: Fn(Highlight, &mut Vec<u8>),
    {
        let mut highlights = Vec::new();
        for event in highlighter {
            match event {
                Ok(HighlightEvent::HighlightStart { highlight, .. }) => {
                    highlights.push(highlight);
                    self.start_highlight(highlight, &attribute_callback);
                }
                Ok(HighlightEvent::HighlightEnd) => {
                    highlights.pop();
                    self.end_highlight();
                }
                Ok(HighlightEvent::Source { start, end }) => {
                    self.add_text(&source[start..end], &highlights, &attribute_callback);
                }
                Err(a) => return Err(a),
            }
        }
        if let Some(offset) = self.last_carriage_return.take() {
            self.add_carriage_return(offset, attribute_callback);
        }
        if self.html.last() != Some(&b'\n') {
            self.html.push(b'\n');
        }
        if self.line_offsets.last() == Some(&(self.html.len() as u32)) {
            self.line_offsets.pop();
        }
        Ok(())
    }

    pub fn lines(&self) -> impl Iterator<Item = &str> {
        self.line_offsets
            .iter()
            .enumerate()
            .map(move |(i, line_start)| {
                let line_start = *line_start as usize;
                let line_end = if i + 1 == self.line_offsets.len() {
                    self.html.len()
                } else {
                    self.line_offsets[i + 1] as usize
                };
                str::from_utf8(&self.html[line_start..line_end]).unwrap()
            })
    }

    fn add_carriage_return<F>(&mut self, offset: usize, attribute_callback: &F)
    where
        F: Fn(Highlight, &mut Vec<u8>),
    {
        if let Some(highlight) = self.carriage_return_highlight {
            // If a CR is the last character in a `HighlightEvent::Source`
            // region, then we don't know until the next `Source` event or EOF
            // whether it is part of CRLF or on its own. To avoid unbounded
            // lookahead, save the offset of the CR and insert there now that we
            // know.
            let rest = self.html.split_off(offset);
            self.html.extend(b"<span ");
            (attribute_callback)(highlight, &mut self.html);
            self.html.extend(b"></span>");
            self.html.extend(rest);
        }
    }

    fn start_highlight<F>(&mut self, h: Highlight, attribute_callback: &F)
    where
        F: Fn(Highlight, &mut Vec<u8>),
    {
        self.html.extend(b"<span ");
        (attribute_callback)(h, &mut self.html);
        self.html.extend(b">");
    }

    fn end_highlight(&mut self) {
        self.html.extend(b"</span>");
    }

    fn add_text<F>(&mut self, src: &[u8], highlights: &[Highlight], attribute_callback: &F)
    where
        F: Fn(Highlight, &mut Vec<u8>),
    {
        pub(crate) const fn html_escape(c: u8) -> Option<&'static [u8]> {
            match c as char {
                '>' => Some(b"&gt;"),
                '<' => Some(b"&lt;"),
                '&' => Some(b"&amp;"),
                '\'' => Some(b"&#39;"),
                '"' => Some(b"&quot;"),
                _ => None,
            }
        }

        // Note: Using String::from_utf8_lossy instead of LossyUtf8 (not exported by tree-sitter)
        for c in String::from_utf8_lossy(src).chars() {
            // Don't render carriage return characters, but allow lone carriage returns (not
            // followed by line feeds) to be styled via the attribute callback.
            if c == '\r' {
                self.last_carriage_return = Some(self.html.len());
                continue;
            }
            if let Some(offset) = self.last_carriage_return.take() {
                if c != '\n' {
                    self.add_carriage_return(offset, attribute_callback);
                }
            }

            // At line boundaries, close and re-open all of the open tags.
            if c == '\n' {
                for _ in highlights {
                    self.end_highlight();
                }
                self.html.push(c as u8);
                self.line_offsets.push(self.html.len() as u32);
                for scope in highlights {
                    self.start_highlight(*scope, attribute_callback);
                }
            } else if let Some(escape) = html_escape(c as u8) {
                self.html.extend_from_slice(escape);
            } else {
                let mut buf = [0u8; 4];
                self.html
                    .extend_from_slice(c.encode_utf8(&mut buf).as_bytes());
            }
        }
    }
}

fn injection_for_match<'a>(
    config: &'a HighlightConfiguration,
    parent_name: Option<&'a str>,
    query: &'a Query,
    pattern_index: usize,
    captures: &[QueryCapture<'a>],
    source: &'a [u8],
) -> (Option<&'a str>, Vec<InjectionContent<'a>>, bool) {
    let content_capture_index = config.injection_content_capture_index;
    let language_capture_index = config.injection_language_capture_index;
    let filename_capture_index = config.injection_filename_capture_index;

    let mut language_name: Option<&str> = None;
    let mut filename_language: Option<&'static str> = None;
    let mut contents = Vec::new();

    for capture in captures {
        let index = Some(capture.index);
        if index == language_capture_index {
            language_name = capture.node.utf8_text(source).ok();
        } else if index == filename_capture_index {
            // Neovim resolves this capture through `vim.filetype.match`, which
            // reads the text as a path rather than a language name.
            let range = config
                .offsets
                .get(&(pattern_index, capture.index))
                .map_or_else(
                    || capture.node.range(),
                    |offset| apply_range_offset(capture.node, *offset, source),
                );
            filename_language = source
                .get(range.start_byte..range.end_byte)
                .and_then(|bytes| std::str::from_utf8(bytes).ok())
                // `diff -u` writes a tab and a timestamp after the path.
                .and_then(|path| path.split('\t').next())
                .and_then(lumis_core::languages::language_id_for_filename);
        } else if index == content_capture_index {
            // Neovim narrows the injected range with `#offset!` before parsing it, so
            // delimiters such as backticks or `${`/`}` never reach the injected grammar.
            let range = config
                .offsets
                .get(&(pattern_index, capture.index))
                .map_or_else(
                    || capture.node.range(),
                    |offset| apply_range_offset(capture.node, *offset, source),
                );
            contents.push(InjectionContent {
                node: capture.node,
                range,
            });
        }
    }

    // An explicit `@injection.language` capture outranks a filename, which is
    // only ever an inference about one.
    let mut language_name = language_name.or(filename_language);

    let mut include_children = false;
    for prop in query.property_settings(pattern_index) {
        match prop.key.as_ref() {
            // In addition to specifying the language name via the text of a
            // captured node, it can also be hard-coded via a `#set!` predicate
            // that sets the injection.language key.
            "injection.language" => {
                if language_name.is_none() {
                    language_name = prop.value.as_ref().map(std::convert::AsRef::as_ref);
                }
            }

            // Setting the `injection.self` key can be used to specify that the
            // language name should be the same as the language of the current
            // layer.
            "injection.self" => {
                if language_name.is_none() {
                    language_name = Some(config.language_name.as_str());
                }
            }

            // Setting the `injection.parent` key can be used to specify that
            // the language name should be the same as the language of the
            // parent layer
            "injection.parent" => {
                if language_name.is_none() {
                    language_name = parent_name;
                }
            }

            // By default, injections do not include the *children* of an
            // `injection.content` node - only the ranges that belong to the
            // node itself. This can be changed using a `#set!` predicate that
            // sets the `injection.include-children` key.
            "injection.include-children" => include_children = true,
            _ => {}
        }
    }

    (language_name, contents, include_children)
}

fn is_combined_injection(query: &Query, pattern_index: usize) -> bool {
    query
        .property_settings(pattern_index)
        .iter()
        .any(|setting| &*setting.key == "injection.combined")
}

fn shrink_and_clear<T>(vec: &mut Vec<T>, capacity: usize) {
    if vec.len() > capacity {
        vec.truncate(capacity);
        vec.shrink_to_fit();
    }
    vec.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combined_injections_honor_cancellation() {
        let cancelled = AtomicUsize::new(1);
        assert_combined_injections_stop(
            Interrupt::none().cancellation(&cancelled),
            Error::Cancelled,
        );
    }

    #[test]
    fn combined_injections_honor_expired_deadlines() {
        let deadline = Deadline::in_ms(0);
        assert_combined_injections_stop(Interrupt::none().deadline(&deadline), Error::TimeLimit);
    }

    fn assert_combined_injections_stop(interrupt: Interrupt<'_>, expected: Error) {
        let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);
        let mut config = HighlightConfiguration::new(
            language,
            "json",
            "(number) @number",
            r#"((number) @injection.content
                (#set! injection.language "json")
                (#set! injection.combined))"#,
            "",
        )
        .unwrap();
        config.configure(&["number"]);
        let mut highlighter = Highlighter::new();
        let resolutions = Cell::new(0);

        let result = highlighter
            .highlight(&config, b"[1]", interrupt, |_| {
                resolutions.set(resolutions.get() + 1);
                None
            })
            .and_then(|events| events.collect::<Result<Vec<_>, _>>());

        assert_eq!(result.unwrap_err(), expected);
        assert_eq!(
            resolutions.get(),
            0,
            "an interrupted combined-injection pass must not resolve languages"
        );

        let render = |highlighter: &mut Highlighter| {
            let source = b"[2, 3]";
            let events = highlighter
                .highlight(&config, source, Interrupt::none(), |_| None)
                .unwrap();
            let mut renderer = HtmlRenderer::new();
            renderer
                .render(events, source, &|_, attributes| {
                    attributes.extend_from_slice(b"class=\"number\"");
                })
                .unwrap();
            renderer.html
        };
        assert_eq!(render(&mut highlighter), render(&mut Highlighter::new()));
    }

    /// The tests above stop before the cursor's first progress check, so they
    /// cannot tell a query that stopped from one that finished and was then
    /// discarded. A pattern with four contents matches every combination of
    /// four numbers in the array, which keeps this query busy far longer than
    /// the watchdog unless the flag reaches the cursor.
    #[test]
    fn combined_injection_queries_stop_when_cancelled() {
        let (sender, receiver) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);
            let config = HighlightConfiguration::new(
                language,
                "json",
                "",
                r#"((array
                    (number) @injection.content
                    (number) @injection.content
                    (number) @injection.content
                    (number) @injection.content)
                  (#set! injection.language "json")
                  (#set! injection.combined))"#,
                "",
            )
            .unwrap();
            // Shared rather than borrowed because tree-sitter 0.27 requires a
            // parser logger to be `Send + 'static`, and this one outlives the
            // scope that reads the flag back.
            let cancelled = std::sync::Arc::new(AtomicUsize::new(0));
            let mut highlighter = Highlighter::new();
            // Cancelling once the parse is done leaves the query to notice.
            let flag = std::sync::Arc::clone(&cancelled);
            highlighter
                .parser
                .set_logger(Some(Box::new(move |_, message| {
                    if message == "done" {
                        flag.store(1, Ordering::Relaxed);
                    }
                })));
            let source = format!("[{}0]", "0,".repeat(100));
            let result = highlighter
                .highlight(
                    &config,
                    source.as_bytes(),
                    Interrupt::none().cancellation(&cancelled),
                    |_| None,
                )
                .err();
            let _ = sender.send(result);
        });

        assert_eq!(
            receiver.recv_timeout(Duration::from_secs(10)),
            Ok(Some(Error::Cancelled)),
            "a cancelled combined-injection query must stop rather than run to completion"
        );
    }

    #[test]
    fn a_byte_range_may_run_past_the_source() {
        let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);
        let mut config =
            HighlightConfiguration::new(language, "json", "(number) @number", "", "").unwrap();
        config.configure(&["number"]);
        let mut highlighter = Highlighter::new();
        highlighter.set_byte_ranges(Some(vec![4..usize::MAX]));

        let source = b"[1, 2]";
        let events = highlighter
            .highlight(&config, source, Interrupt::none(), |_| None)
            .unwrap();
        let mut renderer = HtmlRenderer::new();
        renderer
            .render(events, source, &|_, attributes| {
                attributes.extend_from_slice(b"class=\"number\"");
            })
            .unwrap();

        assert_eq!(
            String::from_utf8(renderer.html).unwrap().trim_end(),
            r#"[1, <span class="number">2</span>]"#
        );
    }

    #[test]
    fn test_highlight_event_has_language() {
        let event = HighlightEvent::HighlightStart {
            highlight: Highlight(0),
            language: "rust".to_string(),
        };

        if let HighlightEvent::HighlightStart { language, .. } = event {
            assert_eq!(language, "rust");
        } else {
            panic!("Expected HighlightStart");
        }
    }

    /// Representable cases in `fixtures/offset-directive.json` came from Neovim;
    /// invalid-range cases pin Lumis's documented safety fallback.
    /// `packages/javascript/lumis/test/offset-directive.test.ts` reads the same file.
    #[test]
    fn offset_arithmetic_matches_neovim() {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Endpoint {
            start_row: usize,
            start_column: usize,
            start_byte: usize,
            end_row: usize,
            end_column: usize,
            end_byte: usize,
        }

        #[derive(serde::Deserialize)]
        struct Case {
            name: String,
            source: String,
            query: String,
            offset: Vec<String>,
            original: Endpoint,
            expected: Endpoint,
        }

        #[derive(serde::Deserialize)]
        struct Fixture {
            cases: Vec<Case>,
        }

        let raw = include_str!("../../../fixtures/offset-directive.json");
        let fixture: Fixture = serde_json::from_str(raw).expect("offset fixture is valid JSON");
        assert!(
            fixture.cases.len() >= 18,
            "the fixture must not silently shrink: {} cases",
            fixture.cases.len()
        );

        let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);

        for case in &fixture.cases {
            // Compiled through the real query path, so a change to how operands
            // are extracted from a predicate fails here too.
            let config =
                HighlightConfiguration::new(language.clone(), "json", &case.query, "", "").unwrap();
            let offset = *config
                .offsets
                .values()
                .next()
                .unwrap_or_else(|| panic!("{}: the directive was dropped", case.name));

            let operands: Vec<&str> = case.offset.iter().map(String::as_str).collect();
            assert_eq!(
                parse_offset_operands(&operands),
                Some(offset),
                "{}: the compiled query and the operand parser disagree",
                case.name
            );

            let original = Range {
                start_byte: case.original.start_byte,
                start_point: Point::new(case.original.start_row, case.original.start_column),
                end_byte: case.original.end_byte,
                end_point: Point::new(case.original.end_row, case.original.end_column),
            };
            let actual = offset_range(original, offset, case.source.as_bytes());

            assert_eq!(
                (
                    actual.start_point.row,
                    actual.start_point.column,
                    actual.start_byte,
                    actual.end_point.row,
                    actual.end_point.column,
                    actual.end_byte,
                ),
                (
                    case.expected.start_row,
                    case.expected.start_column,
                    case.expected.start_byte,
                    case.expected.end_row,
                    case.expected.end_column,
                    case.expected.end_byte,
                ),
                "{}",
                case.name
            );
        }
    }

    // `#offset!` arithmetic, pinned to Neovim where the result is representable
    // and to Lumis's shared safety policy otherwise. The conformance fixtures
    // cover the common same-row case end to end; these cover row shifts and
    // degenerate cases they do not reach.

    #[test]
    fn same_row_offset_is_a_byte_shift() {
        let source = b"html`<div>`";
        // Start of the template string, shifted right one byte past the backtick.
        let shifted = shift_point(source, 4, Point::new(0, 4), 0, 1).unwrap();
        assert_eq!(shifted, (5, Point::new(0, 5)));
        // End shifted left one byte, off the closing backtick.
        let shifted = shift_point(source, 11, Point::new(0, 11), 0, -1).unwrap();
        assert_eq!(shifted, (10, Point::new(0, 10)));
    }

    #[test]
    fn row_offset_walks_to_the_target_line() {
        // The `(#offset! @injection.content 1 0 -1 0)` shape used to strip fence lines.
        let source = b"```lua\nprint(1)\n```\n";
        // Start on row 0 moves to the beginning of row 1.
        assert_eq!(
            shift_point(source, 0, Point::new(0, 0), 1, 0).unwrap(),
            (7, Point::new(1, 0))
        );
        // End on row 2 moves back to the beginning of row 1.
        assert_eq!(
            shift_point(source, 16, Point::new(2, 0), -1, 0).unwrap(),
            (7, Point::new(1, 0))
        );
    }

    /// Neovim's `apply_range_offset` does `range[2] = range[2] + start_col_offset`
    /// whatever the row delta is, so a row shift keeps the capture's own column
    /// instead of resetting it to the start of the target line. Every row-shifting
    /// pattern in the shipped corpus captures frontmatter, which always begins at
    /// column zero, so only a custom query reaches this.
    #[test]
    fn a_row_offset_keeps_the_original_column() {
        //                    row 0        row 1        row 2
        let source = b"  {\n    \"a\": 1,\n  }\n";

        // A capture at (0, 2) shifted down one row lands at (1, 2), not (1, 0).
        assert_eq!(
            shift_point(source, 2, Point::new(0, 2), 1, 0).unwrap(),
            (6, Point::new(1, 2))
        );
        // And the column delta still applies on top of the original column.
        assert_eq!(
            shift_point(source, 2, Point::new(0, 2), 1, 2).unwrap(),
            (8, Point::new(1, 4))
        );
        // Including a negative one, which the row branch used to reject outright.
        assert_eq!(
            shift_point(source, 6, Point::new(1, 2), 1, -1).unwrap(),
            (17, Point::new(2, 1))
        );
    }

    /// Neovim reads `pred[3]` through `pred[6]` and stops, so a fifth operand of
    /// any kind is untouched. Inspecting every argument instead made a capture
    /// there void the whole directive.
    #[test]
    fn a_fifth_operand_never_voids_the_directive() {
        let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);
        let compile = |query: &str| {
            HighlightConfiguration::new(language.clone(), "json", query, "", "")
                .unwrap()
                .offsets
                .values()
                .next()
                .copied()
        };

        for query in [
            "((string) @cap (#offset! @cap 0 1 0 -1))",
            "((string) @cap (#offset! @cap 0 1 0 -1 99))",
            "((string) @cap (#offset! @cap 0 1 0 -1 nope))",
            "((string) @cap (#offset! @cap 0 1 0 -1 @cap))",
        ] {
            assert_eq!(compile(query), Some([0, 1, 0, -1]), "{query}");
        }

        // A literal in one of the four slots still has to be numeric. Capture
        // operands arrive at Neovim's Lua directive as one-based capture IDs.
        assert_eq!(compile("((string) @cap (#offset! @cap 0 nope 0 -1))"), None);
        assert_eq!(
            compile("((string) @cap (#offset! @cap 0 @cap 0 -1))"),
            Some([0, 1, 0, -1])
        );
        assert_eq!(
            compile(
                "((array (string) @first (string) @second) @cap \
                 (#offset! @cap 0 @second 0 -1))"
            ),
            Some([0, 2, 0, -1])
        );
    }

    /// `LuaJIT`'s numeric-string coercion is broader than signed decimal, but a
    /// fractional or non-finite result cannot form a Tree-sitter point. The
    /// browser reads the same cases from the fixture.
    #[test]
    fn offset_operand_coercion_matches_neovim() {
        #[derive(serde::Deserialize)]
        struct OperandCoercion {
            name: String,
            operand: String,
            expected: Option<i64>,
        }

        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Fixture {
            operand_coercions: Vec<OperandCoercion>,
        }

        let raw = include_str!("../../../fixtures/offset-directive.json");
        let fixture: Fixture = serde_json::from_str(raw).expect("offset fixture is valid JSON");
        assert!(
            fixture.operand_coercions.len() >= 24,
            "the operand fixture must not silently shrink"
        );
        let language = tree_sitter::Language::new(tree_sitter_json::LANGUAGE);

        for case in fixture.operand_coercions {
            let parsed =
                parse_offset_operands(&["0", &case.operand, "0", "-1"]).map(|offset| offset[1]);
            assert_eq!(parsed, case.expected, "{} parser", case.name);

            let operand = serde_json::to_string(&case.operand).unwrap();
            let query = format!("((string) @cap (#offset! @cap 0 {operand} 0 -1))");
            let compiled = HighlightConfiguration::new(language.clone(), "json", &query, "", "")
                .unwrap()
                .offsets
                .values()
                .next()
                .map(|offset| offset[1]);
            assert_eq!(compiled, case.expected, "{} compiled query", case.name);
        }
    }

    /// Neovim defaults an omitted numeric operand to zero (`pred[3] or 0`).
    #[test]
    fn omitted_offset_operands_default_to_zero() {
        assert_eq!(parse_offset_operands(&[]), Some([0, 0, 0, 0]));
        assert_eq!(parse_offset_operands(&["1"]), Some([1, 0, 0, 0]));
        assert_eq!(parse_offset_operands(&["0", "1", "0"]), Some([0, 1, 0, 0]));
        assert_eq!(
            parse_offset_operands(&["0", "1", "0", "-1"]),
            Some([0, 1, 0, -1])
        );
        // Neovim reads exactly four operands and never looks at a fifth.
        assert_eq!(
            parse_offset_operands(&["0", "1", "0", "-1", "9"]),
            Some([0, 1, 0, -1])
        );
        assert_eq!(parse_offset_operands(&["not-a-number"]), None);
    }

    #[test]
    fn multibyte_rows_are_walked_by_byte_not_character() {
        // "é" is two bytes, so row 1 starts at byte 3, not code-unit offset 2.
        let source = "é\nx\n".as_bytes();
        assert_eq!(
            shift_point(source, 0, Point::new(0, 0), 1, 0).unwrap(),
            (3, Point::new(1, 0))
        );
        assert_eq!(line_start_byte(source, 3, Point::new(1, 0), 1), Some(3));
    }

    #[test]
    fn same_row_offsets_may_pass_the_end_of_their_line() {
        // Neovim adds the delta to the byte without clamping, so one column past
        // the end addresses the newline. The diff injection queries need it to
        // keep hunk lines apart once they are joined into one injected document.
        let source = b"ab\ncd\n";
        assert_eq!(
            shift_point(source, 2, Point::new(0, 2), 0, 1).unwrap(),
            (3, Point::new(0, 3))
        );
    }

    #[test]
    fn offsets_that_run_off_the_document_are_rejected() {
        let source = b"ab";
        assert_eq!(shift_point(source, 0, Point::new(0, 0), 0, -1), None);
        assert_eq!(shift_point(source, 2, Point::new(0, 2), 0, 5), None);
        assert_eq!(
            shift_point(source, 0, Point::new(0, 0), 0, 99_999_999_999),
            None
        );
        // No such row to walk to.
        assert_eq!(shift_point(source, 0, Point::new(0, 0), 3, 0), None);

        let original = Range {
            start_byte: 0,
            start_point: Point::new(0, 0),
            end_byte: 2,
            end_point: Point::new(0, 2),
        };
        assert_eq!(
            offset_range(original, [0, 99_999_999_999, 0, 0], source),
            original
        );
        assert_eq!(
            offset_range(original, [0, 0, 0, 99_999_999_999], source),
            original
        );
    }

    #[test]
    fn a_same_row_offset_reaches_its_own_newline() {
        let source = b"a\nb";
        let original = Range {
            start_byte: 0,
            start_point: Point::new(0, 0),
            end_byte: 1,
            end_point: Point::new(0, 1),
        };

        assert_eq!(
            offset_range(original, [0, 0, 0, 1], source),
            Range {
                start_byte: 0,
                start_point: Point::new(0, 0),
                end_byte: 2,
                end_point: Point::new(0, 2),
            }
        );
    }
}
