use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::TrimStrings;
use laravel::prelude::*;
use laravel::view::{Html, View};
use lumis::languages::Language;
use lumis::{HtmlInlineBuilder, themes};

const EXAMPLE: &str = "fn main() {\n    println!(\"Hello from Lumis\");\n}\n";

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_routing(|routing, _| {
            routing
                .routes(|route| {
                    route.get("/", show);
                })
                .api(|route| {
                    route.post("/highlight", highlight);
                });
        })
        .with_middleware(|middleware, _| {
            middleware.replace(TrimStrings::except(["code"]));
        })
}

#[laravel::input]
#[validate(anyone)]
pub struct Source {
    pub filename: Option<String>,
    pub code: Option<String>,
}

pub async fn show() -> View {
    editor(Some("main.rs"), EXAMPLE)
}

pub async fn highlight(Valid(source): Valid<Source>) -> View {
    editor(source.filename.as_deref(), &source.code.unwrap_or_default()).fragment("output")
}

fn editor(filename: Option<&str>, code: &str) -> View {
    let language = Language::guess(filename, code);

    let formatter = HtmlInlineBuilder::new()
        .language(language)
        .theme(themes::get("catppuccin_mocha").ok())
        .build()
        .expect("the formatter has a language and a theme");

    view(
        "editor",
        data! { filename => filename.unwrap_or_default(), code, language => language.name() },
    )
    .with_html("highlighted", Html::raw(lumis::highlight(code, formatter)))
}
