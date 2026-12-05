/**
 * Emoji, sticker and GIF drawing.
 *
 * Emoji use the viewer's system emoji font (no image set to license or bundle).
 * Each emoji is rasterised once per size bucket into an offscreen canvas; stickers
 * add a white die-cut outline and a soft shadow around the glyph.
 *
 * GIFs come from GIPHY as looping muted MP4s (much smaller than .gif). Videos
 * play only while they are on screen; the editor keeps redrawing at ~15 fps
 * while any are visible.
 */
import { gifMediaUrl, type ShapeOf } from "@open-board/schema";

export const EMOJI_FONT = `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif`;
/** Glyph size as a share of the box. Stickers leave room for the outline. */
const GLYPH = 0.86;
const STICKER_GLYPH = 0.72;

// ---------------------------------------------------------------------------
// Emoji bitmaps
// ---------------------------------------------------------------------------
type Bitmap = HTMLCanvasElement;
const emojiCache = new Map<string, Bitmap | null>();
const MAX_CACHE = 600;

function newCanvas(px: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = px;
  // jsdom has no 2D context.
  try {
    return c.getContext("2d") ? c : null;
  } catch {
    return null;
  }
}

/** Power-of-two size bucket so zooming doesn't re-rasterise every frame. */
export function sizeBucket(screenPx: number): number {
  const px = Math.max(16, Math.min(512, screenPx));
  return 2 ** Math.ceil(Math.log2(px));
}

function rasterEmoji(emoji: string, sticker: boolean, px: number): Bitmap | null {
  const glyph = newCanvas(px);
  if (!glyph) return null;
  const g = glyph.getContext("2d")!;
  const fs = px * (sticker ? STICKER_GLYPH : GLYPH);
  g.font = `${fs}px ${EMOJI_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  // Most emoji fonts sit a touch high on the middle baseline.
  g.fillText(emoji, px / 2, px / 2 + fs * 0.06);
  if (!sticker) return glyph;

  // Die-cut outline: stamp the glyph in a ring, then paint the stamp white.
  const out = newCanvas(px)!;
  const o = out.getContext("2d")!;
  const r = px * 0.045;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    o.drawImage(glyph, Math.cos(a) * r, Math.sin(a) * r);
  }
  o.globalCompositeOperation = "source-in";
  o.fillStyle = "#ffffff";
  o.fillRect(0, 0, px, px);

  const final = newCanvas(px)!;
  const f = final.getContext("2d")!;
  f.shadowColor = "rgba(29, 31, 35, 0.28)";
  f.shadowBlur = px * 0.04;
  f.shadowOffsetY = px * 0.02;
  f.drawImage(out, 0, 0);
  f.shadowColor = "transparent";
  f.drawImage(glyph, 0, 0);
  return final;
}

export function emojiBitmap(emoji: string, sticker: boolean, screenPx: number): Bitmap | null {
  const px = sizeBucket(screenPx);
  const key = `${sticker ? 1 : 0}|${px}|${emoji}`;
  let b = emojiCache.get(key);
  if (b === undefined) {
    if (emojiCache.size >= MAX_CACHE) emojiCache.delete(emojiCache.keys().next().value!);
    b = rasterEmoji(emoji, sticker, px);
    emojiCache.set(key, b);
  }
  return b;
}

export function drawEmoji(ctx: CanvasRenderingContext2D, s: ShapeOf<"emoji">, zoom: number) {
  const { x, y } = s;
  const { w, h, emoji, sticker } = s.props;
  const side = Math.min(w, h);
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const bmp = emojiBitmap(emoji, sticker, side * zoom * dpr);
  const dx = x + (w - side) / 2;
  const dy = y + (h - side) / 2;
  if (bmp) {
    ctx.drawImage(bmp, dx, dy, side, side);
    return;
  }
  // No offscreen canvas (tests): plain text.
  ctx.font = `${side * GLYPH}px ${EMOJI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, dx + side / 2, dy + side / 2);
}

// ---------------------------------------------------------------------------
// GIF videos
// ---------------------------------------------------------------------------
interface GifEntry {
  video: HTMLVideoElement;
  ready: boolean;
  failed: boolean;
  lastFrame: number;
}
const gifs = new Map<string, GifEntry>();
const readyListeners = new Set<() => void>();
/** Videos kept loaded; least recently drawn are dropped past this. */
const MAX_GIFS = 64;
let frameNo = 0;
let drewPlaying = false;

export function onMediaReady(l: () => void): () => void {
  readyListeners.add(l);
  return () => readyListeners.delete(l);
}
const notify = () => readyListeners.forEach((l) => l());

function gifEntry(id: string): GifEntry | null {
  let e = gifs.get(id);
  if (e) return e;
  if (typeof document === "undefined") return null;
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous"; // keeps PNG export working (no tainted canvas)
  e = { video, ready: false, failed: false, lastFrame: frameNo };
  const entry = e;
  video.addEventListener("loadeddata", () => {
    entry.ready = true;
    notify();
  });
  video.addEventListener("error", () => {
    entry.failed = true;
    notify();
  });
  try {
    video.src = gifMediaUrl(id, "mp4");
  } catch {
    entry.failed = true;
  }
  gifs.set(id, e);
  if (gifs.size > MAX_GIFS) evict();
  return e;
}

function evict() {
  const old = [...gifs.entries()].sort((a, b) => a[1].lastFrame - b[1].lastFrame);
  for (const [id, e] of old.slice(0, gifs.size - MAX_GIFS)) {
    e.video.pause();
    e.video.removeAttribute("src");
    e.video.load();
    gifs.delete(id);
  }
}

/** Call before drawing a scene frame. */
export function beginMediaFrame() {
  frameNo++;
  drewPlaying = false;
}

/**
 * Call after drawing a scene frame. Pauses GIFs that went off screen.
 * Returns true while a visible GIF is playing, so the caller schedules another frame.
 */
export function endMediaFrame(): boolean {
  for (const e of gifs.values()) {
    if (e.lastFrame < frameNo - 1 && !e.video.paused) e.video.pause();
  }
  return drewPlaying;
}

function placeholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string) {
  ctx.fillStyle = "#eceae4";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(8, w / 8, h / 8));
  ctx.fill();
  const fs = Math.max(8, Math.min(w, h) * 0.16);
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  ctx.fillStyle = "#8b8e95";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + h / 2);
}

export function drawGif(ctx: CanvasRenderingContext2D, s: ShapeOf<"gif">, opts: { animate: boolean }) {
  const { x, y } = s;
  const { w, h, gifId } = s.props;
  const e = gifEntry(gifId);
  if (!e || e.failed) return placeholder(ctx, x, y, w, h, "GIF");
  e.lastFrame = frameNo;
  if (opts.animate && e.video.paused) void e.video.play().catch(() => {});
  if (!e.ready) return placeholder(ctx, x, y, w, h, "GIF…");
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(6, w / 10, h / 10));
  ctx.clip();
  ctx.drawImage(e.video, x, y, w, h);
  ctx.restore();
  if (opts.animate) drewPlaying = true;
}
