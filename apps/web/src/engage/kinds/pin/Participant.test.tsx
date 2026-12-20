import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import {
  ENGAGE_MEDIA_MAP, PinDef, RESPONSES_MAP, aggregatePins, refFor, squareCentre, type PinImageRef,
} from "@open-board/schema/engage";
import { fakePng } from "@open-board/schema/engage/testing";
import { mountJoin } from "../../../join/testing";
import { byText, click } from "../../../test/render";
import { JOIN_COPY } from "./Participant";
import { STAGE_COPY } from "./Stage";

const PNG = fakePng(400, 300, 3000);
const REF = { ...(refFor(PNG) as object), alt: "Floor plan" } as PinImageRef;
const def = (over: Partial<PinDef> = {}) => PinDef.parse({ kind: "pin", title: "Where is the exit?", image: REF, ...over }) as never;

let urls: string[] = [];
let revoked: string[] = [];
beforeEach(() => {
  urls = [];
  revoked = [];
  URL.createObjectURL = vi.fn(() => {
    const u = `blob:test/${urls.length}`;
    urls.push(u);
    return u;
  });
  URL.revokeObjectURL = vi.fn((u: string) => void revoked.push(u));
  // jsdom 31 checks pointer capture but only knows the mouse (id 1), not pointers from synthetic
  // events. Act like a browser: a pointer is active from its pointerdown to its pointerup.
  active.clear();
  const check = (id: number) => {
    if (!active.has(id)) throw new DOMException(`No active pointer with the given id (${id}) is found.`, "NotFoundError");
  };
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(check);
  vi.spyOn(Element.prototype, "releasePointerCapture").mockImplementation(check);
});
afterEach(() => vi.restoreAllMocks());
const active = new Set<number>();
const mounted: Array<{ unmount(): void }> = [];
afterEach(() => mounted.splice(0).forEach((m) => m.unmount()));

function mount(over: Partial<PinDef> = {}, media = true) {
  const m = mountJoin({ activity: { def: def(over) } });
  mounted.push(m);
  if (media) m.act(() => m.doc.getMap(ENGAGE_MEDIA_MAP).set(REF.id, PNG));
  return m;
}
const stage = (m: ReturnType<typeof mount>) => m.host.querySelector<HTMLElement>(".ob-pin-stage")!;

function stubRect(el: HTMLElement) {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON() {} }) as DOMRect;
}
function ptr(el: Element, type: string, x: number, y: number, o: { id?: number; t?: number; kind?: string } = {}) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clientX: x, clientY: y, pointerId: o.id ?? 1, pointerType: o.kind ?? "mouse", button: 0 });
  Object.defineProperty(e, "timeStamp", { value: o.t ?? 0 });
  const id = o.id ?? 1;
  if (type === "pointerdown") active.add(id);
  act(() => void el.dispatchEvent(e));
  if (type === "pointerup" || type === "pointercancel") active.delete(id);
}
function tap(el: HTMLElement, x: number, y: number) {
  ptr(el, "pointerdown", x, y);
  ptr(el, "pointerup", x, y);
}
const pins = (m: ReturnType<typeof mount>) => [...m.host.querySelectorAll(".ob-pin-pin")].map((b) => b.getAttribute("aria-label"));
const send = (m: ReturnType<typeof mount>) => byText(m.host, "Send")!;
const key = (el: Element, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));

describe("pin join", () => {
  it("hint, loading until the picture arrives, then the picture", () => {
    const m = mount({}, false);
    expect(m.text()).toContain(JOIN_COPY.hint1);
    expect(m.text()).toContain(JOIN_COPY.loading);
    expect(m.host.querySelector("img")).toBeNull();
    m.act(() => m.doc.getMap(ENGAGE_MEDIA_MAP).set(REF.id, PNG));
    expect(m.host.querySelector<HTMLImageElement>(".ob-pin-img")!.src).toBe("blob:test/0");
    expect(stage(m).getAttribute("aria-label")).toBe("Picture: Floor plan");
  });
  it("hint for 3 pins", () => {
    expect(mount({ maxPins: 3 }).text()).toContain(JOIN_COPY.hintN(3));
  });
  it("bad bytes: can't be shown, no <img>", () => {
    const m = mount({}, false);
    const bad = new Uint8Array(PNG);
    bad[2000] = bad[2000]! ^ 1;
    m.act(() => m.doc.getMap(ENGAGE_MEDIA_MAP).set(REF.id, bad));
    expect(m.text()).toContain(JOIN_COPY.bad);
    expect(m.host.querySelector("img")).toBeNull();
  });
  it("a picture the browser can't decode: can't be shown", () => {
    const m = mount();
    const img = m.host.querySelector<HTMLImageElement>(".ob-pin-img")!;
    m.act(() => void img.dispatchEvent(new Event("error")));
    expect(m.text()).toContain(JOIN_COPY.bad);
    expect(m.host.querySelector("img")).toBeNull();
  });
  it("tap places a pin; a drag does not; second tap moves it with 1 pin", () => {
    const m = mount();
    stubRect(stage(m));
    expect(send(m).hasAttribute("disabled")).toBe(true);
    tap(stage(m), 100, 150);
    expect(pins(m)).toEqual(["Pin 1 at B4"]);
    ptr(stage(m), "pointerdown", 300, 50);
    ptr(stage(m), "pointermove", 330, 50);
    ptr(stage(m), "pointerup", 330, 50);
    expect(pins(m)).toEqual(["Pin 1 at B4"]);
    tap(stage(m), 390, 290);
    expect(pins(m)).toEqual(["Pin 1 at F6"]);
    expect(send(m).hasAttribute("disabled")).toBe(false);
  });
  it("3 pins: fourth tap says all used; remove; counter follows", () => {
    const m = mount({ maxPins: 3 });
    stubRect(stage(m));
    tap(stage(m), 10, 10);
    tap(stage(m), 200, 150);
    tap(stage(m), 390, 290);
    expect(m.text()).toContain(STAGE_COPY.counter(3, 3));
    tap(stage(m), 100, 100);
    expect(m.text()).toContain(STAGE_COPY.allUsed(3));
    click(m.host.querySelector('[aria-label="Remove pin 2"]'));
    expect(pins(m)).toEqual(["Pin 1 at A1", "Pin 2 at F6"]);
    expect(m.text()).toContain(STAGE_COPY.counter(2, 3));
  });
  it("drag a pin moves it", () => {
    const m = mount();
    stubRect(stage(m));
    tap(stage(m), 20, 20);
    const pin = m.host.querySelector(".ob-pin-pin")!;
    ptr(pin, "pointerdown", 20, 20, { id: 2 });
    ptr(pin, "pointermove", 380, 280, { id: 2 });
    ptr(pin, "pointerup", 380, 280, { id: 2 });
    expect(pins(m)).toEqual(["Pin 1 at F6"]);
  });
  it("keyboard: arrows + Enter place a pin, Delete removes it, live region speaks", () => {
    const m = mount();
    const st = stage(m);
    act(() => st.focus());
    key(st, "ArrowRight");
    key(st, "Enter");
    expect(pins(m)).toEqual(["Pin 1 at D4"]);
    expect(m.host.querySelector('[aria-live="polite"]')!.textContent).toBe(STAGE_COPY.placed(1, "D4"));
    key(m.host.querySelector(".ob-pin-pin")!, "Delete");
    expect(pins(m)).toEqual([]);
    expect(m.host.querySelector('[aria-live="polite"]')!.textContent).toBe(STAGE_COPY.removed(1));
  });
  it("grid picker: 36 named buttons; C4 places at its centre and toggles off", () => {
    const m = mount({ maxPins: 2 });
    click(byText(m.host, STAGE_COPY.gridOn));
    const sq = m.host.querySelectorAll(".ob-pin-sq");
    expect(sq).toHaveLength(36);
    const c4 = m.host.querySelector('[aria-label="C4, row 4, column C"]')!;
    click(c4);
    expect(pins(m)).toEqual(["Pin 1 at C4"]);
    expect(c4.getAttribute("aria-pressed")).toBe("true");
    click(c4);
    expect(pins(m)).toEqual([]);
    expect(m.text()).toContain("Floor plan");
  });
  it("send writes a valid response with the current rev; Sent shows", () => {
    const m = mount();
    stubRect(stage(m));
    tap(stage(m), 200, 150);
    click(send(m));
    const v = m.doc.getMap(RESPONSES_MAP).get(`${m.activityId}|${m.client.key}`) as { rev: number; data: unknown };
    expect(v.rev).toBe(0);
    expect(v.data).toEqual({ pins: [{ x: 0.5, y: 0.5 }] });
    expect(m.h1()).toBe("Sent");
  });
  it("results after send: other pins show", () => {
    const m = mount();
    stubRect(stage(m));
    tap(stage(m), 200, 150);
    click(send(m));
    // Other participants answer; the client recomputes results.
    m.act(() => {
      for (let i = 0; i < 5; i++) m.engage.responses.set(`${m.activityId}|other${i}`, { rev: 0, at: i, data: { pins: [{ x: 0.1 * i, y: 0.2 }] } });
    });
    return new Promise<void>((done) => setTimeout(() => {
      act(() => {});
      expect(m.host.querySelectorAll(".ob-pin-other").length).toBeGreaterThan(0);
      done();
    }, 1100));
  });
  it("closed and revealed: in/out text", () => {
    const area = [{ shape: "rect" as const, x: 0, y: 0, w: 0.5, h: 0.5 }];
    const m = mount({ correct: area, revealCorrect: true, maxPins: 3 });
    m.act(() => {
      m.engage.respond(m.activityId, m.client.key, { pins: [squareCentre("A1")!, squareCentre("F6")!] });
    });
    m.act(() => m.engage.close(m.activityId));
    return new Promise<void>((done) => setTimeout(() => {
      act(() => {});
      expect(m.text()).toContain(JOIN_COPY.some(1, 2));
      done();
    }, 1100));
  });
  it("the object URL is revoked on unmount", () => {
    const m = mount();
    mounted.pop();
    m.unmount();
    expect(revoked).toContain("blob:test/0");
  });
});

describe("pin results view", () => {
  const media = { get: (id: string) => (id === REF.id ? PNG : undefined), subscribe: () => () => {} };
  const res = (n: number) =>
    aggregatePins(def({ maxPins: 1 }), Array.from({ length: n }, (_, i) => ({ key: `k${String(i).padStart(3, "0")}`, env: { rev: 0, at: i, data: { pins: [{ x: (i % 40) / 40, y: Math.floor(i / 40) / 10 }] } } })) as never);
  it("draws others as dots up to 150 pins, a heatmap above", async () => {
    const { render } = await import("../../../test/render");
    const { PinParticipantResults } = await import("./Participant");
    const a = render(<PinParticipantResults def={def()} results={res(20)} media={media} mine={{ pins: [{ x: 0.5, y: 0.5 }] }} />);
    expect(a.host.querySelectorAll(".ob-pin-other")).toHaveLength(20);
    expect(a.host.querySelectorAll(".ob-pin-heat")).toHaveLength(0);
    expect(a.host.querySelectorAll(".ob-pin-pin")).toHaveLength(1);
    a.unmount();
    const b = render(<PinParticipantResults def={def()} results={res(200)} media={media} />);
    expect(b.host.querySelectorAll(".ob-pin-other")).toHaveLength(0);
    expect(b.host.querySelectorAll(".ob-pin-heat").length).toBeGreaterThan(0);
    expect(b.host.textContent).toContain("200 people");
    b.unmount();
  });
  it("revealed areas: drawn, with in/out and people text", async () => {
    const { render } = await import("../../../test/render");
    const { PinParticipantResults } = await import("./Participant");
    const area = [{ shape: "ellipse" as const, x: 0.4, y: 0.4, w: 0.2, h: 0.2 }];
    const d = def({ correct: area, revealCorrect: true });
    const r = aggregatePins(d as never, [{ key: "a", env: { rev: 0, at: 1, data: { pins: [{ x: 0.5, y: 0.5 }] } } }] as never);
    const a = render(<PinParticipantResults def={d} results={r} media={media} mine={{ pins: [{ x: 0.5, y: 0.5 }] }} />);
    expect(a.host.querySelectorAll(".ob-pin-correct")).toHaveLength(1);
    expect(a.host.textContent).toContain(JOIN_COPY.inside);
    expect(a.host.textContent).toContain(JOIN_COPY.people(1, 1));
    a.unmount();
    const b = render(<PinParticipantResults def={d} results={r} media={media} mine={{ pins: [{ x: 0.9, y: 0.9 }] }} />);
    expect(b.host.textContent).toContain(JOIN_COPY.outside);
    b.unmount();
  });
});
