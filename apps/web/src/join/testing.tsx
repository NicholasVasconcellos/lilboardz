/**
 * Join page test helper (plan 01, 8.4), used by the join tests and by plans 02 to 11.
 *
 *   const j = mountJoin({ activity: { def: testKind.examples.def } });
 *   click(byText(j.host, "Option 1")); click(byText(j.host, "Send"));
 *   expect(j.h1()).toBe("Sent");
 *
 * Builds a ParticipantClient with `connect: false, persist: false` on a doc that the test
 * also drives through `engage`, an EngageDoc acting as host, and renders JoinApp.
 * Production kinds' schemas and join UIs are all registered here (the join page loads them on
 * first use instead, `lazyJoin.ts`); register test kinds in the test.
 */
import * as Y from "yjs";
import { act } from "react";
import { createShapeId } from "@open-board/schema";
import { EngageDoc, type StoredDef } from "@open-board/schema/engage";
import { render } from "../test/render";
import { ParticipantClient, type ParticipantClientOptions } from "./client";
import { saveName, type KeyStorage } from "./identity";
import { JoinApp } from "./JoinApp";
import { ActivityHost, backgroundUi } from "./ActivityHost";
import { setActivityHost, setBackgroundUi } from "./activitySlot";
import "../engage/kinds/join";

// Production loads the activity screens as a chunk (main.tsx); tests use them directly.
setActivityHost(ActivityHost);
setBackgroundUi(backgroundUi);

export const TEST_ENGAGE_ID = "TestEngageId0123456789";
export const HOST = { key: "host-key", name: "Host", color: "#3b5bdb" };

export type MemoryStorage = KeyStorage & { data: Map<string, string> };

export function memoryStorage(): MemoryStorage {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

export interface MountJoinOptions {
  /** null renders the bad-link screen (J0). */
  engageId?: string | null;
  /** Start a session (default true when `activity` is given). */
  session?: boolean | { title?: string; reactions?: boolean };
  /** Publish and open (default) this activity. */
  activity?: { def: StoredDef; id?: string; open?: boolean };
  /** Stored participant name. */
  name?: string;
  doc?: Y.Doc;
  storage?: MemoryStorage;
  client?: Partial<ParticipantClientOptions>;
}

export function mountJoin(opts: MountJoinOptions = {}) {
  const doc = opts.doc ?? new Y.Doc();
  const storage = opts.storage ?? memoryStorage();
  const engage = new EngageDoc(doc, "test-host");
  const engageId = opts.engageId === undefined ? TEST_ENGAGE_ID : opts.engageId;
  if (opts.name !== undefined) saveName(opts.name, storage);
  const wantSession = opts.session ?? !!opts.activity;
  if (wantSession && !engage.session()) {
    const s = typeof wantSession === "object" ? wantSession : {};
    engage.startSession("session1", s.title ?? "Team sync", HOST);
    if (s.reactions === false) engage.setReactions(false);
  }
  const activityId = opts.activity?.id ?? createShapeId();
  if (opts.activity && opts.activity.open !== false) engage.open(activityId, opts.activity.def);

  const make = () =>
    engageId === null
      ? null
      : new ParticipantClient(engageId, { connect: false, persist: false, doc, storage, ...opts.client });
  let client = make();
  const r = render(<JoinApp client={client} />);

  const api = {
    host: r.host,
    doc,
    engage,
    storage,
    activityId,
    get client() {
      return client!;
    },
    /** Run host-side writes inside act(). */
    act(fn: () => void) {
      act(() => {
        fn();
        // Doc changes reach the view on the next frame: apply them inside act.
        client?.flush();
      });
    },
    h1s: () => [...r.host.querySelectorAll("h1")].map((h) => h.textContent ?? ""),
    h1: () => r.host.querySelector("h1")?.textContent ?? null,
    text: () => r.host.textContent ?? "",
    /** Reload: a new client on the same doc and storage. */
    reload() {
      act(() => client?.destroy());
      client = make();
      r.rerender(<JoinApp key={Math.random()} client={client} />);
    },
    unmount() {
      r.unmount();
      client?.destroy();
    },
  };
  return api;
}
