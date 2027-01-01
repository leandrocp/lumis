/** An example of a client bundle: a diff from the server with comments on its lines. */
import { useState } from "react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { FileDiff } from "../src/react.js";
import type { DiffLineAnnotation } from "../src/react.js";

interface Comment {
  id: string;
  /** Nothing while the reader writes it. */
  text: string | null;
}

type CommentOnLine = DiffLineAnnotation<Comment>;

export interface AppProps {
  html: string;
}

export function App({ html }: AppProps): ReactNode {
  const [comments, setComments] = useState<readonly CommentOnLine[]>([]);
  const [loads, setLoads] = useState(0);

  /** What an app does after each answer of its server: new objects for every comment. */
  function load(): void {
    const id = `server-${loads}`;
    const text = `Comment ${loads + 1} from the server.`;
    setLoads(loads + 1);
    setComments([
      { side: "additions", lineNumber: 2, metadata: { id, text } },
      ...structuredClone(comments),
    ]);
  }

  function write(comment: CommentOnLine, text: string | null): void {
    const others = comments.filter(({ metadata }) => metadata.id !== comment.metadata.id);
    const { id } = comment.metadata;
    setComments(text == null ? others : [...others, { ...comment, metadata: { id, text } }]);
  }

  return (
    <>
      <p>
        <button type="button" onClick={load}>
          Load comments
        </button>{" "}
        Loads: {loads}. Each one replaces every object of the list.
      </p>
      <FileDiff
        prerenderedHTML={html}
        lineAnnotations={comments}
        renderAnnotation={(comment) =>
          comment.metadata.text == null ? (
            <Form
              key={comment.metadata.id}
              save={(text) => write(comment, text)}
              cancel={() => write(comment, null)}
            />
          ) : (
            <p key={comment.metadata.id} className="comment">
              {comment.metadata.text}
            </p>
          )
        }
        options={{
          onLineClick: ({ annotationSide: side, lineNumber }) => {
            const id = `${side}-${lineNumber}`;
            if (comments.some(({ metadata }) => metadata.id === id)) return;
            setComments([...comments, { side, lineNumber, metadata: { id, text: null } }]);
          },
        }}
      />
    </>
  );
}

interface FormProps {
  save: (text: string) => void;
  cancel: () => void;
}

/** The typed text is the form's own state. The parent does not know it. */
function Form({ save, cancel }: FormProps): ReactNode {
  const [text, setText] = useState("");
  return (
    <form
      className="comment"
      onSubmit={(event) => {
        event.preventDefault();
        save(text);
      }}
    >
      <textarea
        aria-label="Comment"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <span>{text.length} characters</span>
      <button type="submit">Save</button>
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </form>
  );
}

if ("document" in globalThis) {
  const root = document.querySelector("#app");
  const html = document.querySelector("#app .lumis-diffs")?.parentElement?.innerHTML;
  if (root == null || html == null) throw new Error("The server sent no diff");
  hydrateRoot(root, <App html={html} />);
}
