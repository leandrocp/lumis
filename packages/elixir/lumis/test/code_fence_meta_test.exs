defmodule Lumis.CodeFenceMetaTest do
  @moduledoc """
  Elixir's half of the code fence meta parity check.

  `fixtures/code-fence-meta.json` holds one expected result per case, and
  `crates/lumis-core/src/code_fence.rs` asserts Rust produces it.
  `Lumis.parse_code_fence_meta/1` calls that Rust, so a difference here is in
  how the result crosses the NIF into `Lumis.CodeFenceMeta`.
  """
  use ExUnit.Case, async: true

  @fixture_path Path.expand("../../../../fixtures/code-fence-meta.json", __DIR__)
  @external_resource @fixture_path

  for %{"name" => name, "meta" => meta, "expected" => expected} <-
        @fixture_path |> File.read!() |> Jason.decode!() |> Map.fetch!("cases") do
    @meta meta
    @expected expected

    test "reads the shared case #{inspect(name)}" do
      assert Lumis.parse_code_fence_meta(@meta) == expected_meta(@expected)
    end
  end

  defp expected_meta(expected) do
    %Lumis.CodeFenceMeta{
      theme: expected["theme"],
      pre_class: expected["preClass"],
      highlight_lines:
        expected["highlightLines"] &&
          Enum.map(expected["highlightLines"], fn [first, last] -> first..last end),
      highlight_lines_style:
        case expected["highlightLinesStyle"] do
          "theme" -> :theme
          style -> style
        end,
      highlight_lines_class: expected["highlightLinesClass"],
      include_highlights: expected["includeHighlights"],
      unrecognized: Enum.map(expected["unrecognized"] || [], &{&1["name"], &1["value"]})
    }
  end
end
