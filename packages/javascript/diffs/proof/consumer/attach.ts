/** Checks the types of `./attach` in the project of proof 32. Nothing runs it. */
import { attach } from "@lumis-sh/diffs/attach";

attach(document.body, {
  onLineClick: ({ lineNumber }) => {
    // @ts-expect-error -- a line number is a number
    const wrong: string = lineNumber;
    console.log(wrong);
  },
}).cleanUp();
