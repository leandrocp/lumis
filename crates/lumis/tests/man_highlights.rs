#![cfg(feature = "lang-man")]

use lumis::{highlight::highlight_iter, languages::Language};
use std::convert::Infallible;

#[test]
fn rendered_manuals_preserve_text_and_highlight_their_structure() {
    let source = include_str!("../../../samples/man.txt");
    let option = "-q, --quiet";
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
