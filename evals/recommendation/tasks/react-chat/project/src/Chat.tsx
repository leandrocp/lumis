import { useState } from "react";
import { MessageView } from "./MessageView";
import { useChat } from "./useChat";

export function Chat() {
  const { messages, send } = useChat();
  const [draft, setDraft] = useState("");

  return (
    <main>
      {messages.map((message) => (
        <MessageView key={message.id} message={message} />
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
          setDraft("");
        }}
      >
        <input
          aria-label="Message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit">Send</button>
      </form>
    </main>
  );
}
