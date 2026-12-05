/**
 * Wires an Editor to LiveSync: publishes the local cursor, selection and
 * viewport; draws remote peers; runs follow mode and join/leave toasts.
 */
import type { Editor } from "../app/engine/editor";
import type { LiveSync } from "./live";

export function bindPresence(editor: Editor, live: LiveSync): () => void {
  const off: Array<() => void> = [];
  const el = editor.overlayCanvas;

  const onMove = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const p = editor.screenToPage({ x: e.clientX - r.left, y: e.clientY - r.top });
    live.setCursor({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === "mouse") live.setCursor(null);
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerleave", onLeave);
  off.push(() => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerleave", onLeave);
  });

  off.push(editor.subscribeUi(() => live.setSelection([...editor.selection])));
  const sendViewport = () => {
    const v = editor.viewport;
    live.setViewport({ x: v.x, y: v.y, w: v.w, h: v.h });
  };
  sendViewport();
  off.push(editor.subscribeCamera(sendViewport));
  // Any pan or zoom of our own ends follow mode.
  off.push(editor.subscribeUserCamera(() => live.follow(null)));

  let lastFollowed: string | null = null;
  // Cursors, selections and viewports: straight from awareness to the canvas, no React.
  const onPresence = () => {
    const peers = live.getPeers();
    editor.setPeers(peers);
    // Follow mode: show the followed peer's viewport.
    const following = live.getStatus().following;
    const f = following === null ? null : peers.find((p) => p.clientId === following);
    if (f?.viewport) {
      const key = JSON.stringify(f.viewport);
      if (key !== lastFollowed) {
        lastFollowed = key;
        editor.showBox(f.viewport);
      }
    } else lastFollowed = null;
  };
  off.push(live.subscribePresence(onPresence));

  let known = new Map<number, string>();
  let first = true;
  let wasFollowing: number | null = null;
  const onLive = () => {
    const st = live.getStatus();
    // Done following: our own view is ours again, publish it.
    if (wasFollowing !== null && st.following === null) sendViewport();
    wasFollowing = st.following;
    onPresence();
    // Join / leave toasts (not for the peers already here when we arrived).
    const now = new Map(st.peers.map((p) => [p.clientId, p.user.name]));
    if (!first && editor.prefs.get().notifications) {
      for (const [id, name] of now) if (!known.has(id)) editor.toast(`${name} joined`);
      for (const [id, name] of known) if (!now.has(id)) editor.toast(`${name} left`);
    }
    if (st.peers.length || st.state !== "connecting") first = false;
    known = now;
  };
  off.push(live.subscribe(onLive));
  onLive();

  return () => {
    for (const o of off) o();
    editor.setPeers([]);
  };
}
