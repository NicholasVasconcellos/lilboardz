/**
 * Engage docs already open in this tab, by engage id.
 *
 * y-webrtc allows one provider per room per tab, so a board member who hosts a session and
 * opens "Answer here" in the same tab can't open a second provider. The host registers its
 * doc here; the participant panel then answers on that doc directly (the host tab already
 * syncs and persists it). Leaf module: no imports, safe for the join page.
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
