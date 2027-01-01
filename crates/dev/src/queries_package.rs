//! The queries package: every language's processed queries, published apart
//! from the parsers as `@lumis-sh/queries` and `lumis_queries`.

use crate::{
    download_at_most, fetch_packument, hex_package_files, hex_registry, hex_series_requirement,
    newest_in_series, next_patch, npm_package_files, packaged_languages, parser_download_agent,
    patch_of, read_hex_package, registry_agent, render_template, supported_tree_sitter_series,
    verify_npm_integrity, LanguagesToml, NPM_PARSER_LIMIT,
};
use anyhow::{bail, Context, Result};
use lumis_wasm_runtime::{sha256_hex, LanguageQueries, QueriesEntry, QUERIES_FORMAT};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{btree_map::Entry, BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

const STAGE: &str = "tmp/wasm/queries";

/// The npm package, which every `@lumis-sh/wasm-*` parser package depends on.
pub(crate) const NPM_PACKAGE: &str = "@lumis-sh/queries";

/// The Hex package, which `lumis` depends on.
const HEX_PACKAGE: &str = "lumis_queries";

/// The last release a release pull request prepared.
const RECORD: &str = "wasm-queries.json";

/// Each language's queries beside the grammar revision `languages.toml` pins,
/// which they are compiled against.
pub(crate) fn language_queries(toml: &LanguagesToml) -> Result<BTreeMap<String, QueriesEntry>> {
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
            let entry = QueriesEntry {
                revision: revision(&id)?,
                format: QUERIES_FORMAT,
                highlights: language.highlights,
                injections: language.injections,
                locals: language.locals,
                brackets: language.brackets,
                outline: language.outline,
            };
            if entry.highlights.is_empty() {
                bail!("'{id}' has no processed highlights query");
            }
            queries.insert(id, entry);
        }
    }
    Ok(queries)
}

/// Each language's file as `<language>.json` in `directory`, which every
/// runtime that reads an installed queries package reads.
fn stage_entries(directory: &Path, queries: &BTreeMap<String, LanguageQueries>) -> Result<()> {
    fs::create_dir_all(directory)?;
    for (id, file) in queries {
        fs::write(
            directory.join(format!("{id}.json")),
            serde_json::to_vec(file)?,
        )?;
    }
    Ok(())
}

/// Each language's file as the module a parser package's entry imports, beside
/// its JSON in the npm package. A browser cannot import JSON everywhere a bundler or a
/// CDN serves this package.
fn stage_modules(npm: &Path, queries: &BTreeMap<String, LanguageQueries>) -> Result<()> {
    for (id, file) in queries {
        fs::write(
            npm.join(format!("queries/{id}.js")),
            format!("export default {}\n", serde_json::to_string(file)?),
        )?;
    }
    fs::copy(
        "templates/queries/entry.d.ts.template",
        npm.join("entry.d.ts"),
    )?;
    Ok(())
}

/// `id`'s file: `current`, then the entry `published` holds for another
/// grammar revision.
///
/// `published` is the file the last released package shipped. When its first
/// entry is for another revision than `current`, the grammar has moved since
/// and that entry is the last one written for the revision before. Otherwise
/// its second entry still is. Older revisions are dropped, so a file never
/// holds more than two entries.
fn with_previous(
    id: &str,
    current: QueriesEntry,
    published: Option<LanguageQueries>,
) -> LanguageQueries {
    let previous = published
        .into_iter()
        .flat_map(|published| published.entries)
        .find(|entry| entry.revision != current.revision);
    LanguageQueries {
        language: id.to_string(),
        entries: std::iter::once(current).chain(previous).collect(),
    }
}

/// `id`'s file in `published`, the `queries` directory of the last released
/// package. A language that package did not have has none.
fn published_queries(published: &Path, id: &str) -> Result<Option<LanguageQueries>> {
    let file = published.join(format!("{id}.json"));
    if !file.exists() {
        return Ok(None);
    }
    let json = fs::read_to_string(&file)?;
    let queries = LanguageQueries::from_json(&json)
        .with_context(|| format!("{} is not a queries file", file.display()))?;
    if queries.language != id {
        bail!("{} describes '{}'", file.display(), queries.language);
    }
    Ok(Some(queries))
}

/// The languages `published` holds a file for.
fn published_languages(published: &Path) -> Result<BTreeSet<String>> {
    let mut ids = BTreeSet::new();
    for file in fs::read_dir(published)
        .with_context(|| format!("{} is not a directory", published.display()))?
    {
        let path = file?.path();
        if path
            .extension()
            .is_some_and(|extension| extension == "json")
        {
            if let Some(id) = path.file_stem().and_then(|id| id.to_str()) {
                ids.insert(id.to_string());
            }
        }
    }
    Ok(ids)
}

/// Each language's file as the queries package ships it. `published` is the
/// `queries` directory of the last released package, which each language's
/// previous entry comes from; without it every file holds the current entry
/// alone.
///
/// A language `published` has and `languages.toml` no longer does keeps the
/// file it was released with: a parser package still installed imports it.
fn language_files(
    toml: &LanguagesToml,
    published: Option<&Path>,
) -> Result<BTreeMap<String, LanguageQueries>> {
    let released = published
        .map(published_languages)
        .transpose()?
        .unwrap_or_default();
    let mut files = BTreeMap::new();
    for (id, current) in language_queries(toml)? {
        let published = published
            .filter(|_| released.contains(&id))
            .map(|published| published_queries(published, &id))
            .transpose()?
            .flatten();
        files.insert(id.clone(), with_previous(&id, current, published));
    }
    if let Some(published) = published {
        // The package root, or any directory beside the right one, would read
        // as a release with no languages and drop every previous entry.
        if !released.iter().any(|id| files.contains_key(id)) {
            bail!(
                "{} holds no queries file of a current language; pass the released package's `queries` directory",
                published.display()
            );
        }
        for id in released {
            if let Entry::Vacant(removed) = files.entry(id) {
                let id = removed.key();
                let file = published_queries(published, id)?
                    .with_context(|| format!("{id}.json left {}", published.display()))?;
                removed.insert(file);
            }
        }
    }
    Ok(files)
}

/// The `series` release of the npm package a parser package's dependency range
/// starts at: the first that ships every one of `languages`.
///
/// A parser package imports each of its languages' files by name, and a
/// project that already holds an older release in the range keeps it, so a
/// range that starts below a language's first release leaves that import
/// unresolved. Each release lists its languages under `lumis.languages` in its
/// `package.json`, which `packument` carries for every version.
///
/// When no release has them all, the range starts at the next one: installing
/// the parser package then fails until a release with its languages is out,
/// instead of loading a module that is not there.
pub(crate) fn first_release_with<'a>(
    packument: Option<&Value>,
    series: &str,
    languages: impl IntoIterator<Item = &'a String>,
) -> String {
    first_patch_with(packument, series, languages).map_or_else(
        || next_patch(series, packument, &[]),
        |patch| format!("{series}.{patch}"),
    )
}

/// Whether npm has a `series` release of the package that ships every one of
/// `languages`. Until it does, a parser package that imports them cannot be
/// installed, so the parser plan holds the parser back.
pub(crate) fn ships<'a>(
    packument: Option<&Value>,
    series: &str,
    languages: impl IntoIterator<Item = &'a String>,
) -> bool {
    first_patch_with(packument, series, languages).is_some()
}

/// The patch of the first `series` release that lists every one of `languages`.
fn first_patch_with<'a>(
    packument: Option<&Value>,
    series: &str,
    languages: impl IntoIterator<Item = &'a String>,
) -> Option<u64> {
    let languages: Vec<&str> = languages.into_iter().map(String::as_str).collect();
    let ships_them_all = |manifest: &Value| {
        let shipped: BTreeSet<&str> = manifest
            .pointer("/lumis/languages")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        languages.iter().all(|id| shipped.contains(id))
    };
    packument
        .and_then(|packument| packument.get("versions"))
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(_, manifest)| ships_them_all(manifest))
        .filter_map(|(version, _)| patch_of(version, series))
        .min()
}

/// Write the npm and Hex queries packages under `tmp/wasm/queries`.
///
/// `version` defaults to the first of the Tree-sitter series, the same series
/// the parser packages publish under. `published` is the `queries` directory
/// of the last released package, as [`language_files`] takes it.
pub(crate) fn stage(
    toml: &LanguagesToml,
    version: Option<&str>,
    published: Option<&Path>,
) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let version = version.map_or_else(|| format!("{series}.0"), str::to_string);
    let queries = language_files(toml, published)?;
    let count = queries.len().to_string();
    let languages = serde_json::to_string(&queries.keys().collect::<Vec<_>>())?;

    let npm = Path::new(STAGE).join("npm");
    let hex = Path::new(STAGE).join("hex/lumis_queries");
    for (out, directory) in [(&npm, "queries"), (&hex, "priv/queries")] {
        let _ = fs::remove_dir_all(out);
        stage_entries(&out.join(directory), &queries)?;
        fs::copy("templates/wasm/LICENSE", out.join("LICENSE"))?;
    }
    stage_modules(&npm, &queries)?;

    fs::write(
        npm.join("package.json"),
        render_template(
            "templates/queries/package.json.template",
            &[
                ("version", &version),
                ("tree_sitter_series", &series),
                ("languages", &languages),
            ],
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
                ("hex_requirement", &hex_series_requirement(&version)?),
            ],
        )?,
    )?;

    println!("{}", npm.display());
    println!("{}", hex.display());
    Ok(())
}

/// What a queries release resolves to, and where it is missing.
#[derive(Debug, PartialEq, serde::Serialize)]
struct ReleasePlan {
    version: String,
    npm: bool,
    hex: bool,
    /// The release each language's previous entry comes from: the newest on
    /// either registry. `None` before the first release of a series.
    published: Option<String>,
    /// The languages whose file differs from the one `published` ships.
    changed: Vec<String>,
}

/// The version a queries release takes, from what each registry has in
/// `series` and the languages that `changed` since the newest release.
///
/// Files that equal the newest release are that release, so a registry that
/// lacks it receives that exact version and one that has it receives nothing.
/// Any changed file goes to both as `prepared`, the version the release pull
/// request recorded, which has to be above whatever either registry has used.
/// A pull request has prepared none, and previews the next patch.
fn plan_release(
    series: &str,
    npm: &[String],
    hex: &[String],
    changed: Vec<String>,
    prepared: Option<&str>,
) -> Result<ReleasePlan> {
    let released: Vec<String> = npm.iter().chain(hex).cloned().collect();
    let published = newest_in_series(&released, series);
    Ok(match &published {
        Some(newest) if changed.is_empty() => ReleasePlan {
            version: newest.clone(),
            npm: !npm.contains(newest),
            hex: !hex.contains(newest),
            published,
            changed,
        },
        _ => {
            let next = next_patch(series, None, &released);
            let version = prepared.map_or_else(|| next.clone(), str::to_string);
            if patch_of(&version, series) < patch_of(&next, series) {
                bail!(
                    "{version} is not above the releases the registries have, \
                     so it cannot publish; the next free version is {next}"
                );
            }
            ReleasePlan {
                version,
                npm: true,
                hex: true,
                published,
                changed,
            }
        }
    })
}

/// What `wasm-queries.json` holds: the version the last release pull request
/// prepared, and the queries each language had then.
///
/// A release pull request opens when a language's queries are no longer the
/// ones recorded here, or the Tree-sitter series has moved past the recorded
/// version, and merging it publishes that version. The registries cannot
/// answer that question: between the merge and the publish they still hold
/// the release before.
#[derive(Debug, Default, PartialEq, Deserialize, Serialize)]
struct Record {
    version: String,
    /// Each language's [`digest`].
    languages: BTreeMap<String, String>,
}

/// What stands for a language's queries in the [`Record`]: the SHA-256 of its
/// entry as the package ships it, so the grammar revision and the entry format
/// are covered beside the query text.
fn digest(entry: &QueriesEntry) -> Result<String> {
    Ok(sha256_hex(&serde_json::to_vec(entry)?))
}

fn digests(queries: &BTreeMap<String, QueriesEntry>) -> Result<BTreeMap<String, String>> {
    queries
        .iter()
        .map(|(id, entry)| Ok((id.clone(), digest(entry)?)))
        .collect()
}

fn read_record() -> Result<Record> {
    let text = fs::read_to_string(RECORD).with_context(|| format!("could not read {RECORD}"))?;
    serde_json::from_str(&text).with_context(|| format!("invalid {RECORD}"))
}

/// The languages whose queries are not the ones `record` holds. A language the
/// catalog dropped is not one: the package keeps the file it was released with.
fn unrecorded(record: &Record, current: &BTreeMap<String, String>) -> Vec<String> {
    current
        .iter()
        .filter(|(id, digest)| record.languages.get(*id) != Some(digest))
        .map(|(id, _)| id.clone())
        .collect()
}

/// Whether a release is due: a language's queries are not the recorded ones,
/// or `record` is of another Tree-sitter series than `series`.
///
/// A new series republishes every parser, and each npm parser package requires
/// a queries release of its own series. Unchanged queries still have to be
/// released there, or every parser waits for a release nothing prepares.
fn release_due(series: &str, record: &Record, current: &BTreeMap<String, String>) -> bool {
    patch_of(&record.version, series).is_none() || !unrecorded(record, current).is_empty()
}

/// The version the next release takes, or `None` while none is due: one patch
/// above `record` and every release in `released`, so a version is never
/// prepared twice.
fn next_release(
    series: &str,
    record: &Record,
    current: &BTreeMap<String, String>,
    released: &[String],
) -> Option<String> {
    if !release_due(series, record, current) {
        return None;
    }
    let used: Vec<String> = released
        .iter()
        .chain(std::iter::once(&record.version))
        .cloned()
        .collect();
    Some(next_patch(series, None, &used))
}

/// Print the version the queries package releases next, or nothing while
/// `wasm-queries.json` records every language's queries in the supported
/// Tree-sitter series.
pub(crate) fn prepare_plan(toml: &LanguagesToml) -> Result<()> {
    let record = read_record()?;
    let series = supported_tree_sitter_series()?;
    let current = digests(&language_queries(toml)?)?;
    if !release_due(&series, &record, &current) {
        return Ok(());
    }
    let packument = fetch_packument(&registry_agent(), NPM_PACKAGE)?;
    let mut released = npm_versions(packument.as_ref());
    released.extend(hex_registry()?.remove(HEX_PACKAGE).unwrap_or_default());
    if let Some(next) = next_release(&series, &record, &current, &released) {
        let changed = unrecorded(&record, &current);
        if changed.is_empty() {
            eprintln!(
                "{RECORD} records {}, which is no release of the {series} series",
                record.version
            );
        } else {
            eprintln!(
                "the queries of {} differ from the release {RECORD} records",
                changed.join(", ")
            );
        }
        println!("{next}");
    }
    Ok(())
}

/// Record a release at `version` in `wasm-queries.json`, with the queries
/// every language has now.
pub(crate) fn prepare(toml: &LanguagesToml, version: &str) -> Result<()> {
    let languages = digests(&language_queries(toml)?)?;
    let series = supported_tree_sitter_series()?;
    let prepared = prepared_record(&series, &read_record()?, languages, version)?;
    fs::write(RECORD, serde_json::to_string_pretty(&prepared)? + "\n")?;
    Ok(())
}

/// The record after releasing `languages` at `version`, in `series`.
fn prepared_record(
    series: &str,
    record: &Record,
    languages: BTreeMap<String, String>,
    version: &str,
) -> Result<Record> {
    if !release_due(series, record, &languages) {
        bail!(
            "no language's queries have changed since {RECORD} recorded {}",
            record.version
        );
    }
    if patch_of(version, series).is_none() {
        bail!("{version} is not a release of the Tree-sitter {series} series");
    }
    Ok(Record {
        version: version.to_string(),
        languages,
    })
}

/// The versions an npm packument lists.
fn npm_versions(packument: Option<&Value>) -> Vec<String> {
    packument
        .and_then(|packument| packument.get("versions"))
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(|versions| versions.keys().cloned())
        .collect()
}

/// The language files npm publishes at `version`, by language id. The tarball
/// is the one the registry recorded when the version was published.
fn npm_release_files(packument: &Value, version: &str) -> Result<BTreeMap<String, Vec<u8>>> {
    let dist = packument
        .pointer(&format!("/versions/{version}/dist"))
        .with_context(|| format!("npm has no {NPM_PACKAGE}@{version}"))?;
    let url = dist
        .get("tarball")
        .and_then(Value::as_str)
        .with_context(|| format!("npm names no tarball for {NPM_PACKAGE}@{version}"))?;
    let tarball = download_at_most(&parser_download_agent(), url, NPM_PARSER_LIMIT)?;
    verify_npm_integrity(&tarball, dist.get("integrity").and_then(Value::as_str))?;
    let files = npm_package_files(&tarball, |path| {
        language_id(path, "package/queries/").is_some()
    })?;
    Ok(by_language(files, "package/queries/"))
}

/// The language files Hex publishes at `version`, by language id.
fn hex_release_files(version: &str) -> Result<BTreeMap<String, Vec<u8>>> {
    let files = read_hex_package(&registry_agent(), HEX_PACKAGE, version, |package| {
        hex_package_files(package, |path| language_id(path, "priv/queries/").is_some())
    })?;
    Ok(by_language(files, "priv/queries/"))
}

/// The language a package path names: `<directory><id>.json`.
fn language_id<'a>(path: &'a str, directory: &str) -> Option<&'a str> {
    path.strip_prefix(directory)?
        .strip_suffix(".json")
        .filter(|id| !id.is_empty() && !id.contains('/'))
}

fn by_language(files: BTreeMap<String, Vec<u8>>, directory: &str) -> BTreeMap<String, Vec<u8>> {
    files
        .into_iter()
        .filter_map(|(path, bytes)| Some((language_id(&path, directory)?.to_string(), bytes)))
        .collect()
}

/// The languages whose staged file is not the one in `published`, the
/// `queries` directory of the newest release. Every language, without one.
///
/// Compared as JSON, so a field an entry no longer has is a change.
fn changed_languages(
    staged: &BTreeMap<String, LanguageQueries>,
    published: Option<&Path>,
) -> Result<Vec<String>> {
    let mut changed = Vec::new();
    for (id, file) in staged {
        let released = published
            .map(|published| published.join(format!("{id}.json")))
            .filter(|released| released.exists())
            .map(|released| anyhow::Ok(serde_json::from_str(&fs::read_to_string(released)?)?))
            .transpose()?;
        if released != Some(serde_json::to_value(file)?) {
            changed.push(id.clone());
        }
    }
    Ok(changed)
}

/// Plan a release of the queries package and print it as JSON.
///
/// `prepared` is the version a release tag names, which the changed files
/// publish under. Without one the plan is a preview at the next patch.
///
/// Reads both registries, and leaves the newest release's `queries` directory
/// in `tmp/wasm/queries/published`, which [`stage`] takes as `published`. It
/// is read from npm when npm has that release and from Hex otherwise, so a
/// release that reached one registry is still the one the next builds on.
pub(crate) fn release_plan(toml: &LanguagesToml, prepared: Option<&str>) -> Result<()> {
    let series = supported_tree_sitter_series()?;
    let packument = fetch_packument(&registry_agent(), NPM_PACKAGE)?;
    let npm = npm_versions(packument.as_ref());
    let hex = hex_registry()?.remove(HEX_PACKAGE).unwrap_or_default();

    let directory = Path::new(STAGE).join("published");
    let _ = fs::remove_dir_all(&directory);
    let released: Vec<String> = npm.iter().chain(&hex).cloned().collect();
    let published = newest_in_series(&released, &series);
    if let Some(version) = &published {
        let files = match &packument {
            Some(packument) if npm.contains(version) => npm_release_files(packument, version),
            _ => hex_release_files(version),
        }
        .with_context(|| format!("cannot read the queries released as {version}"))?;
        if files.is_empty() {
            bail!("the queries released as {version} hold no language file");
        }
        fs::create_dir_all(&directory)?;
        for (id, bytes) in files {
            fs::write(directory.join(format!("{id}.json")), bytes)?;
        }
    }

    let published_directory = published.as_ref().map(|_| directory.as_path());
    let staged = language_files(toml, published_directory)?;
    let changed = changed_languages(&staged, published_directory)?;
    let plan = plan_release(&series, &npm, &hex, changed, prepared)?;
    println!(
        "{}",
        serde_json::to_string(&serde_json::json!({ "queries": plan }))?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The catalog and its queries, read from the repository root, where
    /// `queries/processed` is.
    fn catalog() -> (LanguagesToml, BTreeMap<String, QueriesEntry>) {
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
        assert!(entry.outline.contains("@definition.function"));
        assert_eq!(entry.outline, typescript.outline);
    }

    /// A parser package imports `@lumis-sh/queries/<id>`, and a browser can
    /// import a module where it cannot import JSON, so the module has to say
    /// what the JSON the other runtimes read says.
    #[test]
    fn the_npm_package_ships_each_file_as_json_and_as_the_module_a_parser_package_imports() {
        let (_, queries) = catalog();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        crate::tests::in_directory(&root, || {
            let toml = crate::read_languages_toml().expect("languages.toml should parse");
            stage(&toml, Some("0.26.0"), None).expect("the packages should stage");
        });
        let npm = root.join(STAGE).join("npm");

        let modules = fs::read_dir(npm.join("queries"))
            .expect("queries should be staged")
            .filter_map(Result::ok)
            .filter(|file| file.path().extension().is_some_and(|ext| ext == "js"))
            .count();
        assert_eq!(modules, queries.len());

        let module = fs::read_to_string(npm.join("queries/rust.js")).expect("rust.js");
        let exported = module
            .strip_prefix("export default ")
            .expect("the module default exports its file");
        let rust = LanguageQueries {
            language: "rust".into(),
            entries: vec![queries["rust"].clone()],
        };
        assert_eq!(LanguageQueries::from_json(exported).expect("a file"), rust);
        let json = fs::read_to_string(npm.join("queries/rust.json")).expect("rust.json");
        assert_eq!(LanguageQueries::from_json(&json).expect("a file"), rust);

        let package: serde_json::Value =
            serde_json::from_slice(&fs::read(npm.join("package.json")).expect("package.json"))
                .expect("package.json should parse");
        assert_eq!(package["name"], NPM_PACKAGE);
        assert_eq!(package["type"], "module");
        assert_eq!(package["exports"]["./*"]["default"], "./queries/*.js");
        assert!(npm.join("entry.d.ts").exists());
        let listed: Vec<&str> = package["lumis"]["languages"]
            .as_array()
            .expect("the package lists its languages")
            .iter()
            .filter_map(Value::as_str)
            .collect();
        assert_eq!(
            listed,
            queries.keys().map(String::as_str).collect::<Vec<_>>()
        );
    }

    fn releases<const N: usize>(versions: [(&str, &[&str]); N]) -> Value {
        let versions: serde_json::Map<String, Value> = versions
            .into_iter()
            .map(|(version, languages)| {
                let manifest = serde_json::json!({ "lumis": { "languages": languages } });
                (version.to_string(), manifest)
            })
            .collect();
        serde_json::json!({ "versions": versions })
    }

    fn floor(packument: Option<&Value>, languages: &[&str]) -> String {
        let languages: Vec<String> = languages.iter().map(ToString::to_string).collect();
        first_release_with(packument, "0.26", &languages)
    }

    #[test]
    fn a_parser_package_requires_the_first_queries_release_that_ships_all_its_languages() {
        let npm = releases([
            ("0.26.0", &["ejs"]),
            ("0.26.1", &["ejs", "erb"]),
            ("0.26.2", &["ejs", "erb", "blood"]),
            ("0.26.10", &["ejs", "erb", "blood"]),
            ("0.26.11-rc.1", &["ejs", "erb", "blood", "zig"]),
            ("0.27.0", &["ejs", "erb", "blood", "zig"]),
        ]);

        assert_eq!(floor(Some(&npm), &["ejs"]), "0.26.0");
        assert_eq!(
            floor(Some(&npm), &["ejs", "erb"]),
            "0.26.1",
            "0.26.0 has no erb, so a project holding it would not resolve the import"
        );
        assert_eq!(floor(Some(&npm), &["blood"]), "0.26.2");
        assert_eq!(
            floor(Some(&npm), &["zig"]),
            "0.26.11",
            "a prerelease and another series are not releases of this one, \
             so zig waits for the release after the newest"
        );
    }

    #[test]
    fn before_any_queries_release_a_parser_package_requires_the_first_of_the_series() {
        assert_eq!(floor(None, &["ejs"]), "0.26.0");
        assert_eq!(floor(Some(&releases([])), &["ejs"]), "0.26.0");
        let unlisted = serde_json::json!({ "versions": { "0.26.0": {} } });
        assert_eq!(
            floor(Some(&unlisted), &["ejs"]),
            "0.26.1",
            "a release that lists no languages is not known to ship any"
        );
    }

    fn entry(revision: &str, highlights: &str) -> QueriesEntry {
        QueriesEntry {
            revision: revision.into(),
            format: QUERIES_FORMAT,
            highlights: highlights.into(),
            injections: String::new(),
            locals: String::new(),
            brackets: String::new(),
            outline: String::new(),
        }
    }

    fn file<const N: usize>(entries: [&QueriesEntry; N]) -> LanguageQueries {
        LanguageQueries {
            language: "json".into(),
            entries: entries.into_iter().cloned().collect(),
        }
    }

    #[test]
    fn a_file_keeps_the_last_entry_published_for_the_revision_before() {
        let first = entry("r1", "first");
        let improved = entry("r1", "improved");
        let moved = entry("r2", "moved");
        let refreshed = entry("r2", "refreshed");
        let again = entry("r3", "again");

        assert_eq!(with_previous("json", first.clone(), None), file([&first]));
        assert_eq!(
            with_previous("json", improved.clone(), Some(file([&first]))),
            file([&improved]),
            "a new text for the same revision replaces the old one"
        );
        let after_move = with_previous("json", moved.clone(), Some(file([&improved])));
        assert_eq!(after_move, file([&moved, &improved]));
        let after_refresh = with_previous("json", refreshed.clone(), Some(after_move));
        assert_eq!(
            after_refresh,
            file([&refreshed, &improved]),
            "the previous revision's entry is carried forward unchanged"
        );
        assert_eq!(
            with_previous("json", again.clone(), Some(after_refresh)),
            file([&again, &refreshed]),
            "the revision before the previous one is dropped"
        );
    }

    #[test]
    fn a_published_directory_that_is_not_a_released_package_fails_instead_of_dropping_every_previous_entry(
    ) {
        let (toml, _) = catalog();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let package =
            std::env::temp_dir().join(format!("lumis-published-queries-{}", std::process::id()));
        let released = package.join("queries");
        fs::create_dir_all(&released).expect("a directory");
        fs::write(package.join("package.json"), "{}").expect("a package.json");

        crate::tests::in_directory(&root, || {
            let error = language_files(&toml, Some(&package.join("missing")))
                .expect_err("a missing directory");
            assert!(error.to_string().contains("is not a directory"));

            for beside in [&package, &released] {
                let error = language_files(&toml, Some(beside))
                    .expect_err("a directory with no language's file");
                assert!(
                    error
                        .to_string()
                        .contains("no queries file of a current language"),
                    "{error}"
                );
            }
        });
        let _ = fs::remove_dir_all(&package);
    }

    #[test]
    fn a_language_the_catalog_dropped_keeps_the_file_it_was_released_with() {
        let (toml, queries) = catalog();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let released = std::env::temp_dir().join(format!(
            "lumis-published-queries-dropped-{}",
            std::process::id()
        ));
        fs::create_dir_all(&released).expect("a directory");
        let dropped = LanguageQueries {
            language: "dropped".into(),
            entries: vec![entry("r1", "(dropped) @keyword")],
        };
        let json = file([&entry("r0", "(null) @constant")]);
        for (id, file) in [("dropped", &dropped), ("json", &json)] {
            fs::write(
                released.join(format!("{id}.json")),
                serde_json::to_vec(file).expect("JSON"),
            )
            .expect("a queries file");
        }

        crate::tests::in_directory(&root, || {
            let files = language_files(&toml, Some(&released)).expect("staged files");

            assert_eq!(files["dropped"], dropped);
            assert_eq!(
                files["json"].entries,
                [queries["json"].clone(), entry("r0", "(null) @constant")]
            );
            assert_eq!(files["css"].entries, [queries["css"].clone()]);
            assert_eq!(files.len(), queries.len() + 1);
        });
        let _ = fs::remove_dir_all(&released);
    }

    fn versions<const N: usize>(versions: [&str; N]) -> Vec<String> {
        versions.iter().map(ToString::to_string).collect()
    }

    fn plan(npm: &[String], hex: &[String], changed: &[&str]) -> ReleasePlan {
        plan_prepared(npm, hex, changed, None).expect("a plan")
    }

    fn plan_prepared(
        npm: &[String],
        hex: &[String],
        changed: &[&str],
        prepared: Option<&str>,
    ) -> Result<ReleasePlan> {
        plan_release(
            "0.26",
            npm,
            hex,
            changed.iter().map(ToString::to_string).collect(),
            prepared,
        )
    }

    #[test]
    fn unchanged_files_publish_nothing_where_the_newest_release_is_out() {
        let both = versions(["0.0.0-stage", "0.26.0", "0.26.1"]);

        let plan = plan(&both, &versions(["0.26.0", "0.26.1"]), &[]);

        assert_eq!(plan.version, "0.26.1");
        assert_eq!((plan.npm, plan.hex), (false, false));
        assert_eq!(plan.published.as_deref(), Some("0.26.1"));
    }

    #[test]
    fn a_registry_that_lacks_the_newest_release_gets_that_version_and_not_a_new_one() {
        let ahead = versions(["0.26.0", "0.26.9", "0.26.10"]);
        let behind = versions(["0.26.0", "0.26.9"]);

        let hex_behind = plan(&ahead, &behind, &[]);
        assert_eq!(
            hex_behind.version, "0.26.10",
            "10 is newer than 9, and Hex gets what npm already has"
        );
        assert_eq!((hex_behind.npm, hex_behind.hex), (false, true));

        let npm_behind = plan(&behind, &ahead, &[]);
        assert_eq!(npm_behind.version, "0.26.10");
        assert_eq!((npm_behind.npm, npm_behind.hex), (true, false));
    }

    #[test]
    fn a_changed_language_takes_the_next_patch_on_both_registries() {
        let plan = plan(
            &versions(["0.26.0", "0.26.3"]),
            &versions(["0.26.0", "0.26.1"]),
            &["css"],
        );

        assert_eq!(
            plan.version, "0.26.4",
            "above the highest patch either registry has used"
        );
        assert_eq!((plan.npm, plan.hex), (true, true));
        assert_eq!(plan.published.as_deref(), Some("0.26.3"));
        assert_eq!(plan.changed, ["css"]);
    }

    #[test]
    fn a_series_with_no_release_starts_at_its_first_patch() {
        let other = versions(["0.0.0-stage", "0.25.4", "0.27.0", "0.26.1-rc.1"]);

        let plan = plan(&other, &[], &["css", "rust"]);

        assert_eq!(plan.version, "0.26.0");
        assert_eq!((plan.npm, plan.hex), (true, true));
        assert_eq!(plan.published, None);
    }

    /// A tag names the version its release pull request recorded. That is the
    /// next patch unless the release before it was tagged and never published.
    #[test]
    fn changed_files_publish_under_the_version_the_release_pull_request_recorded() {
        let released = versions(["0.26.5", "0.26.6"]);

        let next = plan_prepared(&released, &released, &["css"], Some("0.26.7")).expect("a plan");
        assert_eq!(next.version, "0.26.7");
        assert_eq!((next.npm, next.hex), (true, true));

        let skipped = plan_prepared(&released, &released, &["css"], Some("0.26.8"))
            .expect("0.26.7 was tagged and never published");
        assert_eq!(skipped.version, "0.26.8");

        let first = plan_prepared(&versions(["0.25.9"]), &[], &["css"], Some("0.26.0"))
            .expect("the first release of a series");
        assert_eq!(first.version, "0.26.0");
        assert_eq!(first.published, None);

        for used in ["0.26.6", "0.26.5", "0.27.0"] {
            let error = plan_prepared(&released, &released, &["css"], Some(used))
                .expect_err("a version the registries are not below");
            assert!(error.to_string().contains("0.26.7"), "{error}");
        }
    }

    /// Re-running a tag whose release reached npm alone: the files equal that
    /// release, so Hex gets it and npm gets nothing.
    #[test]
    fn a_tag_run_again_publishes_only_where_its_version_is_missing() {
        let npm = versions(["0.26.6", "0.26.7"]);
        let hex = versions(["0.26.6"]);

        let plan = plan_prepared(&npm, &hex, &[], Some("0.26.7")).expect("a plan");

        assert_eq!(plan.version, "0.26.7");
        assert_eq!((plan.npm, plan.hex), (false, true));
    }

    fn record<const N: usize>(version: &str, languages: [(&str, &str); N]) -> Record {
        Record {
            version: version.into(),
            languages: recorded(languages),
        }
    }

    fn recorded<const N: usize>(languages: [(&str, &str); N]) -> BTreeMap<String, String> {
        languages
            .into_iter()
            .map(|(id, digest)| (id.to_string(), digest.to_string()))
            .collect()
    }

    #[test]
    fn a_release_is_due_when_a_languages_queries_are_not_the_recorded_ones() {
        let released = record("0.26.6", [("css", "c1"), ("dropped", "d1"), ("rust", "r1")]);

        assert_eq!(
            unrecorded(&released, &recorded([("css", "c1"), ("rust", "r1")])),
            Vec::<String>::new(),
            "a language the catalog dropped keeps its released file, so nothing is due"
        );
        assert_eq!(
            unrecorded(&released, &recorded([("css", "c1"), ("rust", "r2")])),
            ["rust"]
        );
        assert_eq!(
            unrecorded(
                &released,
                &recorded([("css", "c2"), ("rust", "r1"), ("zig", "z1")])
            ),
            ["css", "zig"],
            "a language with no recorded queries is new"
        );
    }

    #[test]
    fn a_digest_covers_the_grammar_revision_and_the_query_text() {
        let digest = |entry: &QueriesEntry| digest(entry).expect("a digest");
        let css = entry("r1", "(tag_name) @tag");

        assert_eq!(digest(&css), digest(&entry("r1", "(tag_name) @tag")));
        assert_ne!(digest(&css), digest(&entry("r2", "(tag_name) @tag")));
        assert_ne!(digest(&css), digest(&entry("r1", "(tag_name) @type")));
        let mut with_injections = css.clone();
        with_injections.injections = "(comment) @injection.content".into();
        assert_ne!(digest(&css), digest(&with_injections));
        assert_eq!(digest(&css).len(), 64);
    }

    /// One above the record as well as the registries: between the merge of a
    /// release pull request and its publish the registries hold the release
    /// before, and the version that is on its way must not be prepared again.
    #[test]
    fn the_next_release_is_above_the_record_and_every_published_version() {
        let published = versions(["0.0.0-stage", "0.26.5", "0.26.6"]);
        let changed = recorded([("css", "c2")]);
        let next = |recorded: &str| {
            next_release(
                "0.26",
                &record(recorded, [("css", "c1")]),
                &changed,
                &published,
            )
        };

        assert_eq!(next("0.26.6").as_deref(), Some("0.26.7"));
        assert_eq!(
            next("0.26.7").as_deref(),
            Some("0.26.8"),
            "0.26.7 is recorded and not published yet"
        );
        assert_eq!(
            next("0.26.2").as_deref(),
            Some("0.26.7"),
            "a release published since the record was written"
        );
        assert_eq!(
            next_release(
                "0.26",
                &record("0.26.6", [("css", "c2")]),
                &changed,
                &published
            ),
            None,
            "the recorded queries are the current ones"
        );
    }

    /// A new series republishes every parser, and each npm parser package
    /// requires a queries release of that series. With no query changed, the
    /// queries package still has to release there.
    #[test]
    fn a_new_tree_sitter_series_is_due_a_release_with_no_query_changed() {
        let published = versions(["0.26.5", "0.26.6"]);
        let unchanged = recorded([("css", "c1")]);
        let released = record("0.26.6", [("css", "c1")]);

        assert_eq!(
            next_release("0.27", &released, &unchanged, &published).as_deref(),
            Some("0.27.0")
        );
        assert_eq!(
            prepared_record("0.27", &released, unchanged.clone(), "0.27.0").expect("a record"),
            Record {
                version: "0.27.0".into(),
                languages: unchanged.clone(),
            }
        );
        let moved = record("0.27.0", [("css", "c1")]);
        assert_eq!(
            next_release("0.27", &moved, &unchanged, &published),
            None,
            "the series' first release is recorded"
        );
    }

    #[test]
    fn preparing_a_release_records_its_version_and_every_languages_queries() {
        let released = record("0.26.6", [("css", "c1"), ("dropped", "d1")]);
        let current = recorded([("css", "c2"), ("rust", "r1")]);

        assert_eq!(
            prepared_record("0.26", &released, current.clone(), "0.26.7").expect("a record"),
            Record {
                version: "0.26.7".into(),
                languages: current.clone(),
            }
        );
        let error = prepared_record("0.26", &released, recorded([("css", "c1")]), "0.26.7")
            .expect_err("nothing changed");
        assert!(error.to_string().contains("0.26.6"), "{error}");
        let error = prepared_record("0.26", &released, current, "0.27.0")
            .expect_err("a version of another series");
        assert!(error.to_string().contains("0.26 series"), "{error}");
    }

    /// `wasm-queries.json` is written by `dev queries-prepare`. A hand edit
    /// that drops a language or mangles a digest would open a release pull
    /// request for queries that did not change.
    #[test]
    fn the_checked_in_record_is_one_a_release_prepared() {
        let (_, queries) = catalog();
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let record = crate::tests::in_directory(&root, || read_record().expect("a record"));

        assert!(
            semver::Version::parse(&record.version).is_ok(),
            "{} is not a version",
            record.version
        );
        assert!(record.languages.len() > 100);
        for (id, digest) in &record.languages {
            assert!(
                digest.len() == 64 && digest.bytes().all(|byte| byte.is_ascii_hexdigit()),
                "{id} records {digest}"
            );
        }
        let unknown: Vec<&String> = record
            .languages
            .keys()
            .filter(|id| !queries.contains_key(*id))
            .collect();
        assert!(
            unknown.len() < 5,
            "{unknown:?} are not languages; was the record edited by hand?"
        );
    }

    #[test]
    fn a_parser_waits_until_a_queries_release_ships_all_its_languages() {
        let npm = releases([
            ("0.26.0", &["ejs"]),
            ("0.26.1", &["ejs", "erb"]),
            ("0.26.2-rc.1", &["ejs", "erb", "zig"]),
            ("0.27.0", &["ejs", "erb", "zig"]),
        ]);
        let ships = |languages: &[&str]| {
            let languages: Vec<String> = languages.iter().map(ToString::to_string).collect();
            ships(Some(&npm), "0.26", &languages)
        };

        assert!(ships(&["ejs"]));
        assert!(ships(&["ejs", "erb"]));
        assert!(
            !ships(&["zig"]),
            "a prerelease and another series ship nothing here"
        );
        assert!(!ships(&["ejs", "zig"]), "one language short");
        assert!(!super::ships(None, "0.26", &["ejs".to_string()]));
    }

    #[test]
    fn a_language_changed_when_its_file_is_not_the_released_one() {
        let released = std::env::temp_dir().join(format!(
            "lumis-published-queries-changed-{}",
            std::process::id()
        ));
        fs::create_dir_all(&released).expect("a directory");
        let same = file([&entry("r1", "same")]);
        let moved = file([&entry("r2", "moved"), &entry("r1", "before")]);
        let staged = BTreeMap::from([
            ("added".to_string(), same.clone()),
            ("field".to_string(), same.clone()),
            ("moved".to_string(), moved),
            ("same".to_string(), same.clone()),
        ]);
        for id in ["moved", "same"] {
            let mut file = same.clone();
            file.language = id.into();
            fs::write(
                released.join(format!("{id}.json")),
                serde_json::to_vec(&file).expect("JSON"),
            )
            .expect("a queries file");
        }
        fs::write(
            released.join("field.json"),
            serde_json::to_vec(&serde_json::json!({
                "language": "field",
                "entries": [{
                    "revision": "r1",
                    "requires": { "comment": "c1" },
                    "highlights": "same",
                }],
            }))
            .expect("JSON"),
        )
        .expect("a queries file");
        let staged: BTreeMap<String, LanguageQueries> = staged
            .into_iter()
            .map(|(id, mut file)| {
                file.language.clone_from(&id);
                (id, file)
            })
            .collect();

        assert_eq!(
            changed_languages(&staged, Some(&released)).expect("changed"),
            ["added", "field", "moved"],
            "a field that entries no longer have is a change to the file"
        );
        assert_eq!(
            changed_languages(&staged, None).expect("changed"),
            ["added", "field", "moved", "same"],
            "before the first release every language is new"
        );
        let _ = fs::remove_dir_all(&released);
    }

    #[test]
    fn a_package_path_names_a_language_only_as_a_json_file_in_the_queries_directory() {
        assert_eq!(
            language_id("package/queries/css.json", "package/queries/"),
            Some("css")
        );
        assert_eq!(
            language_id("priv/queries/markdown_inline.json", "priv/queries/"),
            Some("markdown_inline")
        );
        assert_eq!(
            language_id("package/queries/css.js", "package/queries/"),
            None
        );
        assert_eq!(
            language_id("package/package.json", "package/queries/"),
            None
        );
        assert_eq!(
            language_id("package/queries/nested/css.json", "package/queries/"),
            None
        );
    }
}
