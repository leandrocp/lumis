import { diffFiles, renderDiff } from "../src/index.js";
import { DIFF_CSS, proofPage, table } from "./page.js";

const TOOL = `#!/usr/bin/env python3
def main() -> int:
    print("hello")
    return 0
`;
const GO = `How to go live

1. Run the tests and return to this list.
2. Ask one person for a review.
`;

const STYLE = "table { margin: 0 0 16px; }";

export async function fileLanguages(): Promise<string> {
  const html = await renderDiff([
    diffFiles(
      { name: "tool", contents: TOOL },
      { name: "tool", contents: TOOL.replace("hello", "goodbye") },
    ),
    diffFiles(
      { name: "go", contents: GO },
      { name: "go", contents: GO.replace("one person", "two people") },
    ),
  ]);
  const reported = html.matchAll(
    /data-lumis-diffs-name="(?<name>[^"]*)" data-lumis-diffs-language="(?<language>[^"]*)"/gu,
  );
  const rows = Array.from(reported, ([, name = "", language = ""]) => [name, language]);
  return proofPage(
    "A file named like a language or an extension is not in that language",
    "In Lumis, tool is an extension of Bash and go is the id of Go. As the names of files, neither counts: the first file is Python, as its #! line says, and the second is plain text. The table is read from the HTML below it.",
    `<style>${DIFF_CSS}${STYLE}</style>${table(["data-lumis-diffs-name", "data-lumis-diffs-language"], rows)}${html}`,
  );
}
