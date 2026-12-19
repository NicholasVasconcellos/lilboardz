import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "./ui/app.css";

/** Mounts the board app. Loaded by `main.ts` only after the framing check passed. */
export function boot(root: HTMLElement) {
  // The no-op test activity kind exists only in `vite dev` (never in production builds).
  const kinds = import.meta.env.DEV ? import("../engage/devKinds") : Promise.resolve();
  void kinds.then(() => createRoot(root).render(<App />));
}
