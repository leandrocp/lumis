defmodule Lumis.OutlineTest do
  @moduledoc """
  `Lumis.outline/2` against `fixtures/outline.json`, which every runtime that
  offers it reads.
  """
  use ExUnit.Case, async: true

  @fixture_path Path.expand("../../../../../fixtures/outline.json", __DIR__)
  @external_resource @fixture_path

  defp fixture, do: @fixture_path |> File.read!() |> Jason.decode!()

  defp expected(definition) do
    %Lumis.Definition{
      name: definition["name"],
      name_range: List.to_tuple(definition["name_range"]),
      kind: String.to_existing_atom(definition["kind"]),
      range: List.to_tuple(definition["range"]),
      lines: line_range(definition["lines"]),
      doc_lines: line_range(definition["doc_lines"]),
      parent: definition["parent"],
      container: definition["container"],
      has_error: definition["has_error"]
    }
  end

  defp line_range(nil), do: nil
  defp line_range([first, last]), do: first..last

  defp path(definitions, line) do
    definitions
    |> Enum.reverse()
    |> Enum.find(&(line in &1.lines))
    |> Stream.unfold(fn
      nil -> nil
      found -> {found.name, found.parent && Enum.at(definitions, found.parent)}
    end)
    |> Enum.reverse()
  end

  test "matches the fixture" do
    cases = fixture()["cases"]
    assert length(cases) >= 15

    for %{"name" => name, "language" => language, "source" => source} = entry <- cases do
      assert {:ok, definitions} = Lumis.outline(source, language)
      assert definitions == Enum.map(entry["definitions"], &expected/1), name

      for {expected, line} <- Enum.with_index(entry["paths"], 1) do
        assert path(definitions, line) == expected, "#{name}, line #{line}"
      end

      assert Lumis.outline!(source, language) == definitions
      assert Lumis.has_outline?(language), language
    end
  end

  test "a language without an outline query is an error, not an empty list" do
    for language <- fixture()["no_query"] ++ ["not-a-language"] do
      assert {:error, %Lumis.OutlineError{reason: :no_query} = error} =
               Lumis.outline("{}", language)

      assert Exception.message(error) =~ "no outline query"
      assert_raise Lumis.OutlineError, fn -> Lumis.outline!("{}", language) end
      refute Lumis.has_outline?(language), language
    end

    assert Lumis.outline("", "elixir") == {:ok, []}
  end

  test "a parser the project does not depend on is a parser error" do
    assert {:error, %Lumis.ParserError{reason: :not_installed, package: "lumis_wasm_zig"}} =
             Lumis.outline("const a = 1;", "zig")

    refute Lumis.has_outline?("zig")
  end

  test "detects the language" do
    source = "#!/usr/bin/env python\ndef load():\n    pass\n"

    assert [%{name: "load"}] = Lumis.outline!(source, nil)
    assert [%{name: "load"}] = Lumis.outline!(source, "lib/load.py")
  end
end
