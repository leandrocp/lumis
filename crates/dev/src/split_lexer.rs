//! Splits the `ts_lex` function Tree-sitter generates into smaller functions.
//!
//! `ts_lex` is one `switch` with a `case` per lexer state, so a grammar with
//! thousands of states compiles to one Wasm function of several hundred KB. V8
//! in Node 24 and 25 aborts the process with `Fatal process out of memory: Zone`
//! while its optimizing compiler works on a function that large
//! (<https://github.com/nodejs/node/issues/68104>).

use anyhow::{bail, ensure, Context, Result};
use std::fmt::Write as _;
use std::fs;
use std::path::Path;
use tree_sitter::{Node, Parser};

const STATES_PER_FUNCTION: usize = 256;

const PROLOGUE: &str = "{ START_LEXER(); eof = lexer->eof(lexer);";

pub(crate) fn split_file(path: &Path) -> Result<()> {
    let source =
        fs::read_to_string(path).with_context(|| format!("failed to read {}", path.display()))?;
    let split = split(&source, STATES_PER_FUNCTION)
        .with_context(|| format!("failed to split the lexer in {}", path.display()))?;
    fs::write(path, split).with_context(|| format!("failed to write {}", path.display()))
}

fn split(source: &str, states_per_function: usize) -> Result<String> {
    let mut parser = Parser::new();
    parser.set_language(&tree_sitter_c::LANGUAGE.into())?;
    let tree = parser
        .parse(source, None)
        .context("tree-sitter-c returned no tree")?;

    let lexer = children(tree.root_node())
        .into_iter()
        .find(|node| {
            node.kind() == "function_definition" && function_name(*node, source) == Some("ts_lex")
        })
        .context("no ts_lex function")?;
    let states = lexer_states(lexer, source)?;

    let mut functions = String::new();
    let mut calls = String::new();
    for (index, states) in states.chunks(states_per_function).enumerate() {
        write!(
            functions,
            "static __attribute__((noinline)) uint32_t ts_lex_{index}(TSLexer *lexer, TSStateId state, bool result, bool eof, int32_t lookahead) {{
  bool skip = false;
  switch (state) {{
    {}
    default:
      return false;
  }}
next_state:
  return 1u << 31 | (uint32_t)skip << 17 | (uint32_t)result << 16 | state;
}}

",
            states.join("\n    ")
        )?;
        write!(
            calls,
            "
      case {index}: step = ts_lex_{index}(lexer, state, result, eof, lexer->lookahead); break;"
        )?;
    }

    // Bit 31 of a step says the lexer moved to another state. Without it, the
    // step is what `ts_lex` returns.
    let driver = format!(
        "static bool ts_lex(TSLexer *lexer, TSStateId state) {{
  bool result = false;
  for (;;) {{
    bool eof = lexer->eof(lexer);
    uint32_t step;
    switch (state / {states_per_function}) {{{calls}
      default: return false;
    }}
    if (!(step >> 31)) return step;
    state = (TSStateId)step;
    result = step >> 16 & 1;
    lexer->advance(lexer, step >> 17 & 1);
  }}
}}"
    );

    Ok([
        &source[..lexer.start_byte()],
        &functions,
        &driver,
        &source[lexer.end_byte()..],
    ]
    .concat())
}

/// The source of every `case`, in state order. The functions this file writes
/// replace everything else in `ts_lex`, so any other code there is an error.
fn lexer_states<'a>(lexer: Node<'_>, source: &'a str) -> Result<Vec<&'a str>> {
    let body = lexer
        .child_by_field_name("body")
        .context("ts_lex has no body")?;
    let switch = children(body)
        .into_iter()
        .find(|node| node.kind() == "switch_statement")
        .context("ts_lex has no switch")?;
    let prologue = &source[body.start_byte()..switch.start_byte()];
    ensure!(
        prologue.split_whitespace().eq(PROLOGUE.split_whitespace()),
        "ts_lex starts with unexpected code: {prologue}"
    );
    ensure!(
        source[switch.end_byte()..body.end_byte()].trim() == "}",
        "ts_lex has code after its switch"
    );

    let cases = switch
        .child_by_field_name("body")
        .map(children)
        .unwrap_or_default();
    let Some((default, cases)) = cases.split_last() else {
        bail!("ts_lex has no states");
    };
    ensure!(
        source[default.byte_range()]
            .split_whitespace()
            .eq(["default:", "return", "false;"]),
        "ts_lex does not end with `default: return false;`"
    );

    cases
        .iter()
        .enumerate()
        .map(|(state, case)| {
            let value = case
                .child_by_field_name("value")
                .map(|value| &source[value.byte_range()]);
            ensure!(
                case.kind() == "case_statement" && value == Some(state.to_string().as_str()),
                "expected `case {state}:` in ts_lex, found {value:?}"
            );
            Ok(&source[case.byte_range()])
        })
        .collect()
}

fn children(node: Node<'_>) -> Vec<Node<'_>> {
    node.named_children(&mut node.walk()).collect()
}

fn function_name<'a>(function: Node<'_>, source: &'a str) -> Option<&'a str> {
    let name = function
        .child_by_field_name("declarator")?
        .child_by_field_name("declarator")?;
    Some(&source[name.byte_range()])
}

#[cfg(test)]
mod tests {
    use super::split;

    const PARSER: &str = "\
static const int before = 1;

static bool ts_lex(TSLexer *lexer, TSStateId state) {
  START_LEXER();
  eof = lexer->eof(lexer);
  switch (state) {
    case 0:
      if (eof) ADVANCE(2);
      ADVANCE_MAP(
        '!', 1,
        '\"', 2,
      );
      if (lookahead == ' ') SKIP(0);
      END_STATE();
    case 1:
      if (lookahead == '=') ADVANCE(2);
      END_STATE();
    case 2:
      ACCEPT_TOKEN(ts_builtin_sym_end);
      END_STATE();
    default:
      return false;
  }
}

static const int after = 1;
";

    #[test]
    fn every_state_lands_in_the_function_the_driver_calls_for_it() {
        let output = split(PARSER, 2).unwrap();

        let (before, functions) = output.split_once("static __attribute__").unwrap();
        assert_eq!(before, "static const int before = 1;\n\n");
        let (first, rest) = functions.split_once("static __attribute__").unwrap();
        let (second, driver) = rest.split_once("static bool ts_lex(").unwrap();

        assert!(first.contains("uint32_t ts_lex_0("));
        assert!(first.contains("case 0:") && first.contains("case 1:"));
        assert!(first.contains("'\"', 2,\n      );\n      if (lookahead == ' ') SKIP(0);"));
        assert!(!first.contains("case 2:"));
        assert!(second.contains("uint32_t ts_lex_1("));
        assert!(second.contains("case 2:\n      ACCEPT_TOKEN(ts_builtin_sym_end);"));
        assert!(!second.contains("case 1:"));

        assert!(driver.contains("switch (state / 2)"));
        assert!(driver.contains("case 0: step = ts_lex_0("));
        assert!(driver.contains("case 1: step = ts_lex_1("));
        assert!(!driver.contains("ts_lex_2("));
        assert!(driver.ends_with("}\n\nstatic const int after = 1;\n"));
    }

    #[test]
    fn a_lexer_with_another_shape_is_an_error() {
        for (from, to, reason) in [
            ("ts_lex(", "other(", "no ts_lex function"),
            ("  START_LEXER();", "  START_LEXER2();", "unexpected code"),
            ("case 2:", "case 3:", "expected `case 2:`"),
            ("return false;", "return true;", "does not end with"),
            (
                "  }\n}\n\nstatic",
                "  }\n  done();\n}\n\nstatic",
                "after its switch",
            ),
        ] {
            let source = PARSER.replacen(from, to, 1);
            assert_ne!(source, PARSER);
            let error = split(&source, 2).unwrap_err().to_string();
            assert!(error.contains(reason), "{error}");
        }
    }
}
