#![cfg(feature = "all-languages")]
#![allow(clippy::single_range_in_vec_init)]
//! `HighlightOptions::lines` changes how much is highlighted, never how.

use lumis::events::HighlightEvent;
use lumis::highlight::{highlight_events_with_options, Budget, HighlightOptions};
use lumis::languages::Language;
use lumis::{Annotation, HtmlLinkedBuilder};
use std::ops::{Range, RangeInclusive};
use std::path::PathBuf;

/// The open scopes of every byte, outermost first. The events must cover each
/// byte once, in order, or a dropped one would read as plain.
fn scopes(source: &str, language: Language, options: HighlightOptions<'_, '_>) -> Vec<String> {
    let mut painted = vec![String::new(); source.len()];
    let mut open = Vec::new();
    let mut covered = 0;
    for event in highlight_events_with_options(source, language, options).unwrap() {
        match &event {
            HighlightEvent::Start { language, .. } => {
                open.push(format!("{}.{language}", event.scope().unwrap()));
            }
            HighlightEvent::DecorationStart { decoration } => open.push(format!("{decoration:?}")),
            HighlightEvent::End | HighlightEvent::DecorationEnd => {
                open.pop();
            }
            HighlightEvent::Source { start, end } => {
                assert_eq!(*start, covered);
                covered = *end;
                painted[*start..*end].fill(open.join(" "));
            }
            _ => {}
        }
    }
    assert_eq!(covered, source.len());
    painted
}

fn line_bytes(source: &str) -> Vec<Range<usize>> {
    let mut start = 0;
    source
        .split_inclusive('\n')
        .map(|line| {
            let range = start..start + line.len();
            start = range.end;
            range
        })
        .collect()
}

/// The one-based lines of `source` that hold any highlight.
fn highlighted(source: &str, lines: &[RangeInclusive<usize>]) -> Vec<usize> {
    let painted = scopes(source, Language::Rust, HighlightOptions::new().lines(lines));
    line_bytes(source)
        .into_iter()
        .enumerate()
        .filter(|(_, bytes)| painted[bytes.clone()].iter().any(|scope| !scope.is_empty()))
        .map(|(index, _)| index + 1)
        .collect()
}

fn scope_of(source: &str, text: &str, language: Language, lines: RangeInclusive<usize>) -> String {
    let lines = [lines];
    let at = source.rfind(text).unwrap();
    scopes(source, language, HighlightOptions::new().lines(&lines))[at].clone()
}

#[test]
fn every_sample_keeps_its_scopes_in_the_lines_and_none_outside() {
    let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../samples");
    let mut compared = 0;
    for entry in std::fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        let Ok(source) = std::fs::read_to_string(&path) else {
            continue;
        };
        let name = path.file_name().unwrap().to_string_lossy();
        let language = Language::guess(Some(&name), &source);
        let bytes = line_bytes(&source);
        if language == Language::PlainText || bytes.len() < 6 || bytes.len() > 2_000 {
            continue;
        }

        let (third, half) = (bytes.len() / 3, bytes.len() / 2);
        let few = vec![half + 1..=half + 5, third..=third + 2];
        let many = (3..=bytes.len())
            .step_by(7)
            .map(|line| line..=line)
            .collect();
        let options = HighlightOptions::new().budget(Budget::new().time_limit(None));
        let whole = scopes(&source, language, options);
        for lines in [few, many] {
            let some = scopes(&source, language, options.lines(&lines));
            for (index, bytes) in bytes.iter().enumerate() {
                let number = index + 1;
                if lines.iter().any(|lines| lines.contains(&number)) {
                    assert_eq!(some[bytes.clone()], whole[bytes.clone()], "{name}:{number}");
                } else {
                    assert!(
                        some[bytes.clone()].iter().all(String::is_empty),
                        "{name}:{number}"
                    );
                }
            }
        }
        compared += 1;
    }
    assert!(compared > 90, "compared {compared} samples");
}

#[test]
fn a_reference_takes_the_color_of_a_definition_outside_the_lines() {
    let source = "function load(options) {\n  const size = 1;\n\n  return options;\n}\n";

    assert_eq!(
        scope_of(source, "options", Language::TypeScript, 4..=4),
        "variable.parameter.typescript"
    );
    assert_eq!(
        scope_of(
            "function load() {\n  return options;\n}\n",
            "options",
            Language::TypeScript,
            2..=2
        ),
        "variable.typescript"
    );
}

#[test]
fn a_pattern_over_two_siblings_matches_when_the_first_is_outside_the_lines() {
    // Long enough that the lines are queried on their own.
    let before = "count :: Int\ncount = 1\n\n".repeat(200);
    let source = format!("{before}greet :: IO ()\ngreet = do\n  return ()\n");

    assert_eq!(
        scope_of(&source, "greet =", Language::Haskell, 602..=602),
        "function.haskell"
    );
}

#[test]
fn an_empty_node_at_the_start_of_the_lines_keeps_its_span() {
    let formatter = HtmlLinkedBuilder::new()
        .language(Language::Markdown)
        .build()
        .unwrap();
    let options = HighlightOptions::new().lines(&[2..=2]);
    let html = lumis::highlight_with_options("- one\n\n  two\n", formatter, options);

    assert!(
        html.contains(r#"data-line="2"><span class="l-punctuation-special"></span></span>"#),
        "{html}"
    );
}

#[test]
fn many_lines_of_a_flat_list_stay_within_the_default_time_limit() {
    // `(array (string) @string)` stays open across the whole array, so a query
    // for any one line visits every element.
    let source = format!("[\n{}0]\n", "1,\n".repeat(20_000));
    // Few enough that the lines are queried one by one at first.
    let lines: Vec<_> = (2..20_000).step_by(400).map(|line| line..=line).collect();
    let some = scopes(
        &source,
        Language::JSON,
        HighlightOptions::new().lines(&lines),
    );

    let last = line_bytes(&source)[lines.last().unwrap().start() - 1].start;
    for start in [2, last] {
        assert_eq!(some[start], "number.json");
        assert_eq!(some[start + 2], "");
    }
}

#[test]
fn ranges_may_be_unordered_overlapping_reversed_or_outside_the_source() {
    let source = "let a = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;";
    let reversed = RangeInclusive::new(3, 1);

    assert_eq!(highlighted(source, &[3..=4, 1..=1]), [1, 3, 4]);
    assert_eq!(highlighted(source, &[2..=3, 1..=2]), [1, 2, 3]);
    assert_eq!(highlighted(source, &[0..=1]), [1]);
    assert_eq!(highlighted(source, &[4..=usize::MAX]), [4]);
    assert_eq!(highlighted(source, &[9..=12]), Vec::<usize>::new());
    assert_eq!(highlighted(source, &[reversed]), Vec::<usize>::new());
    assert_eq!(highlighted(source, &[]), Vec::<usize>::new());
}

#[test]
fn rainbow_brackets_keep_their_depth_and_stay_in_the_lines() {
    let source = "fn a() {\n    b((1));\n}\n";
    let options = HighlightOptions::new().rainbow_brackets(true);
    let whole = scopes(source, Language::Rust, options);
    let some = scopes(source, Language::Rust, options.lines(&[2..=2]));
    let line = 9..21;

    assert!(
        whole[15].contains("RainbowBracket { depth: 2 }"),
        "{}",
        whole[15]
    );
    assert_eq!(some[line.clone()], whole[line]);
    assert!(some[..9].iter().all(String::is_empty));
}

#[test]
fn changed_words_are_marked_in_the_lines_only() {
    let source = "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n";
    let options = HighlightOptions::new().word_diff(true);
    let some = scopes(source, Language::Diff, options.lines(&[3..=3]));
    let marked = |line: &str| {
        let at = source.find(line).unwrap();
        some[at..at + line.len()]
            .iter()
            .any(|scope| scope.contains("DiffWord"))
    };

    assert!(marked("+let a = 2;"));
    assert!(!marked("-let a = 1;"));
}

#[test]
fn annotations_may_lie_outside_the_lines() {
    let source = "let a = 1;\nlet b = 2;\n";
    let annotations = [Annotation::new(4..5, "note").unwrap()];
    let events = highlight_events_with_options(
        source,
        Language::Rust,
        HighlightOptions::new()
            .lines(&[2..=2])
            .annotations(&annotations),
    )
    .unwrap();
    assert!(events
        .iter()
        .any(|event| matches!(event, HighlightEvent::AnnotationStart { .. })));
}
