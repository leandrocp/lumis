#![cfg(all(
    feature = "lang-elixir",
    feature = "lang-go",
    feature = "lang-java",
    feature = "lang-javascript",
    feature = "lang-python",
    feature = "lang-rust",
    feature = "lang-tsx",
    feature = "lang-typescript"
))]
//! `fixtures/outline.json` holds the outline of each source; every runtime that
//! offers `outline` reads the same cases.

use lumis::outline::{Definition, OutlineError};
use lumis::{has_outline, languages::Language, outline};
use serde::Deserialize;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::str::FromStr as _;

#[derive(Deserialize)]
struct Fixture {
    no_query: Vec<String>,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    language: String,
    source: String,
    definitions: Vec<Expected>,
    paths: Vec<Vec<String>>,
}

#[derive(Debug, Deserialize, PartialEq)]
struct Expected {
    name: String,
    name_range: (usize, usize),
    kind: String,
    range: (usize, usize),
    lines: (usize, usize),
    parent: Option<usize>,
    has_error: bool,
    container: Option<String>,
    doc_lines: Option<(usize, usize)>,
}

impl From<&Definition> for Expected {
    fn from(definition: &Definition) -> Self {
        Self {
            name: definition.name.clone(),
            name_range: (definition.name_range.start, definition.name_range.end),
            kind: definition.kind.as_str().to_string(),
            range: (definition.range.start, definition.range.end),
            lines: (*definition.lines.start(), *definition.lines.end()),
            parent: definition.parent,
            has_error: definition.has_error,
            container: definition.container.clone(),
            doc_lines: definition
                .doc_lines
                .as_ref()
                .map(|lines| (*lines.start(), *lines.end())),
        }
    }
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn fixture() -> Fixture {
    let path = repo_root().join("fixtures/outline.json");
    serde_json::from_str(&std::fs::read_to_string(path).expect("read outline.json"))
        .expect("parse outline.json")
}

fn path_at(definitions: &[Definition], line: usize) -> Vec<String> {
    let mut path = Vec::new();
    let mut next = definitions
        .iter()
        .rposition(|definition| definition.lines.contains(&line));
    while let Some(index) = next {
        path.insert(0, definitions[index].name.clone());
        next = definitions[index].parent;
    }
    path
}

#[test]
fn outlines_match_the_fixture() {
    for case in fixture().cases {
        let language = Language::from_str(&case.language).expect("a language in the catalog");
        let definitions = outline(&case.source, language).expect("outline succeeds");

        assert!(has_outline(language), "{}", case.name);

        let actual: Vec<Expected> = definitions.iter().map(Expected::from).collect();
        assert_eq!(actual, case.definitions, "{}", case.name);

        for (index, path) in case.paths.iter().enumerate() {
            let line = index + 1;
            assert_eq!(
                &path_at(&definitions, line),
                path,
                "{} line {line}",
                case.name
            );
        }
    }
}

#[test]
fn a_long_list_of_go_names_stays_within_the_time_limit() {
    let names: Vec<String> = (0..1200).map(|index| format!("x{index}")).collect();
    let source = format!("package p\nvar {} int\n", names.join(", "));
    assert_eq!(outline(&source, Language::Go), Ok(Vec::new()));
}

#[test]
fn a_language_without_a_query_says_so() {
    for id in fixture().no_query {
        let language = Language::from_str(&id).expect("a language in the catalog");
        assert_eq!(
            outline("{}", language),
            Err(OutlineError::NoQuery(id.clone())),
            "{id}"
        );
        assert!(!has_outline(language), "{id}");
    }
}

#[test]
fn every_outline_query_has_a_case() {
    let processed = repo_root().join("queries/processed");
    let with_query: BTreeSet<String> = std::fs::read_dir(processed)
        .expect("read queries/processed")
        .map(|entry| entry.expect("readable entry"))
        .filter(|entry| entry.path().join("outline.scm").exists())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        // Inherited by the three languages, and not one itself.
        .filter(|name| name != "ecma")
        .collect();
    let with_case: BTreeSet<String> = fixture()
        .cases
        .into_iter()
        .map(|case| case.language)
        .collect();
    assert!(
        with_query.contains("typescript"),
        "found no outline queries"
    );
    assert_eq!(with_query, with_case);
}
