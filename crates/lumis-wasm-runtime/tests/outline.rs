//! The parts of `fixtures/outline.json` that need a query loaded at run time,
//! which can be newer than the runtime that loads it.

#![cfg(feature = "wasm")]

use lumis_wasm_runtime::outline::Definition;
use lumis_wasm_runtime::{grammar_name, LanguageSpec, Runtime};
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
struct Fixture {
    kinds: Vec<String>,
    unknown_kind: UnknownKind,
}

#[derive(Deserialize)]
struct UnknownKind {
    language: String,
    query: String,
    source: String,
    definitions: Vec<Expected>,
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

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

fn fixture() -> Fixture {
    let json = std::fs::read_to_string(fixtures().join("outline.json")).expect("read outline.json");
    serde_json::from_str(&json).expect("parse outline.json")
}

fn outline(language: &str, query: &str, source: &str) -> Vec<Definition> {
    let parser = format!("test-parsers/tree-sitter-{language}.wasm");
    let wasm = std::fs::read(fixtures().join(parser)).expect("read the parser");
    let runtime = Runtime::with_worker_limit(1).expect("create a runtime");
    runtime
        .load_language(LanguageSpec {
            id: language.to_string(),
            aliases: Vec::new(),
            grammar_name: grammar_name(&wasm).expect("name the grammar"),
            wasm,
            highlights: String::new(),
            injections: String::new(),
            locals: String::new(),
            brackets: String::new(),
            outline: query.to_string(),
        })
        .expect("load the language");
    runtime.outline(source, language).expect("outline succeeds")
}

#[test]
fn a_definition_of_an_unknown_kind_is_kept() {
    let case = fixture().unknown_kind;
    let found = outline(&case.language, &case.query, &case.source);
    let found: Vec<Expected> = found.iter().map(Expected::from).collect();
    assert_eq!(found, case.definitions);
}

#[test]
fn every_kind_is_known() {
    let kinds = fixture().kinds;
    let patterns: Vec<String> = kinds
        .iter()
        .map(|kind| {
            format!(
                "((pair key: (string (string_content) @name)) @definition.{kind} (#eq? @name \"{kind}\"))"
            )
        })
        .collect();
    let pairs: Vec<String> = kinds.iter().map(|kind| format!("\"{kind}\": 1")).collect();
    let source = format!("{{{}}}", pairs.join(", "));

    let found = outline("json", &patterns.join("\n"), &source);
    let found: Vec<&str> = found.iter().map(|found| found.kind.as_str()).collect();
    assert_eq!(found, kinds);
}
