/**
 * Picture pipeline for pin activities (plan 11, 4): board capture or upload, then a white
 * background, longest side at most 1280 px, JPEG down an encode ladder until it fits
 * MAX_PIN_IMAGE_BYTES. Re-encoding drops EXIF (location, device).
 */
import { MAX_PIN_IMAGE_BYTES, MAX_PIN_IMAGE_SIDE, MIN_PIN_IMAGE_SIDE, putBoardMedia, type MediaRef } from "@open-board/schema/engage";
import type * as Y from "yjs";
import type { Editor } from "../../../app/engine/editor";
import { renderShapesToCanvas, shapesFor } from "../../../app/engine/export";

/** (longest side, quality), tried in order. */
export const LADDER: ReadonlyArray<readonly [number, number]> = [
  [1280, 0.8], [1280, 0.65], [1024, 0.7], [1024, 0.55], [800, 0.6], [800, 0.45],
];

export const MSG = {
  tooDetailed: "This picture is too detailed. Try a smaller area or a simpler picture.",
  svg: "Add the SVG to the board and use a frame.",
  type: "Use a JPEG, PNG, WebP or GIF picture.",
  decode: "This picture can't be read.",
  capture: "This area can't be captured.",
  upload: "This picture can't be uploaded. Try another file.",
  empty: "There is nothing to capture here.",
  tooSmall: "This picture is too small.",
} as const;

export type Encoded = { ok: true; bytes: Uint8Array; w: number; h: number } | { ok: false; error: string };

/** Target size for a source: fits `side`, keeps the aspect ratio, never upscales. */
export function fitSize(w: number, h: number, side: number): { w: number; h: number } {
  const s = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

type Source = CanvasImageSource & { width: number; height: number };

function toBlob(c: HTMLCanvasElement, q: number): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    try {
      c.toBlob((b) => resolve(b), "image/jpeg", q);
    } catch (e) {
      reject(e);
    }
  });
}

function readBlob(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === "function") return b.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(b);
  });
}

/** Encode down the ladder. */
export async function encodePinImage(src: Source, opts: { maxBytes?: number } = {}): Promise<Encoded> {
  const max = opts.maxBytes ?? MAX_PIN_IMAGE_BYTES;
  if (Math.min(src.width, src.height) < 1) return { ok: false, error: MSG.empty };
  let lastSide = 0;
  let canvas: HTMLCanvasElement | null = null;
  try {
    for (const [side, q] of LADDER) {
      const t = fitSize(src.width, src.height, Math.min(side, MAX_PIN_IMAGE_SIDE));
      if (Math.min(t.w, t.h) < MIN_PIN_IMAGE_SIDE) return { ok: false, error: MSG.tooSmall };
      if (side !== lastSide || !canvas) {
        canvas = document.createElement("canvas");
        canvas.width = t.w;
        canvas.height = t.h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return { ok: false, error: MSG.capture };
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, t.w, t.h);
        ctx.drawImage(src, 0, 0, t.w, t.h);
        lastSide = side;
      }
      const blob = await toBlob(canvas, q);
      if (!blob) return { ok: false, error: MSG.capture };
      if (blob.size <= max) return { ok: true, bytes: new Uint8Array(await readBlob(blob)), w: t.w, h: t.h };
    }
  } catch {
    // SecurityError: a tainted canvas (cross-origin media without CORS).
    return { ok: false, error: MSG.capture };
  }
  return { ok: false, error: MSG.tooDetailed };
}

const UPLOAD_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** Decode an uploaded file (first frame of a GIF), refusing SVG and non-images before decode. */
export async function decodeUpload(file: Blob & { name?: string }): Promise<{ ok: true; src: Source } | { ok: false; error: string }> {
  const type = (file.type || "").toLowerCase();
  if (type === "image/svg+xml" || /\.svg$/i.test(file.name ?? "")) return { ok: false, error: MSG.svg };
  if (!UPLOAD_TYPES.has(type)) return { ok: false, error: MSG.type };
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { ok: true, src: bmp };
  } catch {
    return { ok: false, error: MSG.decode };
  }
}

/** Activity cards are never part of a capture (the card may sit inside the frame). */
const SKIP = new Set(["activity", "joincard"]);

/** Render shapes (a frame with its children, or the selection) to a canvas; null when empty. */
export async function captureShapes(editor: Editor, ids: string[]): Promise<HTMLCanvasElement | null> {
  const shapes = shapesFor(editor, ids.filter((id) => editor.store.getShape(id)));
  if (!shapes.some((s) => !SKIP.has(s.type))) return null;
  return renderShapesToCanvas(editor, shapes, { scale: 2, maxSide: MAX_PIN_IMAGE_SIDE, skipTypes: SKIP, pad: false, background: "#ffffff" });
}

/** Encode and store in the board media map. Returns the ref or an error message. */
export async function storePicture(doc: Y.Doc, src: Source): Promise<MediaRef | string> {
  const enc = await encodePinImage(src);
  if (!enc.ok) return enc.error;
  return putBoardMedia(doc, enc.bytes);
}
