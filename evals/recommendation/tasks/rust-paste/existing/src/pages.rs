use lumis::languages::Language;
use lumis::{HtmlInlineBuilder, highlight, themes};

const EXAMPLE: &str = r#"curl http://127.0.0.1:3000 \
  --data language=rust \
  --data-urlencode text@src/main.rs"#;

pub fn form() -> String {
    let form = r#"<form method="post">
  <select name="language">
    <option>rust</option>
    <option>python</option>
    <option>javascript</option>
    <option>toml</option>
  </select>
  <textarea name="text" rows="20" cols="80"></textarea>
  <button>Save</button>
</form>"#;
    page("New paste", &format!("{form}<h2>From a terminal</h2>{}", example()))
}

fn example() -> String {
    let formatter = HtmlInlineBuilder::new()
        .language(Language::Bash)
        .theme(themes::get("github_light").ok())
        .build()
        .unwrap();
    highlight(EXAMPLE, formatter)
}

pub fn paste(language: &str, text: &str) -> String {
    page(language, &format!("<pre>{}</pre>", escape(text)))
}

fn page(title: &str, body: &str) -> String {
    let title = escape(title);
    format!("<!doctype html><title>{title}</title><body>{body}</body>")
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
