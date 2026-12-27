import { createRoot } from "react-dom/client";
import { Chat } from "./Chat";
import "./chat.css";

const root = document.querySelector("#root");
if (root) createRoot(root).render(<Chat />);
