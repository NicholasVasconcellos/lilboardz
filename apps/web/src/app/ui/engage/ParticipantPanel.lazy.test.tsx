/**
 * The board registers every kind's schema up front (`@open-board/schema` barrel) but loads
 * participant UIs on first use (lazyJoin, #170). Mirrors the board's imports: no
 * engage/kinds/join here, so the join UI registry starts empty.
 */
import "@open-board/schema";
import * as Y from "yjs";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { createShapeId, getKind } from "@open-board/schema";
import { EngageDoc } from "@open-board/schema/engage";
import { joinKinds } from "../../../engage/kinds/joinRegistry";
import { shareEngageDoc } from "../../../engage/localDocs";
import { ParticipantClient } from "../../../join/client";
import { JoinApp } from "../../../join/JoinApp";
import { ActivityHost, backgroundUi } from "../../../join/ActivityHost";
import { setActivityHost, setBackgroundUi } from "../../../join/activitySlot";
import { saveName, type KeyStorage } from "../../../join/identity";
import { render } from "../../../test/render";
import ParticipantPanel from "./ParticipantPanel";

const HOST = { key: "hostkey", name: "Host", color: "#3b5bdb" };
let cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((f) => f());
  localStorage.clear();
});

async function until(ok: () => boolean) {
  for (let i = 0; i < 200 && !ok(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(ok()).toBe(true);
}

describe("board: schema registered, join UI loaded on first use", () => {
  it("Answer here shows the activity once its UI arrives, never 'needs a newer version'", async () => {
    expect(getKind("choice")).toBeDefined();
    expect(joinKinds.get("choice")).toBeUndefined();
    const doc = new Y.Doc();
    const engageId = "PanelLazyEngageId01234";
    cleanup.push(shareEngageDoc(engageId, doc));
    const host = new EngageDoc(doc, "host");
    host.startSession("s1", "Retro", HOST);
    host.open(createShapeId(), { kind: "choice", title: "Lunch?", options: [{ text: "Pizza" }, { text: "Soup" }] } as never);
    const r = render(<ParticipantPanel engageId={engageId} userName="Dana Board" userColor="#e03131" onClose={() => {}} />);
    cleanup.push(r.unmount);
    expect(r.host.textContent).not.toContain("newer version");
    await until(() => !!r.host.textContent?.includes("Pizza"));
    expect(r.host.textContent).not.toContain("newer version");
  });

  it("join page (vite dev imports the barrel): background Q&A button appears once its UI arrives", async () => {
    expect(getKind("qa")).toBeDefined();
    expect(joinKinds.get("qa")).toBeUndefined();
    setActivityHost(ActivityHost);
    setBackgroundUi(backgroundUi);
    const doc = new Y.Doc();
    const host = new EngageDoc(doc, "host");
    host.startSession("s1", "Retro", HOST);
    host.open(createShapeId(), { kind: "qa", title: "Questions" } as never);
    host.open(createShapeId(), { ...getKind("scale")!.defaults(), title: "Mood?" } as never);
    const data = new Map<string, string>();
    const storage: KeyStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };
    saveName("Sam", storage);
    const client = new ParticipantClient("JoinLazyEngageId012345", { connect: false, persist: false, doc, storage });
    const r = render(<JoinApp client={client} />);
    cleanup.push(() => {
      r.unmount();
      client.destroy();
    });
    await until(() => !!r.host.querySelector('.ob-join-bgbar button[aria-label^="Q&A"]'));
    await until(() => !!r.host.textContent?.includes("Mood?"));
  });
});
