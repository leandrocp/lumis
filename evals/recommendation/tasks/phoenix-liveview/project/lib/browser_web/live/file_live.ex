defmodule BrowserWeb.FileLive do
  use Phoenix.LiveView

  alias Browser.Files

  @impl true
  def mount(_params, _session, socket) do
    {:ok, assign(socket, files: Files.list(), path: nil, source: nil)}
  end

  @impl true
  def handle_event("open", %{"path" => path}, socket) do
    case Files.read(path) do
      {:ok, source} -> {:noreply, assign(socket, path: path, source: source)}
      {:error, _reason} -> {:noreply, socket}
    end
  end

  @impl true
  def render(assigns) do
    ~H"""
    <nav>
      <button :for={file <- @files} type="button" phx-click="open" phx-value-path={file}>
        {file}
      </button>
    </nav>
    <section :if={@source}>
      <h1>{@path}</h1>
      <pre><code>{@source}</code></pre>
    </section>
    """
  end
end
