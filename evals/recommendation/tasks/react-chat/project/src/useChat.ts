import { useState } from "react";

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export function useChat() {
  const [messages, setMessages] = useState<Message[]>([]);

  async function send(text: string) {
    const question: Message = { id: crypto.randomUUID(), role: "user", text };
    const reply: Message = { id: crypto.randomUUID(), role: "assistant", text: "" };
    setMessages((current) => [...current, question, reply]);

    const response = await fetch("/api/chat", { method: "POST", body: text });
    if (!response.body) return;

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      const { value } = chunk;
      setMessages((current) =>
        current.map((message) =>
          message.id === reply.id ? { ...message, text: message.text + value } : message,
        ),
      );
    }
  }

  return { messages, send };
}
