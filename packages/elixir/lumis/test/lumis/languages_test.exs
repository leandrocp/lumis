defmodule Lumis.LanguagesTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog

  test "does not load a parser for plaintext aliases" do
    plaintext = Enum.find(Lumis.Languages.available(), &(&1.id == "plaintext"))

    for name <- [plaintext.id | plaintext.aliases] do
      assert :ok = Lumis.Languages.load(name)
    end
  end

  test "loads a parser and reuses it" do
    assert :ok = Lumis.Languages.load("diff")
    assert Lumis.Native.has_language("diff")
    assert :ok = Lumis.Languages.load("diff")
  end

  test "loads by alias, atom and list" do
    assert :ok = Lumis.Languages.load(:json)
    assert :ok = Lumis.Languages.load(["json", :plaintext])
    assert Lumis.Native.has_language("json")
  end

  test "reports an unknown language rather than loading nothing quietly" do
    assert {:error, :unknown_language} = Lumis.Languages.load("not-a-language")
  end

  # `dockerfile` is staged but named nowhere else, so it is only in memory if
  # this call put it there. Any language the rest of the suite touches would
  # pass whether or not the list stopped early.
  test "a failure in a list does not cost the languages after it" do
    refute "dockerfile" in Lumis.Languages.loaded()

    assert {:error, failures} = Lumis.Languages.load(["not-a-language", "dockerfile"])
    assert failures == %{"not-a-language" => :unknown_language}
    assert "dockerfile" in Lumis.Languages.loaded()
  end

  # A `Lumis.ParserError` is a struct, and a struct is a map, so it reaches the
  # same clause a nested bundle's failures do unless that clause excludes one.
  # Merging it would spread `:reason`, `:language` and `:__struct__` across the
  # result and lose which language failed. Provoking a real `:store_full` means
  # filling a Wasm store, so the clause order is pinned here instead.
  describe "collect_failure/3" do
    test "files an exception under the language that failed, rather than merging it" do
      error = %Lumis.ParserError{reason: :store_full, language: "swift"}

      assert Lumis.Languages.collect_failure(%{}, "swift", {:error, error}) == %{
               "swift" => error
             }
    end

    test "merges a nested bundle's own failures, which is what the map clause is for" do
      nested = %{"tsx" => :not_installed, "typescript" => :not_installed}

      assert Lumis.Languages.collect_failure(%{}, :bundle_web, {:error, nested}) == nested
    end

    test "keeps an atom reason under its name, and drops a success" do
      assert Lumis.Languages.collect_failure(%{}, :json, {:error, :unknown_language}) == %{
               "json" => :unknown_language
             }

      assert Lumis.Languages.collect_failure(%{"a" => :x}, "json", :ok) == %{"a" => :x}
    end
  end

  @broken_node "definitely_not_a_json_node"

  # `:failed_to_load_parser` told a caller "the parser could not be read or
  # loaded" about a parser that had loaded, and dropped the Tree-sitter message
  # naming the query that did not compile. Provoking that for real takes a
  # parser package whose queries are broken, and the store reads its directories
  # once per VM, so it is loaded in a VM of its own.
  describe "a parser whose queries do not compile" do
    @describetag :tmp_dir

    test "load/1 returns :invalid_queries with Tree-sitter's message", %{tmp_dir: tmp_dir} do
      {single, listed} =
        load_with_broken_queries(tmp_dir, "json", """
        {Lumis.Languages.load("json"), Lumis.Languages.load(["json", "plaintext"])}
        """)

      assert {:error, %Lumis.ParserError{} = error} = single
      assert error.reason == :invalid_queries
      assert error.language == "json"
      assert error.package == "lumis_wasm_json"
      assert error.detail =~ "Query error"
      assert error.detail =~ @broken_node

      # What a caller reads off `Exception.message/1`: the language, and the
      # query that failed, rather than a bare atom to look up.
      assert Exception.message(error) =~ "json"
      assert Exception.message(error) =~ @broken_node

      assert {:error, %{"json" => %Lumis.ParserError{reason: :invalid_queries}}} = listed
    end
  end

  # Copies one staged fixture parser into `tmp_dir` with a highlights query that
  # names a node its grammar does not have, then evaluates `expression` in a VM
  # whose only parser directory is that copy. The result crosses back as an
  # Erlang term, so the assertions run on the real structs.
  defp load_with_broken_queries(tmp_dir, suffix, expression) do
    staged = Path.join(Application.fetch_env!(:lumis, :data_dir), "parsers")
    parsers = Path.join(tmp_dir, "parsers")
    File.mkdir_p!(parsers)

    for wasm <- Path.wildcard(Path.join(staged, "tree-sitter-#{suffix}-*.wasm")) do
      File.cp!(wasm, Path.join(parsers, Path.basename(wasm)))
    end

    package = File.read!(Path.join(staged, "#{suffix}.lumis.json"))
    start = ~s("highlights":")
    assert package =~ start

    File.write!(
      Path.join(parsers, "#{suffix}.lumis.json"),
      String.replace(package, start, start <> "(#{@broken_node}) @string\\n", global: false)
    )

    script = """
    Application.put_env(:lumis, :parser_dirs, [#{inspect(parsers)}])
    Application.put_env(:lumis, :data_dir, #{inspect(Path.join(tmp_dir, "data"))})
    {:ok, _} = Application.ensure_all_started(:lumis)
    result = #{expression}
    IO.write("RESULT:" <> Base.encode64(:erlang.term_to_binary(result)))
    """

    {output, status} =
      System.cmd("mix", ["run", "--no-start", "--no-compile", "-e", script],
        env: [{"MIX_ENV", "test"}],
        stderr_to_stdout: true
      )

    assert status == 0, output
    assert [_, encoded] = Regex.run(~r/RESULT:([A-Za-z0-9+\/=]+)/, output), output
    encoded |> Base.decode64!() |> :erlang.binary_to_term()
  end

  test "loaded_languages lists what is in memory, not the catalog" do
    assert :ok = Lumis.Languages.load("json")
    loaded = Lumis.Languages.loaded()

    assert "json" in loaded
    assert loaded == Enum.sort(loaded)
    assert length(loaded) < length(Lumis.Languages.available())
  end

  test "every catalog language is nameable" do
    names = Enum.map(Lumis.Languages.available(), & &1.id)
    assert "elixir" in names
    assert length(names) > 100
  end

  describe "get/2" do
    test "finds a language by id" do
      assert %{id: "elixir", name: "Elixir"} = Lumis.Languages.get("elixir")
    end

    test "resolves aliases the way highlighting does" do
      assert Lumis.Languages.get("js").id == "javascript"
      assert Lumis.Languages.get(:js).id == "javascript"
    end

    test "returns the same record available_languages/0 yields" do
      from_list = Enum.find(Lumis.Languages.available(), &(&1.id == "rust"))
      assert Lumis.Languages.get("rust") == from_list
    end

    test "returns every alias in the catalog" do
      for language <- Lumis.Languages.available(), alias_name <- language.aliases do
        assert Lumis.Languages.get(alias_name).id == language.id,
               "alias #{alias_name} did not resolve to #{language.id}"
      end
    end

    test "returns nil or the given default for an unknown name" do
      assert Lumis.Languages.get("not-a-language") == nil
      assert Lumis.Languages.get("not-a-language", :missing) == :missing
    end

    test "does not grow the atom table on unknown names" do
      before = :erlang.system_info(:atom_count)
      for index <- 1..50, do: Lumis.Languages.get("unknown-language-#{index}")
      assert :erlang.system_info(:atom_count) == before
    end
  end

  describe "guess/2" do
    test "matches the shared language detection cases" do
      cases =
        __DIR__
        |> Path.join("../../../../../fixtures/language-detection.json")
        |> File.read!()
        |> Jason.decode!()

      assert length(cases) >= 20, "language detection fixture looks truncated"

      for %{"name" => name, "hint" => hint, "source" => source, "expected" => expected} <- cases do
        assert Lumis.Languages.guess(hint, source) == expected, name
      end
    end

    test "resolves an id, alias, file name and path" do
      assert Lumis.Languages.guess("elixir") == "elixir"
      assert Lumis.Languages.guess("sh") == "bash"
      assert Lumis.Languages.guess("app.ex") == "elixir"
      assert Lumis.Languages.guess("lib/app.ex") == "elixir"
    end

    test "falls back to content when the name does not resolve" do
      assert Lumis.Languages.guess(nil, "#!/usr/bin/env bash\nID=1") == "bash"
      assert Lumis.Languages.guess(nil, "<!DOCTYPE html>\n<html></html>") == "html"
    end

    test "falls back to plaintext" do
      assert Lumis.Languages.guess(nil, "") == "plaintext"
      assert Lumis.Languages.guess("not-a-language", "") == "plaintext"
    end

    test "agrees with what highlight/2 picks for the same input" do
      source = "#!/usr/bin/env bash\nID=1"

      assert {:ok, html} = Lumis.highlight(source, formatter: :html_linked)
      assert html =~ "language-#{Lumis.Languages.guess(nil, source)}"
    end
  end

  describe "guess_file/2" do
    test "matches the shared file detection cases" do
      cases =
        __DIR__
        |> Path.join("../../../../../fixtures/language-file-detection.json")
        |> File.read!()
        |> Jason.decode!()

      assert length(cases) >= 25, "file detection fixture looks truncated"

      for %{"path" => path, "source" => source, "expected" => expected} <- cases do
        assert Lumis.Languages.guess_file(path, source) == expected,
               "#{inspect(path)} holding #{inspect(source)}"
      end
    end
  end

  describe "bundles" do
    @bundles_dir Path.expand("../../../../javascript/lumis/bundles", __DIR__)

    test "name the same languages as the matching npm bundle package" do
      bundles = Lumis.Languages.bundles()

      published =
        @bundles_dir
        |> Path.join("*.ts")
        |> Path.wildcard()
        |> Map.new(fn path ->
          names =
            path
            |> File.read!()
            # oxfmt wraps a `lazy(` call whose alias list makes the line too
            # long, so the id can land on the next line. Matching only the
            # unwrapped spelling drops that language and reads as the bundle
            # disagreeing with the catalog.
            |> then(&Regex.scan(~r/lazy\(\s*"([^"]+)"/, &1))
            |> Enum.map(fn [_, name] -> name end)
            # `plaintext` needs no parser, so it is not a catalog language and
            # every runtime answers for it without a bundle saying so.
            |> Enum.reject(&(&1 == "plaintext"))

          {bundle_atom(Path.basename(path, ".ts")), {Path.basename(path), names}}
        end)

      assert map_size(published) == 6, "expected six published bundles"

      assert Map.keys(bundles) |> Enum.sort() == Map.keys(published) |> Enum.sort()

      for {bundle, {file, names}} <- published do
        assert Enum.sort(bundles[bundle]) == Enum.sort(names),
               "#{inspect(bundle)} disagrees with #{file}"
      end
    end

    test "load/1 accepts a bundle and rejects an unknown one" do
      assert %{bundle_web: web} = Lumis.Languages.bundles()
      assert "html" in web
      assert length(Lumis.Languages.bundles()[:bundle_full]) > 100

      assert {:error, :unknown_bundle} = Lumis.Languages.load(:bundle_nope)
    end

    test "expand_bundles/1 expands a bundle into its members" do
      assert {:ok, members} = Lumis.Languages.expand_bundles([:bundle_web])
      assert Enum.sort(members) == Enum.sort(Lumis.Languages.bundles()[:bundle_web])
    end

    test "expand_bundles/1 accepts hyphens, matching the CLI spelling" do
      assert Lumis.Languages.expand_bundles(["bundle-web-extra"]) ==
               Lumis.Languages.expand_bundles([:bundle_web_extra])
    end

    test "expand_bundles/1 leaves plain language names alone and deduplicates" do
      assert {:ok, ["rust", "elixir"]} = Lumis.Languages.expand_bundles(["rust", "elixir"])

      assert {:ok, expanded} = Lumis.Languages.expand_bundles([:bundle_web, "css"])
      assert Enum.count(expanded, &(&1 == "css")) == 1
    end

    # Atoms are never garbage collected, so a bundle name arriving from a
    # request must not become one. `bundles/0` interns the fixed names on
    # first call, hence the warm-up before the baseline.
    test "an unknown bundle name creates no atom" do
      assert :error = Lumis.Languages.bundle_members("bundle_warmup")
      before = :erlang.system_info(:atom_count)

      for index <- 1..50 do
        assert :error = Lumis.Languages.bundle_members("bundle_absent_#{index}")
      end

      assert :erlang.system_info(:atom_count) == before
    end

    defp bundle_atom(name), do: String.to_atom("bundle_" <> String.replace(name, "-", "_"))
  end

  test "highlighting loads what a document names" do
    refute Lumis.Native.has_language("xml")

    assert {:ok, html} =
             Lumis.highlight("<a b=\"c\"/>", formatter: {:html_linked, language: "xml"})

    assert html =~ "language-xml"
    assert Lumis.Native.has_language("xml")
  end

  test "highlighting loads a language injected inside the document" do
    assert {:ok, html} =
             Lumis.highlight("<script>const answer = 42</script>",
               formatter: {:html_linked, language: "html"}
             )

    assert html =~ "language-html"
    assert Lumis.Native.has_language("html")
    assert Lumis.Native.has_language("javascript")
  end

  # One pass has to reach every nested language, and this is the deepest the
  # executor stack recurses.
  test "highlights a document with several injected languages" do
    fenced =
      ~w(python css lua javascript)
      |> Enum.map_join("\n", fn language ->
        "```#{language}\n" <> String.duplicate("x = 1\n", 50) <> "```"
      end)

    source = String.duplicate(fenced <> "\n\n", 5)

    assert {:ok, html} = Lumis.highlight(source, formatter: {:html_inline, language: "markdown"})
    assert html =~ "language-markdown"

    for language <- ~w(markdown python css lua javascript) do
      assert Lumis.Native.has_language(language), "#{language} should have been loaded"
    end
  end

  describe "async_load/1" do
    # Every assertion here is about the caller, not the load: a warm-up able to
    # block or crash `start/2` is the failure this function exists to prevent.
    #
    # `:noproc` rather than `:normal` when the task beat the monitor to it. The
    # exit reason is therefore not evidence of anything, so no test reads it;
    # what the warm-up did is asserted through the runtime and the log instead.
    defp await_warm_up(pid) do
      ref = Process.monitor(pid)
      assert_receive {:DOWN, ^ref, :process, ^pid, _reason}, 30_000
      :ok
    end

    # `c` is staged and nothing else in the suite reaches it, by name or by
    # injection, so it is only in memory if this call put it there. Verified by
    # dumping `loaded_languages/0` after a full run rather than assumed.
    test "loads in the background" do
      refute Lumis.Native.has_language("c")

      assert {:ok, pid} = Lumis.Languages.async_load(["c"])
      await_warm_up(pid)

      assert Lumis.Native.has_language("c")
    end

    test "returns before the load finishes" do
      # A whole bundle, so the work is far larger than the budget below however
      # much of it is already staged. Anything over a millisecond here is
      # `start/2` waiting on parsers, which is the regression being pinned.
      {microseconds, {:ok, pid}} =
        :timer.tc(fn -> Lumis.Languages.async_load([:bundle_web]) end)

      assert microseconds < 1_000
      await_warm_up(pid)
    end

    test "logs a failure rather than crashing the task" do
      log =
        capture_log(fn ->
          {:ok, pid} = Lumis.Languages.async_load(["not-a-language"])
          await_warm_up(pid)
        end)

      # A crashed task would report the exception instead of this.
      assert log =~ "could not warm"
      assert log =~ "not-a-language"
      assert log =~ "retried when a document asks for it"
    end

    test "leaves the caller and the supervisor alive after a failure" do
      supervisor = Process.whereis(Lumis.TaskSupervisor)

      capture_log(fn ->
        {:ok, pid} = Lumis.Languages.async_load(["not-a-language"])
        await_warm_up(pid)
      end)

      assert Process.alive?(self())
      assert Process.whereis(Lumis.TaskSupervisor) == supervisor
      assert Process.alive?(supervisor)
    end
  end
end
