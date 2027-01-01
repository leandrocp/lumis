/** The script of the demo page, with plain DOM code around `attach`. */
import { attach } from "../src/attach.js";
import type {
  AttachedDiff,
  DiffLineAnnotation,
  DiffLineEventProps,
  SelectedLineRange,
} from "../src/attach.js";

/** A comment. Its element stays the same, so a view that changes keeps what is typed. */
type Comment = DiffLineAnnotation<HTMLElement>;

const main = find(document, "main");
const status = find(document, "output");
const views = new Map([
  ["unified", [...main.childNodes]],
  ["split", [...find(document, "template").content.childNodes]],
]);
let comments: readonly Comment[] = [];
let diff = show("unified");

/** Shows the view of an input, with the comments that are there. */
function change({ value }: HTMLInputElement): void {
  diff.cleanUp();
  say([]);
  diff = show(value);
}

for (const input of document.querySelectorAll<HTMLInputElement>("input[name=view]")) {
  // Firefox keeps the choice when the page loads again.
  input.checked = input.value === "unified";
  input.addEventListener("change", () => change(input));
}

function find<K extends keyof HTMLElementTagNameMap>(
  parent: ParentNode,
  selector: K,
): HTMLElementTagNameMap[K] {
  const element = parent.querySelector(selector);
  if (element == null) throw new Error(`The page has no ${selector}`);
  return element;
}

function show(view: string): AttachedDiff<HTMLElement> {
  main.replaceChildren(...(views.get(view) ?? []));
  return attach<HTMLElement>(main, {
    lineAnnotations: comments,
    renderAnnotation: ({ metadata }) => metadata,
    enableLineSelection: true,
    onLineSelected: (_range, ranges) => say(ranges),
    onLineClick: (line) => {
      if (!line.numberColumn) write(line);
    },
  });
}

function setComments(next: readonly Comment[]): void {
  comments = next;
  diff.setLineAnnotations(comments);
}

function old(side: string | null = null): string {
  return side === "deletions" ? "old " : "";
}

/** Says under the switch which lines are selected. */
function say(ranges: readonly SelectedLineRange[]): void {
  const texts = ranges.map(({ name = "", side, start, end, endSide = side }) => {
    const last = start === end && side === endSide ? "" : ` to ${old(endSide)}${end}`;
    return `${old(side)}${start}${last} of ${name.split("/").at(-1) ?? name}`;
  });
  status.textContent = texts.length === 0 ? "Nothing selected" : `Selected: ${texts.join(", ")}`;
}

/** Opens a form under a line, or goes to the one that is there. */
function write({ name, annotationSide: side, lineNumber }: DiffLineEventProps): void {
  const open = comments.find(
    (comment) =>
      comment.name === name &&
      comment.side === side &&
      comment.lineNumber === lineNumber &&
      comment.metadata.matches("form"),
  );
  if (open != null) {
    find(open.metadata, "textarea").focus();
    return;
  }
  const form = document.createElement("form");
  const text = document.createElement("textarea");
  const comment: Comment = { name, side, lineNumber, metadata: form };
  const remove = (): void => setComments(comments.filter((other) => other !== comment));
  text.required = true;
  text.ariaLabel = `Comment on line ${lineNumber}`;
  text.placeholder = `Comment on ${side === "deletions" ? "old line" : "line"} ${lineNumber}`;
  form.className = "comment";
  form.append(text, actions(button("Comment", "submit"), button("Cancel", "button", remove)));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const saved = savedComment(comment, text.value);
    setComments(comments.map((other) => (other === comment ? saved : other)));
  });
  setComments([...comments, comment]);
  text.focus();
}

function savedComment(form: Comment, text: string): Comment {
  const box = document.createElement("div");
  const body = document.createElement("p");
  const comment: Comment = { ...form, metadata: box };
  body.textContent = text;
  box.className = "comment";
  box.append(
    body,
    actions(
      button("Delete", "button", () => setComments(comments.filter((other) => other !== comment))),
    ),
  );
  return comment;
}

function actions(...buttons: readonly HTMLElement[]): HTMLElement {
  const row = document.createElement("div");
  row.className = "actions";
  row.append(...buttons);
  return row;
}

function button(
  label: string,
  type: HTMLButtonElement["type"],
  onClick: () => void = () => {},
): HTMLElement {
  const element = document.createElement("button");
  element.type = type;
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
}
