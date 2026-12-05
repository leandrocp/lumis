#![cfg(feature = "lang-man")]

use lumis::{highlight::highlight_iter, languages::Language};
use std::convert::Infallible;

#[test]
fn rendered_manuals_preserve_text_and_highlight_their_structure() {
    for (source, option) in [
        (include_str!("../../../samples/man.txt"), "-q, --quiet"),
        (
            include_str!("../../../fixtures/regressions/man-bsd.txt"),
            "-q",
        ),
    ] {
        let mut rendered = String::new();
        let mut captures = Vec::new();
        highlight_iter(source, Language::Man, None, |text, _, _, scope, _| {
            rendered.push_str(text);
            captures.push((text.to_owned(), scope));
            Ok::<_, Infallible>(())
        })
        .unwrap();
        assert_eq!(rendered, source);
        for (text, scope) in [
            ("OPTIONS", "markup.heading.2"),
            (option, "variable.parameter"),
            ("sort(1)", "markup.link.label"),
            ("uniq(1)", "markup.link.label"),
        ] {
            assert!(
                captures
                    .iter()
                    .any(|(value, kind)| value.trim() == text && *kind == scope),
                "missing {scope} for {text:?}: {captures:?}"
            );
        }
        assert!(
            captures
                .iter()
                .any(|(text, scope)| text.contains("Suppress the summary.") && scope.is_empty()),
            "expected unstyled option description: {captures:?}"
        );
    }
}

#[cfg(feature = "lang-c")]
#[test]
fn c_injections_are_limited_to_c_synopses_and_program_source() {
    const PROTOTYPE: &str = "#include <stdio.h>\n       int example(void);";
    for (heading, body, eol, expect_c) in [
        ("SYNOPSIS", PROTOTYPE, "\n", true),
        ("SYNOPSIS", PROTOTYPE, "\r\n", true),
        (
            "DESCRIPTION\n   Program source",
            "int main(void) {}",
            "\n",
            true,
        ),
        ("SYNOPSIS", "example [-q] file", "\n", false),
        ("DESCRIPTION", PROTOTYPE, "\n", false),
    ] {
        let page = format!("EXAMPLE(3)\n\n{heading}\n       {body}\n\nExample manual\n")
            .replace('\n', eol);
        let mut c_tokens = Vec::new();
        highlight_iter(&page, Language::Man, None, |text, lang, _, scope, _| {
            if lang == Language::C {
                c_tokens.push((text.to_owned(), scope));
            }
            Ok::<_, Infallible>(())
        })
        .unwrap();
        if expect_c {
            assert!(
                c_tokens
                    .iter()
                    .any(|(text, scope)| text == "int" && *scope == "type.builtin"),
                "{heading:?}: {c_tokens:?}"
            );
        } else {
            assert!(c_tokens.is_empty(), "{heading:?}: {c_tokens:?}");
        }
    }
}
