defmodule Browser.Files do
  @moduledoc "Lists and reads the files of the project being browsed."

  def list do
    root()
    |> Path.join("{lib,config}/**/*.{ex,exs,heex,js,css}")
    |> Path.wildcard()
    |> Enum.map(&Path.relative_to(&1, root()))
  end

  def read(path) do
    if path in list(), do: File.read(Path.join(root(), path)), else: {:error, :enoent}
  end

  defp root, do: Application.fetch_env!(:browser, :root)
end
