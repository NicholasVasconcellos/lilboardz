import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { framedBySameOrigin } from "../security/framing";
import "./ui/app.css";

const root = document.getElementById("root")!;
if (framedBySameOrigin()) {
  // A web embed that navigated back to us: never run the board inside our own board.
  root.textContent = "This board can't open inside another board. Open it in its own tab.";
} else {
  createRoot(root).render(<App />);
}
