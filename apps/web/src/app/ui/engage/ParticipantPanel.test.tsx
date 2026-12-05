import * as Y from "yjs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createShapeId } from "@open-board/schema";
import { EngageDoc, RESPONSES_MAP, registerKind } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { joinKinds } from "../../../engage/kinds/join";
import { testJoin } from "../../../engage/kinds/test/Participant";
import { shareEngageDoc } from "../../../engage/localDocs";
import { loadUserKey } from "../../../sync/presence";
import { byText, click, flush, render } from "../../../test/render";
import ParticipantPanel from "./ParticipantPanel";

const ENGAGE_ID = "PanelEngageId012345678";
let off: Array<() => void> = [];
beforeAll(() => {
  off = [registerKind(testKind), joinKinds.register(testJoin)];
});
afterAll(() => off.forEach((f) => f()));

let cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((f) => f());
  localStorage.clear();
});

function setup(def: Record<string, unknown>) {
  const doc = new Y.Doc();
  cleanup.push(shareEngageDoc(ENGAGE_ID, doc));
  const host = new EngageDoc(doc, "host");
  host.startSession("s1", "Retro", { key: "hostkey", name: "Host", color: "#3b5bdb" });
  const id = createShapeId();
  host.open(id, { kind: "test", title: "Pick one", hideResults: false, presenterCanAnswer: false, ...def } as never);
  const r = render(<ParticipantPanel engageId={ENGAGE_ID} userName="Dana Board" userColor="#e03131" onClose={() => {}} />);
  cleanup.push(r.unmount);
  return { doc, host, id, r };
}

describe("ParticipantPanel", () => {
  it("renders ActivityHost for the current activity and follows the session", async () => {
    const { host, r } = setup({ anonymous: true });
    await flush();
    expect(r.host.querySelector("h3")?.textContent).toBe("Pick one");
    expect(byText(r.host, "Option 1")).not.toBeNull();
    const next = createShapeId();
    await import("react").then(({ act }) => act(() => void host.open(next, { kind: "test", title: "Second" } as never)));
    // Doc changes reach the panel on the next frame.
    await import("react").then(({ act }) => act(() => new Promise<void>((r) => requestAnimationFrame(() => r()))));
    expect(r.host.querySelector("h3")?.textContent).toBe("Second");
  });

  it("prefills the name from the board user and answers with a key that is not the board user key", async () => {
    const { doc, id, r } = setup({ anonymous: false });
    await flush();
    const input = r.host.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("Dana Board");
    expect(r.host.textContent).toContain("Answering as Dana Board");
    click(byText(r.host, "Option 2"));
    click(byText(r.host, "Send"));
    expect(r.host.querySelector("h3")?.textContent).toBe("Sent");
    const keys = [...doc.getMap(RESPONSES_MAP).keys()];
    expect(keys).toHaveLength(1);
    const participant = keys[0]!.slice(id.length + 1);
    expect(participant).not.toBe(loadUserKey());
    expect(localStorage.getItem(`open-board:engage:${ENGAGE_ID}:key`)).toBe(participant);
    expect((doc.getMap(RESPONSES_MAP).get(keys[0]!) as { name?: string }).name).toBe("Dana Board");
    // The board name is not written to the join page's stored name.
    expect(localStorage.getItem("open-board:engage:name")).toBeNull();
  });
});
