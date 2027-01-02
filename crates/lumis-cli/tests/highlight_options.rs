//! The CLI's half of the cross-runtime highlight option check.
//!
//! `fixtures/highlight-options.json` lists the options every runtime must
//! accept. They are flags of `lumis highlight`, next to the formatter options
//! `fixtures/formatter-options.json` lists and the flags in `OTHER_FLAGS`.

use assert_cmd::cargo::cargo_bin_cmd;
use serde_json::Value;
use std::collections::BTreeSet;
use std::path::PathBuf;

/// What to read, how to write it, where the CLI keeps its files, and the three
/// flags that style what the formatter option `--highlight-lines` marks.
const OTHER_FLAGS: [&str; 11] = [
    "--language",
    "--formatter",
    "--theme",
    "--data-dir",
    "--config",
    "--verbose",
    "--help",
    "--version",
    "--highlight-lines-background",
    "--highlight-lines-class",
    "--highlight-lines-style",
];

fn fixture(name: &str) -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(name);
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn flags(option: &Value) -> Vec<String> {
    let name = option["name"].as_str().unwrap();
    option["spelling"]["cli"].as_array().map_or_else(
        || vec![format!("--{}", name.replace('_', "-"))],
        |flags| {
            flags
                .iter()
                .map(|flag| format!("--{}", flag.as_str().unwrap()))
                .collect()
        },
    )
}

/// The flags `lumis highlight --help` lists. One starts its line, after an
/// optional short form, so a flag a description mentions is not read as one.
fn listed_flags() -> BTreeSet<String> {
    let output = cargo_bin_cmd!("lumis")
        .args(["highlight", "--help"])
        .output()
        .unwrap();
    assert!(output.status.success(), "lumis highlight --help failed");
    String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(str::trim_start)
        .filter(|line| line.starts_with('-'))
        .filter_map(|line| {
            line.split_whitespace()
                .take(2)
                .find(|word| word.starts_with("--"))
        })
        .map(str::to_string)
        .collect()
}

#[test]
fn highlight_accepts_every_option_in_the_manifest_and_no_other() {
    let manifest = fixture("highlight-options.json");
    let waived = manifest["waived"]["cli"].as_object().unwrap();
    let options = manifest["options"].as_array().unwrap();
    assert!(options.len() > 4, "the manifest lists almost no options");
    for name in waived.keys() {
        assert!(
            options.iter().any(|option| option["name"] == name.as_str()),
            "`{name}` is waived but is not an option"
        );
    }
    let expected: BTreeSet<String> = options
        .iter()
        .filter(|option| !waived.contains_key(option["name"].as_str().unwrap()))
        .flat_map(flags)
        .collect();

    let formatter_options = fixture("formatter-options.json");
    let other: BTreeSet<String> = formatter_options["formatters"]
        .as_object()
        .unwrap()
        .values()
        .flat_map(|formatter| formatter["options"].as_array().unwrap())
        .flat_map(flags)
        .chain(OTHER_FLAGS.map(str::to_string))
        .collect();

    let accepted: BTreeSet<String> = listed_flags().difference(&other).cloned().collect();
    assert_eq!(accepted, expected);
}
