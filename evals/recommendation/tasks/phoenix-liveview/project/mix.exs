defmodule Browser.MixProject do
  use Mix.Project

  def project do
    [
      app: :browser,
      version: "0.1.0",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      deps: deps()
    ]
  end

  def application do
    [mod: {Browser.Application, []}, extra_applications: [:logger]]
  end

  defp deps do
    [
      {:phoenix, "~> 1.8"},
      {:phoenix_html, "~> 4.4"},
      {:phoenix_live_view, "~> 1.2"},
      {:bandit, "~> 1.16"},
      {:jason, "~> 1.4"}
    ]
  end
end
