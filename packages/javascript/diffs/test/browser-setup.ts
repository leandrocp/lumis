/** Gives the page of a browser test the stylesheet that a real page has. */
import githubDark from "@lumis-sh/themes/github_dark";
import githubLight from "@lumis-sh/themes/github_light";
import { buildDiffCss } from "../src/css.js";

const style = document.createElement("style");
style.textContent = buildDiffCss({ light: githubLight, dark: githubDark });
document.head.append(style);
