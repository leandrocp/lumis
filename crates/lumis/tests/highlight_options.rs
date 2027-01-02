//! Rust's half of the cross-runtime highlight option check.
//!
//! `fixtures/highlight-options.json` lists the options every runtime must
//! accept. Rust cannot reflect on setters at runtime, so this calls each one,
//! and reads the fields of `HighlightOptions` from its source to catch one that
//! is missing from the manifest.
#![cfg(feature = "lang-rust")]

use lumis::highlight::{Budget, HighlightOptions};
use lumis::Annotation;
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::atomic::AtomicUsize;

fn read(path: &str) -> String {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(path);
    std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

#[test]
fn highlight_options_match_the_manifest() {
    let manifest: serde_json::Value =
        serde_json::from_str(&read("../../fixtures/highlight-options.json")).unwrap();
    let expected: BTreeSet<String> = manifest["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|option| option["name"].as_str().unwrap().to_string())
        .collect();
    assert!(expected.len() > 4, "the manifest lists almost no options");
    assert!(
        manifest["waived"].get("rust").is_none(),
        "Rust is the reference and waives nothing"
    );

    let fields = syn::parse_file(&read("src/highlight.rs"))
        .unwrap()
        .items
        .into_iter()
        .find_map(|item| match item {
            syn::Item::Struct(item) if item.ident == "HighlightOptions" => Some(item.fields),
            _ => None,
        })
        .expect("HighlightOptions is declared in src/highlight.rs");
    let fields: BTreeSet<String> = fields
        .iter()
        .map(|field| field.ident.as_ref().unwrap().to_string())
        .collect();
    assert_eq!(fields, expected);
}

#[test]
fn every_option_has_a_setter() {
    let flag = AtomicUsize::new(0);
    let annotations = [Annotation::new(0..1, ()).unwrap()];
    let options = HighlightOptions::new()
        .rainbow_brackets(true)
        .word_diff(true)
        .lines(&[1..=1, 3..=4])
        .budget(Budget::new().match_limit(1))
        .cancellation(&flag)
        .annotations(&annotations);
    assert_ne!(options, HighlightOptions::new().annotations(&annotations));
}
