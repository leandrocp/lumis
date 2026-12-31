//! Moves parse states out of the dense table Tree-sitter generates.
//!
//! A generated parser stores a state with more than 64 entries as a full row of
//! `ts_parse_table`, one cell per symbol and mostly zeros, and every other state
//! in `ts_small_parse_table`, which lists only the symbols the state has. The
//! generator has no option for that limit. A grammar with many states just above
//! it, such as SQL, spends most of its memory on those zeros.
//!
//! Both formats answer the same lookups. The small one is searched instead of
//! indexed, which is slower, and it lists a state's symbols in another order.
//! Tree-sitter reads that order in error recovery and query analysis, where it
//! can matter in a state that reduces one symbol in two ways. SQL has none.

use anyhow::{ensure, Context, Result};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;
use tree_sitter::{Node, Parser};

/// States with more entries than this stay in the dense table.
const MAX_SMALL_ENTRIES: usize = 128;

pub(crate) fn compact_file(path: &Path) -> Result<()> {
    let source =
        fs::read_to_string(path).with_context(|| format!("failed to read {}", path.display()))?;
    let compacted = compact(&source, MAX_SMALL_ENTRIES)
        .with_context(|| format!("failed to compact the tables in {}", path.display()))?;
    fs::write(path, compacted).with_context(|| format!("failed to write {}", path.display()))
}

fn compact(source: &str, max_small_entries: usize) -> Result<String> {
    let mut parser = Parser::new();
    parser.set_language(&tree_sitter_c::LANGUAGE.into())?;
    let tree = parser
        .parse(source, None)
        .context("tree-sitter-c returned no tree")?;
    let root = tree.root_node();

    let large_state_count = large_state_count(root, source)?;
    let dense = table(root, source, "ts_parse_table")?;
    let small = table(root, source, "ts_small_parse_table")?;
    let offsets = table(root, source, "ts_small_parse_table_map")?;

    let rows = children(dense);
    let states = rows
        .iter()
        .enumerate()
        .map(|(state, row)| dense_state(*row, state, source))
        .collect::<Result<Vec<_>>>()?;
    ensure!(
        source[large_state_count.byte_range()].trim() == states.len().to_string(),
        "ts_parse_table does not have LARGE_STATE_COUNT rows"
    );

    // The error and start states are the first two and always dense. Tree-sitter
    // orders the rest by descending size.
    let kept = states
        .iter()
        .skip(2)
        .position(|entries| entries.len() <= max_small_entries)
        .map_or(states.len(), |position| position + 2);
    if kept == states.len() {
        return Ok(source.to_string());
    }

    let mut offset = small_table_len(small, source)?;
    let mut moved_states = String::new();
    let mut moved_offsets = String::new();
    for (state, entries) in states.iter().enumerate().skip(kept) {
        ensure!(
            entries.len() <= max_small_entries,
            "ts_parse_table is not ordered by size"
        );
        let groups = group_by_value(entries);
        writeln!(moved_offsets, "  [SMALL_STATE({state})] = {offset},")?;
        writeln!(moved_states, "  [{offset}] = {},", groups.len())?;
        offset += 1;
        for (value, symbols) in groups {
            writeln!(
                moved_states,
                "    {value}, {}, {},",
                symbols.len(),
                symbols.join(", ")
            )?;
            offset += 2 + symbols.len();
        }
    }

    // `SMALL_STATE` subtracts LARGE_STATE_COUNT, so the entries already in the
    // map follow the new ones without being rewritten.
    let moved_rows = rows[kept].start_byte()..end_of_list(dense);
    let edits = [
        (large_state_count.byte_range(), kept.to_string()),
        (moved_rows, String::new()),
        (end_of_list(small)..end_of_list(small), moved_states),
        (end_of_list(offsets)..end_of_list(offsets), moved_offsets),
    ];
    let mut compacted = String::with_capacity(source.len());
    let mut copied = 0;
    for (range, replacement) in edits {
        ensure!(copied <= range.start, "the tables are in another order");
        compacted.push_str(&source[copied..range.start]);
        compacted.push_str(&replacement);
        copied = range.end;
    }
    compacted.push_str(&source[copied..]);
    Ok(compacted)
}

/// The value of `#define LARGE_STATE_COUNT`.
fn large_state_count<'a>(root: Node<'a>, source: &str) -> Result<Node<'a>> {
    children(root)
        .into_iter()
        .filter(|node| node.kind() == "preproc_def")
        .find(|node| {
            node.child_by_field_name("name")
                .is_some_and(|name| &source[name.byte_range()] == "LARGE_STATE_COUNT")
        })
        .and_then(|define| define.child_by_field_name("value"))
        .context("no LARGE_STATE_COUNT")
}

/// The initializer list of the top-level array called `name`.
fn table<'a>(root: Node<'a>, source: &str, name: &str) -> Result<Node<'a>> {
    let list = children(root)
        .into_iter()
        .filter(|node| node.kind() == "declaration")
        .filter_map(|node| node.child_by_field_name("declarator"))
        .find(|init| {
            let mut declarator = init.child_by_field_name("declarator");
            while let Some(inner) =
                declarator.and_then(|node| node.child_by_field_name("declarator"))
            {
                declarator = Some(inner);
            }
            declarator.is_some_and(|node| &source[node.byte_range()] == name)
        })
        .and_then(|init| init.child_by_field_name("value"))
        .filter(|value| value.kind() == "initializer_list")
        .with_context(|| format!("no {name}"))?;
    ensure!(!list.has_error(), "{name} has a syntax error");
    Ok(list)
}

/// The symbol and value of every entry in a row of the dense table.
fn dense_state<'a>(
    row: Node<'_>,
    state: usize,
    source: &'a str,
) -> Result<Vec<(&'a str, &'a str)>> {
    let (index, entries) = initializer(row, source)?;
    ensure!(
        index == state.to_string() || index == format!("STATE({state})"),
        "expected state {state} in ts_parse_table, found {index}"
    );
    children(entries)
        .into_iter()
        .map(|entry| {
            let (symbol, value) = initializer(entry, source)?;
            Ok((symbol, &source[value.byte_range()]))
        })
        .collect()
}

/// The number of values in the small table. The last state starts at the offset
/// its designator names and runs to the end.
fn small_table_len(small: Node<'_>, source: &str) -> Result<usize> {
    let values = children(small);
    let last_state = values
        .iter()
        .rposition(|value| value.kind() == "initializer_pair")
        .context("ts_small_parse_table has no states")?;
    let (offset, _) = initializer(values[last_state], source)?;
    Ok(offset.parse::<usize>()? + values.len() - last_state)
}

/// `[index] = value`
fn initializer<'a, 'b>(pair: Node<'a>, source: &'b str) -> Result<(&'b str, Node<'a>)> {
    let index = pair
        .child_by_field_name("designator")
        .and_then(|designator| designator.named_child(0));
    let value = pair.child_by_field_name("value");
    index
        .zip(value)
        .map(|(index, value)| (&source[index.byte_range()], value))
        .with_context(|| format!("expected `[index] = value`, found {}", pair.kind()))
}

/// The small format names each value once, before the symbols that have it.
/// Lookups go through the groups in order, so the generator puts the smallest first.
fn group_by_value<'a>(entries: &[(&'a str, &'a str)]) -> Vec<(&'a str, Vec<&'a str>)> {
    let mut groups: Vec<(&str, Vec<&str>)> = Vec::new();
    let mut index_by_value = HashMap::new();
    for &(symbol, value) in entries {
        let index = *index_by_value.entry(value).or_insert(groups.len());
        if index == groups.len() {
            groups.push((value, Vec::new()));
        }
        groups[index].1.push(symbol);
    }
    groups.sort_by_key(|(_, symbols)| symbols.len());
    groups
}

/// Before the closing brace of an initializer list.
fn end_of_list(list: Node<'_>) -> usize {
    list.end_byte() - 1
}

fn children(node: Node<'_>) -> Vec<Node<'_>> {
    node.named_children(&mut node.walk())
        .filter(|child| child.kind() != "comment")
        .collect()
}

#[cfg(test)]
mod tests {
    use super::compact;
    use crate::{rewrite_parser, ParserInfo};
    use std::fs;
    use std::path::Path;
    use std::process::Command;

    /// States 2 to 5 have 5, 4, 3 and 2 entries. In state 3 a goto and an action
    /// share the number 7, and state 4's entries differ from its order of symbols.
    const PARSER: &str = "\
#define STATE_COUNT 8
#define LARGE_STATE_COUNT 6
#define SYMBOL_COUNT 9

static const uint16_t ts_parse_table[LARGE_STATE_COUNT][SYMBOL_COUNT] = {
  [STATE(0)] = {
    [0] = ACTIONS(1),
  },
  [STATE(1)] = {
    [sym_file] = STATE(9),
  },
  [STATE(2)] = {
    [sym_file] = STATE(3),
    [0] = ACTIONS(3),
    [2] = ACTIONS(5),
    [3] = ACTIONS(5),
    [8] = ACTIONS(3),
  },
  [STATE(3)] = {
    [sym_file] = STATE(7),
    [1] = ACTIONS(7),
    [4] = ACTIONS(7),
    [5] = ACTIONS(11),
  },
  [STATE(4)] = {
    [6] = ACTIONS(13),
    [2] = ACTIONS(15),
    [1] = ACTIONS(13),
  },
  [STATE(5)] = {
    [3] = ACTIONS(17),
    [8] = ACTIONS(19),
  },
};

static const uint16_t ts_small_parse_table[] = {
  [0] = 1,
    ACTIONS(21), 2,
      0,
      5,
  [5] = 2,
    ACTIONS(23), 1,
      1,
    STATE(6), 1,
      sym_file,
};

static const uint32_t ts_small_parse_table_map[] = {
  [SMALL_STATE(6)] = 0,
  [SMALL_STATE(7)] = 5,
};
";

    /// Looks up every symbol in every state, the way `ts_language_lookup` does.
    const HARNESS: &str = r#"
#include <stdio.h>

int main(void) {
  for (uint32_t state = 0; state < STATE_COUNT; state++) {
    for (uint16_t symbol = 0; symbol < SYMBOL_COUNT; symbol++) {
      unsigned found = 0;
      if (state < LARGE_STATE_COUNT) {
        found = ts_parse_table[state][symbol];
      } else {
        const uint16_t *data = &ts_small_parse_table[ts_small_parse_table_map[SMALL_STATE(state)]];
        for (uint16_t groups = *data++; groups > 0; groups--) {
          uint16_t value = *data++;
          for (uint16_t symbols = *data++; symbols > 0; symbols--) {
            if (*data++ == symbol) found = value;
          }
        }
      }
      printf("%u %u %u\n", state, symbol, found);
    }
  }
}
"#;

    fn lookups(dir: &Path, name: &str, tables: &str) -> String {
        let source = dir.join(format!("{name}.c"));
        let program = dir.join(name);
        let header = "#include <stdint.h>
#define STATE(id) id
#define ACTIONS(id) id
#define SMALL_STATE(id) ((id) - LARGE_STATE_COUNT)
enum { sym_file = 7 };
";
        fs::write(&source, format!("{header}{tables}{HARNESS}")).unwrap();
        let compiled = Command::new("cc")
            .args(["-Wall", "-Werror"])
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
        let output = Command::new(&program).output().expect("lookups should run");
        assert!(output.status.success(), "{name}: {}", output.status);
        String::from_utf8(output.stdout).unwrap()
    }

    #[test]
    fn compact_tables_answer_every_lookup_the_same() {
        let dir = std::env::temp_dir().join(format!("lumis-compact-tables-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();

        let original = lookups(&dir, "original", PARSER);
        assert_eq!(original.lines().count(), 8 * 9);
        assert!(original.contains("\n3 7 7\n") && original.contains("\n4 6 13\n"));

        for (max_small_entries, dense_states) in [(5, 2), (4, 3), (3, 4), (2, 5), (1, 6)] {
            let compacted = compact(PARSER, max_small_entries).unwrap();
            assert!(compacted.contains(&format!("LARGE_STATE_COUNT {dense_states}\n")));
            assert_eq!(compacted.matches("[STATE(").count(), dense_states);
            let name = format!("compact-{max_small_entries}");
            assert_eq!(lookups(&dir, &name, &compacted), original, "{name}");
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_a_parser_that_asks_for_it_is_compacted() {
        let path = std::env::temp_dir().join(format!("lumis-rewrite-{}.c", std::process::id()));
        for (compact_tables, dense_states) in [(false, 6), (true, 2)] {
            fs::write(&path, PARSER).unwrap();
            let info = ParserInfo {
                compact_tables,
                ..ParserInfo::default()
            };
            rewrite_parser(&path, &info).unwrap();
            let rewritten = fs::read_to_string(&path).unwrap();
            assert!(rewritten.contains(&format!("LARGE_STATE_COUNT {dense_states}\n")));
        }
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn a_parser_with_another_shape_is_an_error() {
        for (from, to, reason) in [
            ("LARGE_STATE_COUNT 6", "STATES 6", "no LARGE_STATE_COUNT"),
            (
                "LARGE_STATE_COUNT 6",
                "LARGE_STATE_COUNT 7",
                "LARGE_STATE_COUNT rows",
            ),
            ("ts_parse_table[", "other[", "no ts_parse_table"),
            ("ts_small_parse_table[", "other[", "no ts_small_parse_table"),
            ("[STATE(3)] =", "[STATE(4)] =", "expected state 3"),
            (
                "ACTIONS(21), 2,",
                "ACTIONS(21), 2 @,",
                "ts_small_parse_table has a syntax error",
            ),
            (
                "    [2] = ACTIONS(5),\n    [3] = ACTIONS(5),\n",
                "",
                "not ordered by size",
            ),
        ] {
            let source = PARSER.replacen(from, to, 1);
            assert_ne!(source, PARSER);
            let error = compact(&source, 3).unwrap_err().to_string();
            assert!(error.contains(reason), "{error}");
        }
    }
}
