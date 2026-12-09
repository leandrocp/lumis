//! HEEx highlights the contents of `<script>` and `<style>` tags, and `style`
//! and `onEVENT` attributes, as JavaScript and CSS.
//!
//! Upstream queries inject neither. The pinned grammar parses these contents
//! as HEEx, so only a body without `{`, `<` or `&` is one node that can be
//! injected: a colocated hook's braces still need the grammar to read the body
//! as raw text (phoenixframework/tree-sitter-heex#37).
#![cfg(all(
    feature = "lang-heex",
    feature = "lang-javascript",
    feature = "lang-css"
))]

use lumis::{languages::Language, HighlightOptions, HtmlLinkedBuilder};

fn render(source: &str) -> String {
    let formatter = HtmlLinkedBuilder::new()
        .language(Language::HEEx)
        .build()
        .unwrap();

    lumis::highlight_with_options(source, formatter, HighlightOptions::new())
}

#[test]
fn a_script_body_highlights_as_javascript() {
    let html = render("<script type=\"module\">\n  const answer = 42;\n</script>\n");

    assert!(
        html.contains(r#"<span class="l-keyword">const</span>"#),
        "{html}"
    );
    assert!(
        html.contains(r#"<span class="l-number">42</span>"#),
        "{html}"
    );
}

#[test]
fn a_style_body_highlights_as_css() {
    let html = render("<style>\n  p.lead:hover\n</style>\n");

    assert!(html.contains(r#"<span class="l-tag">p</span>"#), "{html}");
    assert!(html.contains(r#"lead</span>"#), "{html}");
    assert!(!html.contains(r#">p.lead:hover<"#), "{html}");
}

#[test]
fn style_and_event_attributes_highlight_as_css_and_javascript() {
    let html = render("<p style=\"color: red\" onclick=\"go(1)\">x</p>\n");

    // As in HTML, the CSS grammar reads a lone declaration as a selector.
    assert!(
        html.contains(r#"<span class="l-punctuation-delimiter">:</span>"#),
        "{html}"
    );
    assert!(
        html.contains(r#"<span class="l-number">1</span>"#),
        "{html}"
    );
}

#[test]
fn a_script_with_a_javascript_type_highlights_as_javascript() {
    for script_type in ["text/javascript", "application/javascript"] {
        let html = render(&format!(
            "<script type=\"{script_type}\">\n  const answer = 42;\n</script>\n"
        ));

        assert!(
            html.contains(r#"<span class="l-keyword">const</span>"#),
            "{html}"
        );
    }
}

#[test]
fn a_script_with_another_type_keeps_its_text() {
    for script_type in ["text/plain", "text/template", "application/ld+json"] {
        let html = render(&format!(
            "<script type=\"{script_type}\">\n  const answer = 42;\n</script>\n"
        ));

        assert!(
            !html.contains(r#"<span class="l-keyword">const</span>"#),
            "{html}"
        );
    }
}

#[test]
fn a_style_with_another_type_keeps_its_text() {
    let html = render("<style type=\"text/less\">\n  p.lead:hover\n</style>\n");

    assert!(!html.contains(r#"<span class="l-tag">p</span>"#), "{html}");
}

#[test]
fn an_attribute_named_like_a_tag_is_not_a_type() {
    let html = render("<script data-type=\"x\">\n  const answer = 42;\n</script>\n");

    assert!(
        html.contains(r#"<span class="l-keyword">const</span>"#),
        "{html}"
    );
}

#[test]
fn a_type_inside_another_attribute_is_not_a_type() {
    for start_tag in [
        r#"<script data-note=" type=text/plain">"#,
        r#"<script data-note=' type=text/plain'>"#,
        r#"<script nonce={nonce(@conn, " type=x")} defer>"#,
        r#"<script data={%{foo: %{bar: 1}}} defer>"#,
    ] {
        let html = render(&format!("{start_tag}\n  const answer = 42;\n</script>\n"));

        assert!(
            html.contains(r#"<span class="l-keyword">const</span>"#),
            "{html}"
        );
    }

    let html = render("<style data-note=\" type=text/less\">\n  p.lead:hover\n</style>\n");

    assert!(html.contains(r#"<span class="l-tag">p</span>"#), "{html}");
}

#[test]
fn a_type_highlights_quoted_or_not() {
    for start_tag in [
        r#"<script type="module">"#,
        "<script type=module>",
        "<script type='module'>",
    ] {
        let html = render(&format!("{start_tag}\n  const answer = 42;\n</script>\n"));

        assert!(
            html.contains(r#"<span class="l-keyword">const</span>"#),
            "{html}"
        );
    }

    for start_tag in [
        "<script type=text/plain>",
        "<script defer type = 'text/plain'>",
        r#"<script defer type="text/plain">"#,
        r#"<script defer async type="text/plain" data-x>"#,
        r#"<script data={%{foo: 1}} type="text/plain">"#,
        r#"<script data-a="x" type="text/plain" data-b>"#,
    ] {
        let html = render(&format!("{start_tag}\n  const answer = 42;\n</script>\n"));

        assert!(
            !html.contains(r#"<span class="l-keyword">const</span>"#),
            "{html}"
        );
    }

    for start_tag in [r#"<style type="text/css">"#, "<style type=text/css>"] {
        let html = render(&format!("{start_tag}\n  p.lead:hover\n</style>\n"));

        assert!(html.contains(r#"<span class="l-tag">p</span>"#), "{html}");
    }
}

#[test]
fn other_tags_keep_their_text() {
    let html = render("<p>const answer = 42;</p>\n");

    assert!(
        !html.contains(r#"<span class="l-keyword">const</span>"#),
        "{html}"
    );
}
