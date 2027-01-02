defmodule Lumis.HighlightOptionsTest do
  @moduledoc """
  Elixir's half of the cross-runtime highlight option check.

  `fixtures/highlight-options.json` lists the options every runtime must accept.
  `Lumis.highlight/2` takes them next to `:formatter` and the deprecated options,
  and `Lumis.highlight_events/3` takes them alone.
  """
  use ExUnit.Case, async: true

  @manifest_path Path.expand("../../../../fixtures/highlight-options.json", __DIR__)
  @external_resource @manifest_path

  test "accepts every highlight option in the manifest, and no other" do
    manifest = @manifest_path |> File.read!() |> Jason.decode!()
    names = Enum.map(manifest["options"], & &1["name"])
    waived = Map.keys(manifest["waived"]["elixir"])

    accepted =
      for {name, schema} <- Lumis.options_schema(),
          name != :formatter and not Keyword.has_key?(schema, :deprecated),
          do: Atom.to_string(name)

    assert length(names) > 4
    assert Enum.sort(accepted ++ waived) == Enum.sort(names)
  end
end
