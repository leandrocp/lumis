//! The queries package: every language's processed queries, published apart
//! from the parsers as `@lumis-sh/queries` and `lumis_queries`.

use crate::{
    elixir_lumis_requirement, hex_series_requirement, injected_languages, packaged_languages,
    render_template, supported_tree_sitter_series, LanguagesToml,
};
use anyhow::{bail, Context, Result};
use lumis_wasm_runtime::LanguageQueries;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

const STAGE: &str = "tmp/wasm/queries";

/// The language whose highlights query `lumis-build` derives every other
/// language's `comment` injection filter from.
const COMMENT: &str = "comment";

/// Each language's queries beside the grammar revision they are compiled
/// against, as the queries package ships them.
pub(crate) fn language_queries(toml: &LanguagesToml) -> Result<BTreeMap<String, LanguageQueries>> {
    let revision = |id: &str| -> Result<String> {
        toml.parsers
            .get(id)
            .and_then(|info| info.rev.clone())
            .with_context(|| format!("languages.toml pins no grammar revision for '{id}'"))
    };

    let mut queries = BTreeMap::new();
    for (parser, info) in &toml.parsers {
        if queries.contains_key(parser) {
            continue;
        }
        let default_name = format!("tree-sitter-{parser}");
        let wasm_name = info.wasm_name.as_deref().unwrap_or(&default_name);
        for (id, language) in packaged_languages(toml, wasm_name)? {
            let (injected, _) = injected_languages(&language.injections, &id);
            let requires = if injected.contains(&COMMENT) {
                BTreeMap::from([(COMMENT.to_string(), revision(COMMENT)?)])
            } else {
                BTreeMap::new()
            };
            let entry = LanguageQueries {
                revision: revision(&id)?,
                requires,
                highlights: language.highlights,
                injections: language.injections,
                locals: language.locals,
                brackets: language.brackets,
                language: id.clone(),
            };
            if entry.highlights.is_empty() {
                bail!("'{id}' has no processed highlights query");
            }
            queries.insert(id, entry);
        }
    }
    Ok(queries)
}

/// Write the npm and Hex queries packages under `tmp/wasm/queries`.
///
/// `version` defaults to the first of the Tree-sitter series, the same series
/// the parser packages publish under.
pub(crate) fn stage(toml: &LanguagesToml, version: Option<&str>) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let version = version.map_or_else(|| format!("{series}.0"), str::to_string);
    let queries = language_queries(toml)?;
    let count = queries.len().to_string();

    let npm = Path::new(STAGE).join("npm");
    let hex = Path::new(STAGE).join("hex/lumis_queries");
    for (out, directory) in [(&npm, "queries"), (&hex, "priv/queries")] {
        let _ = fs::remove_dir_all(out);
        let directory = out.join(directory);
        fs::create_dir_all(&directory)?;
        for (id, entry) in &queries {
            fs::write(
                directory.join(format!("{id}.json")),
                serde_json::to_vec(entry)?,
            )?;
        }
        fs::copy("templates/wasm/LICENSE", out.join("LICENSE"))?;
    }

    fs::write(
        npm.join("package.json"),
        render_template(
            "templates/queries/package.json.template",
            &[("version", &version), ("tree_sitter_series", &series)],
        )?,
    )?;
    fs::write(
        npm.join("README.md"),
        render_template(
            "templates/queries/README.md.template",
            &[("language_count", &count)],
        )?,
    )?;
    fs::write(
        hex.join("mix.exs"),
        render_template(
            "templates/queries/mix.exs.template",
            &[("version", &version)],
        )?,
    )?;
    fs::write(
        hex.join("README.md"),
        render_template(
            "templates/queries/hex.README.md.template",
            &[
                ("language_count", &count),
                ("lumis_requirement", &elixir_lumis_requirement()?),
                ("hex_requirement", &hex_series_requirement(&version)?),
            ],
        )?,
    )?;

    println!("{}", npm.display());
    println!("{}", hex.display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The catalog and its queries, read from the repository root, where
    /// `queries/processed` is.
    fn catalog() -> (LanguagesToml, BTreeMap<String, LanguageQueries>) {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        crate::tests::in_directory(&root, || {
            let toml = crate::read_languages_toml().expect("languages.toml should parse");
            let queries = language_queries(&toml).expect("queries should load");
            (toml, queries)
        })
    }

    #[test]
    fn every_language_ships_its_queries_beside_its_grammar_revision() {
        let (toml, queries) = catalog();

        assert_eq!(
            queries.keys().collect::<Vec<_>>(),
            toml.parsers.keys().collect::<Vec<_>>()
        );
        assert!(queries.len() > 100, "found {} languages", queries.len());
        for (id, entry) in &queries {
            assert_eq!(&entry.language, id);
            assert_eq!(Some(&entry.revision), toml.parsers[id].rev.as_ref());
        }
    }

    /// The runtime reads exactly what a parser package would have shipped, so
    /// a matching entry changes nothing but when the text was published.
    #[test]
    fn an_entry_is_the_queries_its_parser_package_would_ship() {
        let (toml, queries) = catalog();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let packaged = crate::tests::in_directory(&root, || {
            packaged_languages(&toml, "tree-sitter-typescript").expect("languages")
        });

        let typescript = &packaged["typescript"];
        let entry = &queries["typescript"];
        assert!(entry.highlights.len() > 1000);
        assert_eq!(entry.highlights, typescript.highlights);
        assert_eq!(entry.injections, typescript.injections);
        assert_eq!(entry.locals, typescript.locals);
        assert_eq!(entry.brackets, typescript.brackets);
    }

    #[test]
    fn a_language_that_injects_comments_requires_the_comment_grammar_its_filter_came_from() {
        let (toml, queries) = catalog();
        let comment = toml.parsers[COMMENT].rev.clone().expect("comment revision");

        assert!(queries["rust"].injections.contains("\"comment\""));
        assert_eq!(
            queries["rust"].requires,
            BTreeMap::from([(COMMENT.to_string(), comment)])
        );
        assert!(!queries["regex"].injections.contains("\"comment\""));
        assert!(queries["regex"].requires.is_empty());
        assert!(queries[COMMENT].requires.is_empty());
    }
}
