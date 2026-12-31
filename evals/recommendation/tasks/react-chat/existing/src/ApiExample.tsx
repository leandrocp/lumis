import { htmlInline } from "@lumis-sh/lumis/formatters";
import { CodeBlock } from "@lumis-sh/react";
import githubLight from "@lumis-sh/themes/github_light";
import common from "@lumis-sh/wasm-bundle-common";

const code = `const response = await fetch("/api/chat", {
  method: "POST",
  body: "Hello",
});`;

const formatter = htmlInline({ language: common.javascript, theme: githubLight });

export function ApiExample() {
  return (
    <section>
      <p>You can also call the API yourself:</p>
      <CodeBlock formatter={formatter}>{code}</CodeBlock>
    </section>
  );
}
