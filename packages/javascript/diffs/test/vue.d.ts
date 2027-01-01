/** `tsc` cannot read a Vue component. `vue-tsc` checks its types. */
declare module "*.vue" {
  import type { Component } from "vue";

  const component: Component;
  export default component;
}
