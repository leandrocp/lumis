import { diffFiles, renderDiff } from "../src/index.js";
import { DIFF_CSS, proofPage } from "./page.js";

const BEFORE = `defmodule MyApp.StoreTest do
  use ExUnit.Case, async: true

  alias MyApp.Store

  describe "load/1" do
    setup do
      {:ok, store: start_supervised!(Store)}
    end

    test "loads a user", %{store: store} do
      Store.put(store, 1, "Ada")
      assert Store.load(store, 1) == {:ok, "Ada"}
    end

    test "has no user at first", %{store: store} do
      assert Store.load(store, 1) == nil
    end
  end

  describe "put/3" do
    test "replaces a user", %{store: store} do
      assert Store.put(store, 1, "Ada") == :ok
      assert Store.put(store, 1, "Grace") == :ok
      assert Store.load(store, 1) == {:ok, "Grace"}
    end
  end
end
`;
const AFTER = BEFORE.replace(
  '1, "Ada")\n      assert Store.load',
  '1, %{name: "Ada"})\n      assert Store.load',
)
  .replace('{:ok, "Ada"}', '{:ok, %{name: "Ada"}}')
  .replace('{:ok, "Grace"}', '{:ok, %{name: "Grace"}}');

export async function exunit(): Promise<string> {
  const name = "test/my_app/store_test.exs";
  const html = await renderDiff(diffFiles({ name, contents: BEFORE }, { name, contents: AFTER }));
  return proofPage(
    "A hunk in an ExUnit test has the name of the test",
    "The module, the describe around the test, and the test.",
    `<style>${DIFF_CSS}</style>${html}`,
  );
}
