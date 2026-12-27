mod pages;

use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{Html, Redirect};
use axum::routing::get;
use axum::{Form, Router};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Clone, Deserialize)]
struct Paste {
    language: String,
    text: String,
}

type Pastes = Arc<RwLock<HashMap<Uuid, Paste>>>;

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let app = Router::new()
        .route("/", get(new_paste).post(create_paste))
        .route("/{id}", get(show_paste))
        .with_state(Pastes::default());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:3000").await?;
    axum::serve(listener, app).await
}

async fn new_paste() -> Html<String> {
    Html(pages::form())
}

async fn create_paste(State(pastes): State<Pastes>, Form(paste): Form<Paste>) -> Redirect {
    let id = Uuid::new_v4();
    pastes.write().unwrap().insert(id, paste);
    Redirect::to(&format!("/{id}"))
}

async fn show_paste(
    State(pastes): State<Pastes>,
    Path(id): Path<Uuid>,
) -> Result<Html<String>, StatusCode> {
    let paste = pastes.read().unwrap().get(&id).cloned();
    let paste = paste.ok_or(StatusCode::NOT_FOUND)?;
    Ok(Html(pages::paste(&paste.language, &paste.text)))
}
