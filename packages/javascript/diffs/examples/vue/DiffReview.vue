<script setup lang="ts">
/**
 * Shows the HTML of `renderDiff`. A click on a line opens a comment under it.
 * Give the component `:key="html"` when its HTML can change.
 */
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from "vue";
import { attach } from "@lumis-sh/diffs/attach";
import type { AttachedDiff, DiffLineAnnotation } from "@lumis-sh/diffs/attach";

defineProps<{ html: string }>();

const element = useTemplateRef("element");
// `metadata` is the element that Vue draws a comment into. `attach` puts it under the line.
const comments = shallowRef<readonly DiffLineAnnotation<HTMLElement>[]>([]);
let diff: AttachedDiff<HTMLElement> | null = null;

onMounted(() => {
  if (element.value == null) return;
  diff = attach<HTMLElement>(element.value, {
    renderAnnotation: ({ metadata }) => metadata,
    onLineClick: ({ annotationSide: side, lineNumber }) => {
      const metadata = document.createElement("div");
      comments.value = [...comments.value, { side, lineNumber, metadata }];
      diff?.setLineAnnotations(comments.value);
    },
  });
});

onBeforeUnmount(() => diff?.cleanUp());
</script>

<template>
  <div ref="element" v-html="html"></div>
  <Teleport v-for="({ lineNumber, metadata }, index) in comments" :key="index" :to="metadata">
    <textarea :aria-label="`Comment on line ${lineNumber}`"></textarea>
  </Teleport>
</template>
