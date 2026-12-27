defmodule Journal.MixProject do
  use Mix.Project

  def project do
    [
      app: :journal,
      version: "0.1.0",
      elixir: "~> 1.18",
      deps: deps()
    ]
  end

  def application do
    [extra_applications: [:logger]]
  end

  defp deps do
    [
      {:nimble_publisher, "~> 2.2"},
      {:phoenix_live_view, "~> 1.2"}
    ]
  end
end
