import { useEffect, useRef } from "react";
import type { Editor } from "../engine/editor";
import type { Box } from "../engine/camera";
import { PALETTE, swatch, type ColorName } from "../engine/theme";

const W = 200;
const H = 132;
const PAD = 8;
/** Enough to show the board's shape without slowing big boards down. */
const MAX_DRAWN = 4000;

/** Board overview in the corner. Click or drag to move the view. */
export function Minimap({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const map = useRef<{ world: Box; s: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const vp = editor.viewport;
      const content = editor.contentBounds();
      const world = content ? union(content, vp) : vp;
      const s = Math.min((W - PAD * 2) / Math.max(world.w, 1), (H - PAD * 2) / Math.max(world.h, 1));
      const ox = (W - world.w * s) / 2 - world.x * s;
      const oy = (H - world.h * s) / 2 - world.y * s;
      map.current = { world, s, ox, oy };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      let n = 0;
      for (const sh of editor.store.shapes()) {
        if (++n > MAX_DRAWN) break;
        if (sh.parentId.startsWith("shape:") || editor.isHidden(sh)) continue;
        const b = editor.geom(sh).bounds;
        const color = (sh.props as { color?: ColorName }).color;
        ctx.fillStyle = sh.type === "frame" ? "#e3e0d8" : sh.type === "sticky" && color ? swatch(color).note : "#9a9690";
        ctx.fillRect(ox + b.x * s, oy + b.y * s, Math.max(1.5, b.w * s), Math.max(1.5, b.h * s));
      }
      ctx.strokeStyle = "#3b5bdb";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ox + vp.x * s, oy + vp.y * s, vp.w * s, vp.h * s);
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    draw();
    const offCam = editor.subscribeCamera(request);
    const offStore = editor.store.subscribe(request);
    return () => {
      cancelAnimationFrame(frame);
      offCam();
      offStore();
    };
  }, [editor]);

  const moveTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const m = map.current;
    if (!m) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) * W) / r.width;
    const y = ((e.clientY - r.top) * H) / r.height;
    editor.centerOn({ x: (x - m.ox) / m.s, y: (y - m.oy) / m.s });
  };

  return (
    <div className="ob-island ob-minimap">
      <canvas
        ref={ref}
        style={{ width: W, height: H }}
        role="img"
        aria-label="Board overview. Click to move the view."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e);
        }}
      />
    </div>
  );
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
