defmodule Browser.Application do
  use Application

  @impl true
  def start(_type, _args) do
    children = [
      {Phoenix.PubSub, name: Browser.PubSub},
      BrowserWeb.Endpoint
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: Browser.Supervisor)
  end
end
