/** The client bundle of proof 31: each example shows the HTML that the server put in its element. */
import { mount } from "svelte";
import { createApp } from "vue";
import SvelteReview from "../examples/svelte/DiffReview.svelte";
import VueReview from "../examples/vue/DiffReview.vue";

function takeHtml(id: string): { target: HTMLElement; html: string } {
  const target = document.querySelector<HTMLElement>(`#${id}`);
  if (target == null) throw new Error(`The page has no #${id}`);
  const html = target.innerHTML;
  target.replaceChildren();
  return { target, html };
}

const vue = takeHtml("vue");
createApp(VueReview, { html: vue.html }).mount(vue.target);

const svelte = takeHtml("svelte");
mount(SvelteReview, { target: svelte.target, props: { html: svelte.html } });
