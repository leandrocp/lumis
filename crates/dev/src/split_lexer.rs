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
    use std::fs;
    use std::path::Path;
    use std::process::Command;

    const LEXER: &str = "\
static bool ts_lex(TSLexer *lexer, TSStateId state) {
  START_LEXER();
  eof = lexer->eof(lexer);
  switch (state) {
    case 0:
      if (eof) ADVANCE(4);
      ADVANCE_MAP(
        '!', 1,
        '\"', 2,
      );
      if (lookahead == ' ') SKIP(3);
      END_STATE();
    case 1:
      ACCEPT_TOKEN(1);
      if (lookahead == '=') ADVANCE(3);
      END_STATE();
    case 2:
      if (lookahead == '=') ADVANCE(1);
      END_STATE();
    case 3:
      if (lookahead == '!') ADVANCE(0);
      if (lookahead == ' ') SKIP(0);
      if (lookahead == '=') ADVANCE(4);
      END_STATE();
    case 4:
      ACCEPT_TOKEN(2);
      END_STATE();
    default:
      return false;
  }
}
";

    /// Runs `ts_lex` from every state, and one past the last, on every string
    /// of up to five characters, and prints everything a parser can observe.
    const HARNESS: &str = r#"
#include <stdio.h>
#include <string.h>

static const char *input;
static size_t position, marked;
static char advances[16];

static void advance(TSLexer *lexer, bool skip) {
  advances[strlen(advances)] = skip ? 's' : 'a';
  if (input[position]) position++;
  lexer->lookahead = input[position];
}
static void mark_end(TSLexer *lexer) { (void)lexer; marked = position; }
static bool at_eof(const TSLexer *lexer) { (void)lexer; return !input[position]; }

int main(void) {
  const char alphabet[] = "!\"= x";
  for (int length = 0, count = 1; length <= 5; length++, count *= 5) {
    for (int n = 0; n < count; n++) {
      char text[6] = {0};
      for (int i = 0, rest = n; i < length; i++, rest /= 5) text[i] = alphabet[rest % 5];
      for (int state = 0; state <= 5; state++) {
        input = text;
        position = marked = 0;
        memset(advances, 0, sizeof advances);
        TSLexer lexer = {.lookahead = text[0], .advance = advance, .mark_end = mark_end, .eof = at_eof};
        bool result = ts_lex(&lexer, state);
        printf("%d [%s] result=%d symbol=%d marked=%zu position=%zu %s\n", state, text, result,
               lexer.result_symbol, marked, position, advances);
      }
    }
  }
}
"#;

    fn run(dir: &Path, name: &str, lexer: &str) -> String {
        let source = dir.join(format!("{name}.c"));
        let program = dir.join(name);
        fs::write(
            &source,
            format!("#include \"tree_sitter/parser.h\"\n\n{lexer}{HARNESS}"),
        )
        .unwrap();
        let header = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../lumis/vendored_parsers/tree-sitter-bash/src");
        let compiled = Command::new("cc")
            .arg("-I")
            .arg(header)
            .arg(&source)
            .arg("-o")
            .arg(&program)
            .output()
            .expect("cc should run");
        assert!(
            compiled.status.success(),
            "{}",
            String::from_utf8_lossy(&compiled.stderr)
        );
        let output = Command::new(&program).output().expect("lexer should run");
        assert!(output.status.success(), "{name}: {}", output.status);
        String::from_utf8(output.stdout).unwrap()
    }

    #[test]
    fn a_split_lexer_behaves_like_the_original() {
        let dir = std::env::temp_dir().join(format!("lumis-split-lexer-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();

        let original = run(&dir, "original", LEXER);
        assert_eq!(original.lines().count(), 3_906 * 6);
        assert!(
            original.contains("\n0 [!=] result=1 symbol=1 marked=1 position=2 aa\n"),
            "a token accepted before the last advance is still returned"
        );

        for (states_per_function, functions) in [(1, 5), (2, 3), (256, 1)] {
            let lexer = split(LEXER, states_per_function).unwrap();
            assert_eq!(lexer.matches("noinline").count(), functions);
            let output = run(&dir, &format!("split-{states_per_function}"), &lexer);
            let difference = original.lines().zip(output.lines()).find(|(a, b)| a != b);
            assert_eq!(difference, None, "{states_per_function} states each");
            assert_eq!(output.len(), original.len());
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_lexer_with_another_shape_is_an_error() {
        for (from, to, reason) in [
            ("ts_lex(", "other(", "no ts_lex function"),
            ("START_LEXER();", "START_LEXER2();", "unexpected code"),
            ("case 2:", "case 3:", "expected `case 2:`"),
            ("return false;", "return true;", "does not end with"),
            ("  }\n}\n", "  }\n  done();\n}\n", "after its switch"),
        ] {
            let source = LEXER.replacen(from, to, 1);
            assert_ne!(source, LEXER);
            let error = split(&source, 2).unwrap_err().to_string();
            assert!(error.contains(reason), "{error}");
        }
    }
}
