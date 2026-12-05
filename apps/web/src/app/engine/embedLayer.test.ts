import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { embedFrameAttrs, embedSrc, ROOT_MAP, type EmbedSource, type ShapeOf } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "./editor";
import { EMBED_HOST_ID } from "../../config";

beforeAll(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
});

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) {
    e.destroy();
    e.store.destroy();
  }
});

function mk() {
  const store = new BoardStore("test-board", { persist: false });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const ed = new Editor(store, el);
  ed.width = 1200;
  ed.height = 800;
  ed.setCamera({ x: 0, y: 0, z: 1 });
  editors.push(ed);
  return ed;
}

const YT: EmbedSource = { provider: "youtube", id: "dQw4w9WgXcQ" };
const embed = (id: string, source: EmbedSource = YT, x = 100, title = "YouTube video"): ShapeOf<"embed"> => ({
  id, type: "embed", parentId: "page:main", index: "a1", x, y: 100, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 640, h: 360, title, source },
});

const frames = () => document.querySelectorAll("iframe");

describe("EmbedLayer", () => {
  it("start mounts one iframe whose src, sandbox, allow and referrerPolicy come from the schema helpers", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    expect(ed.embeds.start("shape:embed01")).toBe(true);
    const f = frames();
    expect(f).toHaveLength(1);
    const a = embedFrameAttrs("youtube");
    expect(f[0]!.getAttribute("src")).toBe(embedSrc(YT, { embedHost: EMBED_HOST_ID }));
    expect(f[0]!.getAttribute("sandbox")).toBe(a.sandbox);
    expect(f[0]!.getAttribute("allow")).toBe(a.allow);
    expect(f[0]!.referrerPolicy).toBe(a.referrerPolicy);
    expect(f[0]!.hasAttribute("srcdoc")).toBe(false);
    expect(f[0]!.title).toBe("YouTube video");
    expect(ed.embeds.activeId).toBe("shape:embed01");
    expect(document.activeElement?.textContent).toBe("Done");
  });

  it("starting a second embed leaves exactly one iframe", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01"), embed("shape:embed02", { provider: "vimeo", id: "123" }, 300)]);
    ed.embeds.start("shape:embed01");
    ed.embeds.start("shape:embed02");
    expect(frames()).toHaveLength(1);
    expect(frames()[0]!.src).toContain("player.vimeo.com");
    expect(ed.embeds.activeId).toBe("shape:embed02");
  });

  it("stop removes the iframe and returns focus to the canvas", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    ed.embeds.start("shape:embed01");
    ed.embeds.stop();
    expect(frames()).toHaveLength(0);
    expect(ed.embeds.activeId).toBeNull();
    expect(ed.embeds.root.style.display).toBe("none");
    expect(document.activeElement).toBe(ed.overlayCanvas);
  });

  it("refuses a web url on the app's own origin", () => {
    const ed = mk();
    // jsdom runs on http://localhost, which never parses as a web embed; fake an https origin.
    const orig = location.origin;
    Object.defineProperty(window, "location", { value: new URL("https://board.example.com/app/"), configurable: true });
    try {
      ed.store.put([embed("shape:embed01", { provider: "web", url: "https://board.example.com/app/" })]);
      expect(ed.store.getShape("shape:embed01")).toBeTruthy();
      expect(ed.embeds.start("shape:embed01")).toBe(false);
      expect(frames()).toHaveLength(0);
    } finally {
      Object.defineProperty(window, "location", { value: new URL(orig), configurable: true });
    }
  });

  it("the bar shows the hostname as text", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01", { provider: "web", url: "https://example.com/?q=%3Cb%3Ex%3C/b%3E" }, 100, "<b>bold</b>")]);
    expect(ed.embeds.start("shape:embed01")).toBe(true);
    const bar = ed.embeds.root.querySelector(".ob-embed-bar")!;
    expect(bar.getAttribute("role")).toBe("toolbar");
    // The framed page may navigate away, so the bar names where it started.
    expect(bar.querySelector(".ob-embed-host")!.textContent).toBe("Started at example.com");
    expect(ed.embeds.root.querySelector("b")).toBeNull();
    expect(frames()[0]!.title).toBe("<b>bold</b>");
    expect((bar.querySelector(".ob-embed-hint") as HTMLElement).style.display).toBe("");
  });

  it("the bar names a built-in provider's site as is", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    expect(ed.embeds.start("shape:embed01")).toBe(true);
    expect(ed.embeds.root.querySelector(".ob-embed-host")!.textContent).toBe("youtube.com");
  });

  it("sync follows the camera", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    ed.embeds.start("shape:embed01");
    expect(ed.embeds.root.style.transform).toBe("translate(100px, 100px)");
    ed.setCamera({ x: -50, y: 0, z: 0.5 });
    expect(ed.embeds.root.style.transform).toBe("translate(25px, 50px)");
    const box = ed.embeds.root.querySelector(".ob-embed-frame") as HTMLElement;
    expect(box.style.width).toBe("320px");
    expect(box.style.height).toBe("180px");
    // Fully off screen: closes.
    ed.setCamera({ x: -5000, y: 0, z: 1 });
    expect(ed.embeds.activeId).toBeNull();
  });

  it("closes when the shape is deleted", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    ed.embeds.start("shape:embed01");
    ed.deleteShapes(["shape:embed01"]);
    expect(ed.embeds.activeId).toBeNull();
    expect(frames()).toHaveLength(0);
  });

  it("closes without a toast when a peer makes it private", () => {
    const ed = mk();
    ed.setHidden((s) => s.meta.secret === true);
    ed.store.put([embed("shape:embed01")]);
    ed.embeds.start("shape:embed01");
    const m = ed.store.doc.getMap(ROOT_MAP).get("shape:embed01") as Y.Map<unknown>;
    ed.store.doc.transact(() => m.set("meta", { secret: true }), "remote");
    expect(ed.embeds.activeId).toBeNull();
    expect(ed.embeds.stoppedByChange).toBe(false);
    expect(frames()).toHaveLength(0);
  });

  it("closes when its source changes", () => {
    const ed = mk();
    ed.store.put([embed("shape:embed01")]);
    ed.embeds.start("shape:embed01");
    // A remote write to the record's props.
    const m = ed.store.doc.getMap(ROOT_MAP).get("shape:embed01") as Y.Map<unknown>;
    ed.store.doc.transact(() => m.set("props", { ...embed("x").props, source: { provider: "youtube", id: "aaaaaaaaaaa" } }), "remote");
    expect(ed.embeds.activeId).toBeNull();
    expect(frames()).toHaveLength(0);
  });
});
