import { MAX_COMMENT_IMAGE } from "@open-board/schema";

const MAX_SIDE = 1024;
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
/** Raw files above this are refused before decoding. */
export const MAX_IMAGE_FILE = 20 * 1024 * 1024;

/**
 * Shrink a picture to a small JPEG data URL that fits in a comment.
 * Re-encoding drops metadata (EXIF location etc.) and anything that isn't pixels.
 */
export async function imageToDataUrl(file: Blob): Promise<string> {
  if (!TYPES.has(file.type)) throw new Error("Use a PNG, JPEG, WebP or GIF picture.");
  if (file.size > MAX_IMAGE_FILE) throw new Error("Picture is over 20 MB.");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Can't read this picture.");
  }
  try {
    let side = MAX_SIDE;
    for (let attempt = 0; attempt < 6; attempt++) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k));
      const h = Math.max(1, Math.round(bmp.height * k));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff"; // JPEG has no alpha
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const url = c.toDataURL("image/jpeg", 0.8);
      if (url.length <= MAX_COMMENT_IMAGE) return url;
      side = Math.round(side * 0.7);
    }
  } finally {
    bmp.close();
  }
  throw new Error("Picture is too big.");
}
