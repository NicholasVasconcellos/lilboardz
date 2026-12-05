import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "./ui/app.css";

/** Mounts the board app. Loaded by `main.ts` only after the framing check passed. */
export function boot(root: HTMLElement) {
  createRoot(root).render(<App />);
}
