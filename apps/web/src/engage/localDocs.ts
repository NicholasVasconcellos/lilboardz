/**
 * Engage docs already open in this tab, by engage id.
 *
 * y-webrtc allows one provider per room per tab, so a board member who hosts a session and
 * opens "Answer here" in the same tab can't open a second provider. The host registers its
 * doc here; the participant panel then answers on that doc directly (the host tab already
 * syncs and persists it). Leaf module: no imports, safe for the join page.
 *
 * That panel's awareness is never broadcast, so it also registers its participant key here
 * and the host counts it in "N joined".
 */
import type * as Y from "yjs";

const docs = new Map<string, Y.Doc>();

/** Register this tab's engage doc. Returns unregister. */
export function shareEngageDoc(engageId: string, doc: Y.Doc): () => void {
  docs.set(engageId, doc);
  return () => {
    if (docs.get(engageId) === doc) docs.delete(engageId);
  };
}

export function localEngageDoc(engageId: string): Y.Doc | undefined {
  return docs.get(engageId);
}

const local = new Map<string, Map<string, number>>();
const localListeners = new Map<string, Set<() => void>>();

/** A participant answering in this tab on a shared doc. Returns unregister. */
export function joinLocally(engageId: string, key: string): () => void {
  const m = local.get(engageId) ?? new Map<string, number>();
  local.set(engageId, m);
  m.set(key, (m.get(key) ?? 0) + 1);
  const notify = () => localListeners.get(engageId)?.forEach((l) => l());
  notify();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (m.get(key) ?? 1) - 1;
    if (n > 0) m.set(key, n);
    else m.delete(key);
    if (!m.size && local.get(engageId) === m) local.delete(engageId);
    notify();
  };
}

/** Participant keys answering in this tab for an engage id. */
export function localParticipants(engageId: string): string[] {
  return [...(local.get(engageId)?.keys() ?? [])];
}

export function subscribeLocalParticipants(engageId: string, l: () => void): () => void {
  const set = localListeners.get(engageId) ?? new Set<() => void>();
  localListeners.set(engageId, set);
  set.add(l);
  return () => {
    set.delete(l);
    if (!set.size && localListeners.get(engageId) === set) localListeners.delete(engageId);
  };
}
