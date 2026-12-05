/**
 * Where a step points (plan 11 §6.5): a screen box in viewport (client) pixels.
 * DOM anchors use `data-tb-id` (toolbar) and `data-tour` attributes; canvas anchors
 * use the editor's own geometry so they follow pan, zoom and drags.
 */
import type { Box } from "../engine/camera";
import type { Editor } from "../engine/editor";
import type { Anchor } from "./kit";

export const TOUR_ANCHORS = [
  "zoombar", "zoom-fit", "undo", "geo-subbar", "contextbar", "theme-picker", "lessons", "exit", "cb-group", "arrow-add", "flow-play",
] as const;
export type TourAnchorId = (typeof TOUR_ANCHORS)[number];

const DOT = 24;

function domBox(el: Element | null): Box | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  // Hidden elements (visibility: hidden while the context bar measures itself) don't count.
  if (el instanceof HTMLElement && el.style.visibility === "hidden") return null;
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function viewportSize() {
  return { w: window.innerWidth || document.documentElement.clientWidth, h: window.innerHeight || document.documentElement.clientHeight };
}

/** Screen box of the anchor, or null when it is not in the DOM or fully off screen. */
export function resolveAnchor(a: Anchor, editor: Editor, ctx: { ref(name: string): string | undefined }, root: ParentNode = document): Box | null {
  let box: Box | null = null;
  const toClient = (b: Box): Box => {
    const r = editor.container.getBoundingClientRect();
    return { x: b.x + r.left, y: b.y + r.top, w: b.w, h: b.h };
  };
  const pageBox = (b: Box): Box => {
    const p = editor.pageToScreen({ x: b.x, y: b.y });
    const z = editor.camera.z;
    return toClient({ x: p.x, y: p.y, w: b.w * z, h: b.h * z });
  };
  const dot = (p: { x: number; y: number }) => {
    const s = editor.pageToScreen(p);
    return toClient({ x: s.x - DOT / 2, y: s.y - DOT / 2, w: DOT, h: DOT });
  };
  switch (a.kind) {
    case "none":
      return null;
    case "tool":
      box = domBox(root.querySelector(`.ob-toolbar [data-tb-id="${a.id}"]`));
      break;
    case "ui":
      box = domBox(root.querySelector(`[data-tour="${a.id}"]`));
      break;
    case "shape": {
      const ids = (Array.isArray(a.ref) ? a.ref : [a.ref]).map((r) => ctx.ref(r)).filter((id): id is string => !!id && !!editor.store.getShape(id));
      if (!ids.length) return null;
      const b = editor.contentBounds(ids);
      if (!b) return null;
      const t = editor.transient;
      const moving = t && ids.every((id) => t.ids.has(id));
      box = pageBox(moving ? { ...b, x: b.x + t.dx, y: b.y + t.dy } : b);
      break;
    }
    case "selection": {
      const b = editor.selectionScreenBounds();
      box = b ? toClient(b) : null;
      break;
    }
    case "handle": {
      const h = editor.handles().find((x) => x.id === a.id);
      box = h ? dot(h.p) : null;
      break;
    }
    case "quickDot": {
      const id = ctx.ref(a.ref);
      const target = editor.quickTarget();
      if (!id || target?.id !== id) return null;
      const d = editor.quickDots(target).find((x) => x.dir === a.dir);
      box = d ? dot(d.p) : null;
      break;
    }
    case "arrowAdd": {
      const id = ctx.ref(a.ref);
      const d = id ? editor.arrowAddDots().find((x) => x.id === id) : undefined;
      box = d ? dot(d.p) : null;
      break;
    }
  }
  if (!box) return null;
  const v = viewportSize();
  if (box.x + box.w < 0 || box.y + box.h < 0 || box.x > v.w || box.y > v.h) return null;
  return box;
}

/** True when the anchor is a canvas thing that exists but is scrolled out of view ("Show it" can bring it back). */
export function offscreenShapeBox(a: Anchor, editor: Editor, ctx: { ref(name: string): string | undefined }): Box | null {
  if (a.kind !== "shape") return null;
  const ids = (Array.isArray(a.ref) ? a.ref : [a.ref]).map((r) => ctx.ref(r)).filter((id): id is string => !!id && !!editor.store.getShape(id));
  return ids.length ? editor.contentBounds(ids) : null;
}
