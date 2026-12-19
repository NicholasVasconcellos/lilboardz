/**
 * Kinds load on first use (issue #170). This file imports no all-kinds barrel, so the kind
 * registry and the join UI registry start empty, as on the join page.
 */
import * as Y from "yjs";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { EngageDoc } from "@open-board/schema/engage/doc";
import { getKind, listKinds } from "@open-board/schema/engage/registry";
import { randomId } from "@open-board/schema/ids";
import { joinKinds } from "../engage/kinds/joinRegistry";
import { LAZY_JOIN_KINDS, ensureJoinKind, joinKindReady } from "../engage/kinds/lazyJoin";
import { render } from "../test/render";
import { ParticipantClient } from "./client";
import { JoinApp } from "./JoinApp";
import { ActivityHost, backgroundUi } from "./ActivityHost";
import { setActivityHost, setBackgroundUi } from "./activitySlot";
import { saveName, type KeyStorage } from "./identity";

// Not from ./testing: it registers every kind.
const TEST_ENGAGE_ID = "TestEngageId0123456789";
const HOST = { key: "host-key", name: "Host", color: "#3b5bdb" };
function memoryStorage(): KeyStorage {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };
}

setActivityHost(ActivityHost);
setBackgroundUi(backgroundUi);

const cleanup: Array<() => void> = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

/** Let dynamic imports resolve (real timers). */
async function until(ok: () => boolean) {
  for (let i = 0; i < 200 && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(ok()).toBe(true);
}

describe("join page with a kind not loaded yet", () => {
  it("shows Loading, then the activity once its kind arrives", async () => {
    const doc = new Y.Doc();
    const host = new EngageDoc(doc, "test-host");
    host.startSession("s1", "Team sync", HOST);
    const id = `shape:${randomId()}`;
    host.open(id, { kind: "choice", title: "Lunch?", options: [{ text: "Pizza" }, { text: "Soup" }] } as never);
    const storage = memoryStorage();
    saveName("Sam", storage);
    const client = new ParticipantClient(TEST_ENGAGE_ID, { connect: false, persist: false, doc, storage });
    const r = render(<JoinApp client={client} />);
    cleanup.push(() => {
      r.unmount();
      client.destroy();
    });
    // First render: the choice kind is not here yet.
    expect(client.getView().current?.loading).toBe(true);
    expect(client.getView().current?.def).toBeNull();
    expect(r.host.textContent).toContain("Loading…");
    expect(r.host.textContent).not.toContain("newer version");
    await until(() => r.host.querySelector("h1")?.textContent === "Lunch?");
    expect(r.host.textContent).toContain("Pizza");
    expect(client.getView().current?.loading).toBe(false);
    expect(client.getView().current?.def?.kind).toBe("choice");
  });
});

describe("lazy join kinds", () => {
  it("only kinds a session used are registered", () => {
    expect(joinKinds.list().map((u) => u.kind)).toEqual(["choice"]);
    expect(getKind("scale")).toBeUndefined();
  });

  it("every production kind has a loader that registers its schema and UI", async () => {
    for (const kind of LAZY_JOIN_KINDS) {
      const p = ensureJoinKind(kind);
      if (p) await p;
      expect(joinKindReady(kind), kind).toBe(true);
      expect(ensureJoinKind(kind)).toBeNull();
    }
    // Quiz and leaderboard share one loader.
    expect(listKinds().map((k) => k.kind).sort()).toEqual([...LAZY_JOIN_KINDS].sort());
    expect(ensureJoinKind("nosuchkind")).toBeNull();
    expect(ensureJoinKind("__proto__")).toBeNull();
  });
});
