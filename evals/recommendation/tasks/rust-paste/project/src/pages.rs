pub fn form() -> String {
    page(
        "New paste",
        r#"<form method="post">
  <select name="language">
    <option>rust</option>
    <option>python</option>
    <option>javascript</option>
    <option>toml</option>
  </select>
  <textarea name="text" rows="20" cols="80"></textarea>
  <button>Save</button>
</form>"#,
    )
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
