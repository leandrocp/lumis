import Config

config :browser, root: Path.expand("..", __DIR__)

config :browser, BrowserWeb.Endpoint,
  adapter: Bandit.PhoenixAdapter,
  url: [host: "localhost"],
  http: [port: 4000],
  secret_key_base: String.duplicate("a", 64),
  live_view: [signing_salt: "k3Jx9Qpz"]
