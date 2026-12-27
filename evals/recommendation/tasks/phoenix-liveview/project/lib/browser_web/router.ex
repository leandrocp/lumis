defmodule BrowserWeb.Router do
  use Phoenix.Router
  import Phoenix.LiveView.Router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :put_root_layout, html: {BrowserWeb.Layouts, :root}
    plug :protect_from_forgery
  end

  scope "/", BrowserWeb do
    pipe_through :browser
    live "/", FileLive
  end
end
