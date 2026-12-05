/** Join page entry (`/join/#<engageId>`). Never imports src/app or the canvas engine. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { readEngageIdFromHash } from "../sync/room";
import { ParticipantClient } from "./client";
import { JoinApp } from "./JoinApp";
import "./join.css";

const engageId = readEngageIdFromHash(location.hash);
const client = engageId ? new ParticipantClient(engageId, { signalingEnv: import.meta.env.VITE_SIGNALING_URLS }) : null;

// A different session in the same tab: start clean.
window.addEventListener("hashchange", () => location.reload());
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) client?.destroy();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <JoinApp client={client} />
  </StrictMode>,
);
