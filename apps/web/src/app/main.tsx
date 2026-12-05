import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "./ui/app.css";

// The no-op test activity kind exists only in `vite dev` (never in production builds).
const kinds = import.meta.env.DEV ? import("../engage/devKinds") : Promise.resolve();
void kinds.then(() => createRoot(document.getElementById("root")!).render(<App />));
