#![cfg(feature = "lang-swift")]

use lumis::{highlight::highlight_iter, languages::Language};

#[test]
fn modifier_words_used_as_names_highlight_as_names() {
    for (source, word, expected) in [
        ("let weak = 1", "weak", "variable"),
        ("print(convenience)", "convenience", "variable"),
        ("a.override", "override", "variable.member"),
        ("class A { var weak = 1 }", "weak", "variable.member"),
        (
            "protocol P { var required: Int { get } }",
            "required",
            "variable.member",
        ),
        ("f(override: 1)", "override", "variable.member"),
        ("func f(indirect: Int) {}", "indirect", "variable.parameter"),
        ("func f<T>() where lazy: Q {}", "lazy", "variable.parameter"),
        (
            "func f<T>() where weak == Int {}",
            "weak",
            "variable.parameter",
        ),
        ("func required() {}", "required", "function.method"),
        ("unowned()", "unowned", "function.call"),
        ("a.override()", "override", "function.call"),
        ("class A { weak var b: B? }", "weak", "keyword"),
        (
            "class A { override func f() {} }",
            "override",
            "keyword.modifier",
        ),
    ] {
        let mut scopes = Vec::new();
        highlight_iter(source, Language::Swift, None, |text, _, _, scope, _| {
            if text == word {
                scopes.push(scope);
            }
            Ok::<_, std::convert::Infallible>(())
        })
        .unwrap();

        assert_eq!(scopes, [expected], "{word} in {source}");
    }
}
