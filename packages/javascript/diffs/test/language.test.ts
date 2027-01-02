// @vitest-environment jsdom
/** Which language a file is in, from its name and its source. */
import { describe, expect, it } from "vitest";
import { diffFiles, parsePatch, renderDiff, renderFile, summarize } from "../src/index.js";
import type { FileDiffMetadata } from "../src/index.js";

const PYTHON = "#!/usr/bin/env python3\ndef greet():\n    return 1\n";

function diff(name: string, before: string, lang?: string): FileDiffMetadata {
  const given = lang == null ? {} : { lang };
  return diffFiles(
    { name, contents: before, ...given },
    { name, contents: before.replace("1", "2"), ...given },
  );
}

/** What `renderDiff` and `summarize` say about one file, and the keywords that got a color. */
async function languageIn(
  file: FileDiffMetadata,
): Promise<{ rendered: string | null; summarized: string[]; keywords: string[] }> {
  const page = document.createElement("div");
  page.innerHTML = await renderDiff(file);
  const element = page.querySelector(".ldf-file");
  return {
    rendered: element?.getAttribute("data-lumis-diffs-language") ?? null,
    summarized: (await summarize(file)).files.map(({ language }) => language),
    keywords: [...page.querySelectorAll("[class^='ldf-t-keyword']")].map(
      ({ textContent }) => textContent,
    ),
  };
}

describe("the language of a file", () => {
  it("comes from the #! line when the name is only the extension of a language", async () => {
    const file = diff("tool", PYTHON);

    expect(await languageIn(file)).toEqual({
      rendered: "python",
      summarized: ["python"],
      keywords: ["def", "return", "return"],
    });
    expect((await summarize(file)).files[0]?.definitions).toMatchObject([{ path: ["greet"] }]);
    expect(await renderFile({ name: "tool", contents: PYTHON })).toContain(
      'data-lumis-diffs-language="python"',
    );
  });

  // The parser of Go is installed here, and the one of Java is not.
  it.each(["go", "java"])("is none for a file named %s without a #! line", async (name) => {
    expect(await languageIn(diff(name, "return 1\n"))).toEqual({
      rendered: "plaintext",
      summarized: ["plaintext"],
      keywords: [],
    });
  });

  it("comes from the extension before the #! line", async () => {
    const file = diff("cli.ts", "#!/usr/bin/env node\nconst a: number = 1;\n");

    expect(await languageIn(file)).toEqual({
      rendered: "typescript",
      summarized: ["typescript"],
      // JavaScript's query has the #! line as a directive, which is a keyword too.
      keywords: ["#!/usr/bin/env node", "const", "const"],
    });
  });

  it("is the one in lang, whatever the name and the #! line say", async () => {
    expect(await languageIn(diff("tool", "package main\n\nvar a = 1\n", "go"))).toEqual({
      rendered: "go",
      summarized: ["go"],
      keywords: ["package", "var", "var"],
    });
    expect(await languageIn(diff("tool", PYTHON, "plaintext"))).toMatchObject({
      rendered: "plaintext",
      summarized: ["plaintext"],
    });
  });

  it("is unknown for a patch alone that does not show the #! line", async () => {
    const shown =
      "--- a/tool\n+++ b/tool\n@@ -1,3 +1,3 @@\n #!/usr/bin/env python3\n def greet():\n";
    const hidden = "--- a/tool\n+++ b/tool\n@@ -2,2 +2,2 @@\n def greet():\n";
    const change = "-    return 1\n+    return 2\n";
    const [withLine, without] = [parsePatch(shown + change), parsePatch(hidden + change)].flat();
    if (withLine == null || without == null) throw new Error("No file in the patch");

    expect(await languageIn(withLine)).toMatchObject({
      rendered: "python",
      summarized: ["python"],
      keywords: ["def", "return", "return"],
    });
    expect(await languageIn(without)).toEqual({
      rendered: "plaintext",
      summarized: ["plaintext"],
      keywords: [],
    });
  });

  it("is none for a file named like a property of every object", async () => {
    for (const name of ["constructor", "__proto__"]) {
      expect((await languageIn(diff(name, "a = 1\n"))).rendered, name).toBe("plaintext");
    }
  });
});
