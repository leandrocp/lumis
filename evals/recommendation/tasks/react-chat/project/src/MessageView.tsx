import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Message } from "./useChat";

export function MessageView({ message }: { message: Message }) {
  return (
    <article className={message.role}>
      <Markdown remarkPlugins={[remarkGfm]}>{message.text}</Markdown>
    </article>
  );
}
