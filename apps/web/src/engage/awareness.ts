/**
 * Engage doc awareness (plan 01, 5.7): `{ r: "h" | "p", k: participantKey }` per client.
 * Remote states are untrusted: read them through these helpers only.
 */
import { EngageAwareness } from "@open-board/schema/engage";

/** Awareness states read at most per count. */
export const MAX_AWARENESS_READ = 500;

export function readEngageAwareness(v: unknown): EngageAwareness | null {
  const r = EngageAwareness.safeParse(v);
  return r.success ? r.data : null;
}

/**
 * Distinct participant keys among valid states with `r: "p"` (hosts and malformed states ignored),
 * plus `local` keys (participants answering in this tab, whose awareness isn't broadcast).
 */
export function countParticipants(states: ReadonlyMap<number, unknown>, local: Iterable<string> = []): number {
  const keys = new Set<string>(local);
  let read = 0;
  for (const v of states.values()) {
    if (read++ >= MAX_AWARENESS_READ) break;
    const a = readEngageAwareness(v);
    if (a?.r === "p") keys.add(a.k);
  }
  return keys.size;
}

/** Some client in the room says it hosts. */
export function hostSeen(states: ReadonlyMap<number, unknown>, exceptClientId?: number): boolean {
  let read = 0;
  for (const [id, v] of states) {
    if (read++ >= MAX_AWARENESS_READ) break;
    if (id !== exceptClientId && readEngageAwareness(v)?.r === "h") return true;
  }
  return false;
}
