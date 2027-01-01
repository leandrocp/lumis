<!--
  Shows the HTML of `renderDiff`. A click on a line opens a comment under it.
  Put the component into `{#key html}` when its HTML can change.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { attach } from "@lumis-sh/diffs/attach";
  import type { DiffLineAnnotation } from "@lumis-sh/diffs/attach";

  const { html }: { html: string } = $props();

  let element: HTMLElement;
  // `metadata` is the element that holds a comment. `attach` puts it under the line.
  let comments = $state.raw<readonly DiffLineAnnotation<HTMLElement>[]>([]);

  onMount(() => {
    const diff = attach<HTMLElement>(element, {
      renderAnnotation: ({ metadata }) => metadata,
      onLineClick: ({ annotationSide: side, lineNumber }) => {
        const metadata = document.createElement("div");
        comments = [...comments, { side, lineNumber, metadata }];
        diff.setLineAnnotations(comments);
      },
    });
    return () => diff.cleanUp();
  });
</script>

<div bind:this={element}>{@html html}</div>
{#each comments as { lineNumber, metadata } (metadata)}
  <!-- Svelte draws the field here, and this moves it into the comment's element. -->
  <textarea
    aria-label={`Comment on line ${lineNumber}`}
    {@attach (field) => metadata.append(field)}
  ></textarea>
{/each}
