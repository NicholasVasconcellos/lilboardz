/**
 * Eyedropper: pick a color from the screen.
 *
 * Browsers with the EyeDropper API (Chrome, Edge) use the native picker, which
 * shows its own magnifier and can sample anywhere on screen. Elsewhere (Safari,
 * Firefox) a built-in picker samples the board canvas: a round loupe follows the
 * pointer and shows the pixels under it magnified, with the picked pixel boxed.
 */
import { normalizeHex, rgbToHex } from "./color";

interface NativeEyeDropper {
  open(opts?: { signal?: AbortSignal }): Promise<{ sRGBHex: string }>;
}
type EyeDropperCtor = new () => NativeEyeDropper;

export const hasNativeEyeDropper = () => typeof window !== "undefined" && "EyeDropper" in window;

/** Resolves to `#rrggbb`, or null if the user cancels. */
export async function pickScreenColor(opts: { forceBuiltIn?: boolean } = {}): Promise<string | null> {
  if (!opts.forceBuiltIn && hasNativeEyeDropper()) {
    try {
      const Ctor = (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper;
      const r = await new Ctor().open();
      return normalizeHex(r.sRGBHex);
    } catch {
      return null; // Esc / dismissed
    }
  }
  return pickFromBoard();
}

/** Loupe size (css px), grid of sampled pixels (odd), and magnification per pixel. */
const LOUPE = 132;
const GRID = 11;
const CELL = LOUPE / GRID;

/** Snapshot of every canvas on the page, composited in device pixels over the page background. */
function snapshot(): { canvas: HTMLCanvasElement; dpr: number } {
  const dpr = window.devicePixelRatio || 1;
  const out = document.createElement("canvas");
  out.width = Math.round(window.innerWidth * dpr);
  out.height = Math.round(window.innerHeight * dpr);
  const ctx = out.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor || "#ffffff";
  if (ctx.fillStyle === "rgba(0, 0, 0, 0)") ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  for (const c of Array.from(document.querySelectorAll("canvas"))) {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height || !c.width || !c.height) continue;
    if (c.closest(".ob-eyedrop")) continue;
    try {
      ctx.drawImage(c, r.left * dpr, r.top * dpr, r.width * dpr, r.height * dpr);
    } catch {
      /* unreadable canvas: skip */
    }
  }
  return { canvas: out, dpr };
}

function pickFromBoard(): Promise<string | null> {
  return new Promise((resolve) => {
    const { canvas: snap, dpr } = snapshot();
    const sctx = snap.getContext("2d", { willReadFrequently: true })!;
    const sample = (x: number, y: number): string => {
      const px = Math.min(snap.width - 1, Math.max(0, Math.round(x * dpr)));
      const py = Math.min(snap.height - 1, Math.max(0, Math.round(y * dpr)));
      try {
        const d = sctx.getImageData(px, py, 1, 1).data;
        return rgbToHex(d[0]!, d[1]!, d[2]!);
      } catch {
        return "#000000"; // tainted snapshot
      }
    };

    const layer = document.createElement("div");
    layer.className = "ob-eyedrop";
    layer.setAttribute("role", "application");
    layer.setAttribute("aria-label", "Pick a color: click to pick, Esc to cancel");
    layer.tabIndex = -1;
    const loupe = document.createElement("div");
    loupe.className = "ob-eyedrop-loupe";
    const zoom = document.createElement("canvas");
    zoom.width = Math.round(LOUPE * dpr);
    zoom.height = Math.round(LOUPE * dpr);
    zoom.style.width = zoom.style.height = `${LOUPE}px`;
    const label = document.createElement("div");
    label.className = "ob-eyedrop-label";
    loupe.append(zoom, label);
    layer.append(loupe);
    document.body.append(layer);
    layer.focus();
    const zctx = zoom.getContext("2d")!;

    let current = "#000000";
    const draw = (x: number, y: number) => {
      loupe.style.transform = `translate(${x - LOUPE / 2}px, ${y - LOUPE / 2}px)`;
      // The GRID x GRID css pixels around the pointer, one cell each.
      const half = (GRID - 1) / 2;
      zctx.imageSmoothingEnabled = false;
      zctx.clearRect(0, 0, zoom.width, zoom.height);
      zctx.drawImage(snap, (x - half - 0.5) * dpr, (y - half - 0.5) * dpr, GRID * dpr, GRID * dpr, 0, 0, zoom.width, zoom.height);
      zctx.strokeStyle = "rgba(0,0,0,0.12)";
      zctx.lineWidth = 1;
      for (let i = 1; i < GRID; i++) {
        const p = Math.round(i * CELL * dpr) + 0.5;
        zctx.beginPath();
        zctx.moveTo(p, 0);
        zctx.lineTo(p, zoom.height);
        zctx.moveTo(0, p);
        zctx.lineTo(zoom.width, p);
        zctx.stroke();
      }
      const c0 = half * CELL * dpr;
      zctx.lineWidth = 2 * dpr;
      zctx.strokeStyle = "#ffffff";
      zctx.strokeRect(c0, c0, CELL * dpr, CELL * dpr);
      zctx.lineWidth = 1 * dpr;
      zctx.strokeStyle = "#000000";
      zctx.strokeRect(c0 - dpr, c0 - dpr, CELL * dpr + 2 * dpr, CELL * dpr + 2 * dpr);
      current = sample(x, y);
      label.textContent = current.toUpperCase();
      loupe.style.setProperty("--ob-eyedrop-color", current);
    };

    const done = (v: string | null) => {
      layer.remove();
      window.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        done(current);
      }
    };
    window.addEventListener("keydown", onKey, true);
    layer.addEventListener("pointermove", (e) => draw(e.clientX, e.clientY));
    layer.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) return done(null);
      draw(e.clientX, e.clientY);
      done(current);
    });
    layer.addEventListener("contextmenu", (e) => e.preventDefault());
    draw(window.innerWidth / 2, window.innerHeight / 2);
  });
}
