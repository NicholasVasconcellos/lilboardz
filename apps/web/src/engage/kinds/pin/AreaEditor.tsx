/**
 * Correct areas over the picture preview (plan 11, 5.1): drag an area to move it, drag its
 * corner to resize. Positions are fractions of the picture. Keyboard: arrows move the focused
 * area by 1% (Shift: 5%), Alt+arrows resize.
 */
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { MIN_PIN_AREA, type PinArea } from "@open-board/schema/engage";

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Clamp an area into the picture with at least MIN_PIN_AREA sides. */
export function clampArea(a: PinArea): PinArea {
  const w = Math.min(1, Math.max(MIN_PIN_AREA, a.w));
  const h = Math.min(1, Math.max(MIN_PIN_AREA, a.h));
  const x = Math.min(1 - w, Math.max(0, a.x));
  const y = Math.min(1 - h, Math.max(0, a.y));
  return { shape: a.shape, x: r4(x), y: r4(y), w: r4(w), h: r4(h) };
}

export function AreaEditor(props: { src: string | null; alt: string; aspect: number; areas: PinArea[]; onChange(areas: PinArea[]): void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; mode: "move" | "size"; px: number; py: number; a: PinArea } | null>(null);

  const start = (e: PointerEvent, i: number, mode: "move" | "size") => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { i, mode, px: e.clientX, py: e.clientY, a: props.areas[i]! };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    const r = box.current?.getBoundingClientRect();
    if (!d || !r || r.width <= 0 || r.height <= 0) return;
    const dx = (e.clientX - d.px) / r.width, dy = (e.clientY - d.py) / r.height;
    const next = d.mode === "move" ? { ...d.a, x: d.a.x + dx, y: d.a.y + dy } : { ...d.a, w: d.a.w + dx, h: d.a.h + dy };
    props.onChange(props.areas.map((a, j) => (j === d.i ? clampArea(next) : a)));
  };
  const end = () => {
    drag.current = null;
  };
  const key = (e: KeyboardEvent, i: number) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key as "ArrowLeft"];
    if (!d) return;
    e.preventDefault();
    const a = props.areas[i]!;
    const next = e.altKey ? { ...a, w: a.w + d[0]!, h: a.h + d[1]! } : { ...a, x: a.x + d[0]!, y: a.y + d[1]! };
    props.onChange(props.areas.map((x, j) => (j === i ? clampArea(next) : x)));
  };

  return (
    <div
      ref={box}
      className="ob-pin-area-box"
      style={{ aspectRatio: String(props.aspect) }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {props.src && <img src={props.src} alt={props.alt} draggable={false} />}
      {props.areas.map((a, i) => (
        <div
          key={i}
          role="button"
          tabIndex={0}
          aria-label={`Correct area ${i + 1}: drag to move, arrow keys move, Alt with arrow keys resizes`}
          className={`ob-pin-area ob-pin-area-${a.shape}`}
          style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` }}
          onPointerDown={(e) => start(e, i, "move")}
          onKeyDown={(e) => key(e, i)}
        >
          <span className="ob-pin-area-label" aria-hidden="true">{i + 1}</span>
          <span className="ob-pin-area-handle" aria-hidden="true" onPointerDown={(e) => start(e, i, "size")} />
        </div>
      ))}
    </div>
  );
}
