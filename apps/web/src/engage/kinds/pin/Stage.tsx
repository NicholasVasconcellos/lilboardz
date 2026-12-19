/**
 * The pin stage (plan 11, 5.3 and 5.4): the picture with own pins, tap to drop, drag to move,
 * pinch / wheel / buttons to zoom, keyboard crosshair, and an A1 to F6 grid picker. Positions
 * are fractions of the picture. No import from the app or the canvas engine.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { PIN_GRID, PIN_PICKER, PIN_POINT_SCALE, SQUARES, normPoint, squareCentre, squareOf, type PinArea, type PinPoint } from "@open-board/schema/engage/pin";
import { IDENTITY, MAX_SCALE, panBy, toPicture, toScreen, zoomAt, type View } from "./panzoom";

export const TAP_SLOP_PX = 10;
export const TAP_MS = 500;
/** Touch drags draw the pin this far above the finger. */
export const LIFT_PX = 36;

export const STAGE_COPY = {
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomReset: "Reset zoom",
  gridOn: "Pick a grid square instead",
  gridOff: "Hide the grid",
  remove: "Remove",
  allUsed: (n: number) => `You've used all ${n} pins. Remove one to place it elsewhere.`,
  placed: (i: number, sq: string) => `Pin ${i} placed at ${sq}`,
  moved: (i: number, sq: string) => `Pin ${i} moved to ${sq}`,
  removed: (i: number) => `Pin ${i} removed`,
  counter: (n: number, max: number) => `${n} of ${max} ${max === 1 ? "pin" : "pins"}`,
} as const;

export interface StageProps {
  src: string | null;
  alt: string;
  /** Picture width / height. */
  aspect: number;
  pins: PinPoint[];
  maxPins: number;
  readOnly?: boolean;
  onChange?(pins: PinPoint[]): void;
  /** Revealed correct areas. */
  areas?: PinArea[];
  /** Other people's pins: flat [x0, y0, ...] in 0..1000 (results). */
  others?: number[];
  /** Heat grid (PIN_GRID^2) drawn instead of `others` when set. */
  heat?: number[] | null;
  /** The picture failed to decode in the browser. */
  onImgError?(): void;
}

const same = (a: PinPoint, b: PinPoint) => a.x === b.x && a.y === b.y;

interface Ptr {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  t: number;
  pin: number | null;
  touch: boolean;
}

export function PinStage(p: StageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(IDENTITY);
  const [cross, setCross] = useState<PinPoint>({ x: 0.5, y: 0.5 });
  const [focus, setFocus] = useState(false);
  const [say, setSay] = useState("");
  const [shake, setShake] = useState(0);
  const [warn, setWarn] = useState<string | null>(null);
  const [grid, setGrid] = useState(false);
  const [drag, setDrag] = useState<{ i: number; at: PinPoint } | null>(null);
  const ptrs = useRef(new Map<number, Ptr>());
  const pinch = useRef<{ d: number; v: View } | null>(null);
  const pins = p.pins;
  const ro = !!p.readOnly || !p.onChange;

  useEffect(() => setWarn(null), [pins.length]);

  const rect = () => stage.current?.getBoundingClientRect() ?? null;
  const local = (cx: number, cy: number) => {
    const r = rect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height, r };
  };

  const write = (next: PinPoint[]) => p.onChange?.(next);
  const place = (pt: PinPoint) => {
    if (ro) return;
    const q = normPoint(pt);
    if (pins.some((x) => same(x, q))) return;
    if (pins.length < p.maxPins) {
      write([...pins, q]);
      setSay(STAGE_COPY.placed(pins.length + 1, squareOf(q)));
    } else if (p.maxPins === 1) {
      write([q]);
      setSay(STAGE_COPY.moved(1, squareOf(q)));
    } else {
      setWarn(STAGE_COPY.allUsed(p.maxPins));
      setShake((n) => n + 1);
    }
  };
  const removeAt = (i: number) => {
    if (ro) return;
    write(pins.filter((_, j) => j !== i));
    setSay(STAGE_COPY.removed(i + 1));
  };
  const moveTo = (i: number, pt: PinPoint) => write(pins.map((x, j) => (j === i ? normPoint(pt) : x)));

  // ---- pointer ----
  const down = (e: PointerEvent, pin: number | null) => {
    if (pin !== null) e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp || Date.now(), pin, touch: e.pointerType === "touch" });
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, v: view };
    }
  };
  const move = (e: PointerEvent) => {
    const q = ptrs.current.get(e.pointerId);
    if (!q) return;
    const dx = e.clientX - q.x, dy = e.clientY - q.y;
    q.x = e.clientX;
    q.y = e.clientY;
    if (ptrs.current.size >= 2 && pinch.current) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1;
      const c = local((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      if (c) setView(zoomAt(pinch.current.v, d / pinch.current.d, c.x, c.y, 1, 1));
      return;
    }
    if (q.pin !== null && !ro) {
      const l = local(e.clientX, e.clientY - (q.touch ? LIFT_PX : 0));
      if (l) setDrag({ i: q.pin, at: normPoint(toPicture(view, l.x, l.y, 1, 1)) });
      return;
    }
    const far = Math.hypot(e.clientX - q.sx, e.clientY - q.sy) > TAP_SLOP_PX;
    if (far && view.s > 1) {
      const r = rect();
      if (r) setView((v) => panBy(v, dx / r.width, dy / r.height, 1, 1));
    }
  };
  const up = (e: PointerEvent) => {
    const q = ptrs.current.get(e.pointerId);
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (!q) return;
    if (q.pin !== null) {
      if (drag && drag.i === q.pin) {
        moveTo(q.pin, drag.at);
        setSay(STAGE_COPY.moved(q.pin + 1, squareOf(drag.at)));
      }
      setDrag(null);
      return;
    }
    const far = Math.hypot(e.clientX - q.sx, e.clientY - q.sy) > TAP_SLOP_PX;
    const quick = (e.timeStamp || Date.now()) - q.t <= TAP_MS;
    if (!far && quick && ptrs.current.size === 0) {
      const l = local(e.clientX, e.clientY);
      if (l) place(toPicture(view, l.x, l.y, 1, 1));
    }
  };
  const cancel = (e: PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    pinch.current = null;
    setDrag(null);
  };
  const wheel = (e: WheelEvent) => {
    const l = local(e.clientX, e.clientY);
    if (!l) return;
    setView((v) => zoomAt(v, e.deltaY < 0 ? 1.25 : 0.8, l.x, l.y, 1, 1));
  };
  const zoom = (f: number) => setView((v) => (f === 0 ? IDENTITY : zoomAt(v, f, 0.5, 0.5, 1, 1)));

  // ---- keyboard ----
  const key = (e: KeyboardEvent) => {
    if (e.target !== stage.current) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = arrows[e.key];
    if (d) {
      e.preventDefault();
      setCross((c) => normPoint({ x: c.x + d[0], y: c.y + d[1] }));
    } else if ((e.key === "Enter" || e.key === " ") && !ro) {
      e.preventDefault();
      place(cross);
    } else if (e.key === "+" || e.key === "=") zoom(1.25);
    else if (e.key === "-") zoom(0.8);
    else if (e.key === "0") zoom(0);
  };

  const shown = pins.map((pt, i) => (drag?.i === i ? drag.at : pt));
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const others = p.heat ? null : p.others ?? null;
  const vbH = 1000 / (p.aspect || 1);

  return (
    <div className="ob-pin">
      <div
        ref={stage}
        className={`ob-pin-stage${focus ? " ob-pin-focus" : ""}`}
        style={{ aspectRatio: String(p.aspect || 1) }}
        role="group"
        aria-label={`Picture: ${p.alt || "no description"}`}
        aria-describedby="ob-pin-help"
        tabIndex={0}
        onBlur={() => setFocus(false)}
        onKeyDown={(e) => {
          // The crosshair is for keyboard use only (pointer taps focus the stage too).
          if (e.target === stage.current) setFocus(true);
          key(e);
        }}
        onPointerDown={(e) => {
          setFocus(false);
          down(e, null);
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onWheel={wheel}
      >
        <div className="ob-pin-layer" style={{ transform: `translate(${pct(view.tx)}, ${pct(view.ty)}) scale(${view.s})` }}>
          {p.src && <img className="ob-pin-img" src={p.src} alt="" draggable={false} onError={p.onImgError} />}
          <svg className="ob-pin-over" viewBox={`0 0 1000 ${vbH}`} preserveAspectRatio="none" aria-hidden="true">
            {p.heat &&
              p.heat.map((c, i) =>
                c > 0 ? (
                  <rect
                    key={i}
                    x={((i % PIN_GRID) * 1000) / PIN_GRID}
                    y={(Math.floor(i / PIN_GRID) * vbH) / PIN_GRID}
                    width={1000 / PIN_GRID}
                    height={vbH / PIN_GRID}
                    className="ob-pin-heat"
                    fillOpacity={0.15 + (0.6 * c) / Math.max(1, ...p.heat!)}
                  />
                ) : null,
              )}
            {others &&
              Array.from({ length: others.length >> 1 }, (_, i) => (
                <circle key={i} className="ob-pin-other" cx={others[i * 2]} cy={(others[i * 2 + 1]! / PIN_POINT_SCALE) * vbH} r={8 / view.s} />
              ))}
            {(p.areas ?? []).map((a, i) =>
              a.shape === "rect" ? (
                <rect key={i} className="ob-pin-correct" x={a.x * 1000} y={a.y * vbH} width={a.w * 1000} height={a.h * vbH} />
              ) : (
                <ellipse key={i} className="ob-pin-correct" cx={(a.x + a.w / 2) * 1000} cy={(a.y + a.h / 2) * vbH} rx={(a.w / 2) * 1000} ry={(a.h / 2) * vbH} />
              ),
            )}
            {grid &&
              Array.from({ length: PIN_PICKER - 1 }, (_, i) => (
                <g key={i} className="ob-pin-gridline">
                  <line x1={((i + 1) * 1000) / PIN_PICKER} y1={0} x2={((i + 1) * 1000) / PIN_PICKER} y2={vbH} />
                  <line x1={0} y1={((i + 1) * vbH) / PIN_PICKER} x2={1000} y2={((i + 1) * vbH) / PIN_PICKER} />
                </g>
              ))}
          </svg>
          {grid && SQUARES.map((s, i) => (
            <span key={s} className="ob-pin-gridlabel" aria-hidden="true" style={{ left: pct((i % PIN_PICKER) / PIN_PICKER), top: pct(Math.floor(i / PIN_PICKER) / PIN_PICKER) }}>{s}</span>
          ))}
        </div>
        {shown.map((pt, i) => {
          const at = toScreen(view, pt.x, pt.y, 1, 1);
          return (
            <button
              key={i}
              type="button"
              className={`ob-pin-pin${drag?.i === i ? " ob-pin-dragging" : ""}`}
              style={{ left: pct(at.x), top: pct(at.y) }}
              aria-label={`Pin ${i + 1} at ${squareOf(pt)}`}
              disabled={ro}
              onPointerDown={(e) => down(e, i)}
              onKeyDown={(e) => {
                if (e.key === "Delete" || e.key === "Backspace") {
                  e.preventDefault();
                  removeAt(i);
                }
              }}
            >
              <span className="ob-pin-head" aria-hidden="true">{i + 1}</span>
            </button>
          );
        })}
        {focus && !ro && (
          <span className="ob-pin-cross" aria-hidden="true" style={{ left: pct(toScreen(view, cross.x, cross.y, 1, 1).x), top: pct(toScreen(view, cross.x, cross.y, 1, 1).y) }} />
        )}
      </div>
      <p id="ob-pin-help" className="ob-pin-sr">
        Arrow keys move a crosshair, Enter drops a pin, plus and minus zoom. Pins can be removed with Delete.
      </p>
      <div className="ob-pin-tools">
        <button type="button" className="ob-join-btn ob-pin-tool" aria-label={STAGE_COPY.zoomOut} disabled={view.s <= 1} onClick={() => zoom(0.8)}>−</button>
        <button type="button" className="ob-join-btn ob-pin-tool" aria-label={STAGE_COPY.zoomIn} disabled={view.s >= MAX_SCALE} onClick={() => zoom(1.25)}>+</button>
        <button type="button" className="ob-join-btn ob-pin-tool" aria-label={STAGE_COPY.zoomReset} disabled={view.s === 1} onClick={() => zoom(0)}>1×</button>
        {!ro && (
          <span key={shake} className={`ob-pin-counter${shake ? " ob-pin-shake" : ""}`}>{STAGE_COPY.counter(pins.length, p.maxPins)}</span>
        )}
      </div>
      {warn && <p className="ob-join-line" role="status">{warn}</p>}
      {!ro && pins.length > 0 && (
        <ul className="ob-pin-list">
          {pins.map((pt, i) => (
            <li key={i}>
              <span>Pin {i + 1} · {squareOf(pt)}</span>
              <button type="button" className="ob-join-link" aria-label={`Remove pin ${i + 1}`} onClick={() => removeAt(i)}>{STAGE_COPY.remove}</button>
            </li>
          ))}
        </ul>
      )}
      {!ro && (
        <button type="button" className="ob-join-link" aria-expanded={grid} onClick={() => setGrid((g) => !g)}>
          {grid ? STAGE_COPY.gridOff : STAGE_COPY.gridOn}
        </button>
      )}
      {grid && !ro && <GridPicker alt={p.alt} pins={pins} onPick={(sq) => {
        const c = squareCentre(sq)!;
        const i = pins.findIndex((x) => same(x, c));
        if (i >= 0) removeAt(i);
        else place(c);
      }} />}
      <p className="ob-pin-sr" aria-live="polite">{say}</p>
    </div>
  );
}

/** A real table of 36 toggle buttons; arrow keys move between squares. */
export function GridPicker({ alt, pins, onPick }: { alt: string; pins: PinPoint[]; onPick(square: string): void }) {
  const table = useRef<HTMLTableElement>(null);
  const has = (sq: string) => {
    const c = squareCentre(sq)!;
    return pins.some((p) => same(p, c));
  };
  const nav = (e: KeyboardEvent, i: number) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PIN_PICKER, ArrowDown: PIN_PICKER }[e.key as "ArrowLeft"];
    if (d === undefined) return;
    const j = i + d;
    if (j < 0 || j >= SQUARES.length) return;
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && Math.floor(j / PIN_PICKER) !== Math.floor(i / PIN_PICKER)) return;
    e.preventDefault();
    table.current?.querySelectorAll<HTMLButtonElement>("button")[j]?.focus();
  };
  return (
    <div className="ob-pin-picker">
      {alt && <p className="ob-join-line">{alt}</p>}
      <table ref={table} className="ob-pin-table">
        <caption className="ob-pin-sr">Grid squares, columns A to F, rows 1 to 6</caption>
        <tbody>
          {Array.from({ length: PIN_PICKER }, (_, r) => (
            <tr key={r}>
              {Array.from({ length: PIN_PICKER }, (_, c) => {
                const i = r * PIN_PICKER + c;
                const sq = SQUARES[i]!;
                return (
                  <td key={sq}>
                    <button type="button" className="ob-pin-sq" aria-pressed={has(sq)} aria-label={`${sq}, row ${r + 1}, column ${sq[0]}`} onClick={() => onPick(sq)} onKeyDown={(e) => nav(e, i)}>
                      {sq}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
