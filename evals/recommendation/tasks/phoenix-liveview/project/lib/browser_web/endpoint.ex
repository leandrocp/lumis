defmodule BrowserWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :browser

  @session [store: :cookie, key: "_browser", signing_salt: "w8Lm2RtY"]

  socket "/live", Phoenix.LiveView.Socket, websocket: [connect_info: [session: @session]]

  plug Plug.Static, at: "/", from: :browser, only: ~w(assets)
  plug Plug.Static, at: "/vendor/phoenix", from: {:phoenix, "priv/static"}
  plug Plug.Static, at: "/vendor/live_view", from: {:phoenix_live_view, "priv/static"}
  plug Plug.Session, @session
  plug BrowserWeb.Router
end
