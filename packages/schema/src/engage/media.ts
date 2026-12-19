/**
 * Pictures for pin-on-image activities (plan 11, 6.4). Pure, no DOM, no yjs: shared by the
 * web app, the join page and the MCP server.
 *
 * A picture is stored once as bytes (`Uint8Array`) in a media map and referenced from the
 * def by content hash. Every reader checks the bytes against the reference (size, sniffed
 * type and dimensions, hash) before it decodes them, so a peer can't swap the picture or
 * send a decompression bomb.
 */

// Step 0 (plan 11, 13): a 150 kB picture plus 200 responses synced over y-webrtc to an early
// and a late peer in ~50 ms; 250 kB still passed, 300 kB never arrived (the 256 KiB data
// channel message limit). So the engage doc may hold one picture at a time.
export const MAX_PIN_IMAGE_BYTES = 150_000;
export const MAX_PIN_IMAGE_SIDE = 1280;
export const MIN_PIN_IMAGE_SIDE = 16;
export const PIN_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PinImageMime = (typeof PIN_IMAGE_MIMES)[number];
/** Board doc root map: mediaId -> Uint8Array. Outside undo. */
export const MEDIA_MAP = "engageMedia";
/** Engage doc root map: mediaId -> Uint8Array. */
export const ENGAGE_MEDIA_MAP = "media";
/** Board doc root map: mediaId -> first time (ms) a load saw it unreferenced. Outside undo. */
export const MEDIA_ORPHANS_MAP = "engageMediaOrphans";
/** An unreferenced picture is kept this long, so undoing a card delete (any tab) or a capture in flight keeps it. */
export const MEDIA_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
/** All pictures of one board. */
export const MAX_BOARD_MEDIA_BYTES = 2_000_000;
/**
 * Pictures kept in the engage doc: the current one, plus the last one when both together fit
 * MAX_ENGAGE_MEDIA_BYTES, so switching back doesn't send it again. A late joiner's first sync
 * stays under 256 KiB.
 */
export const MAX_ENGAGE_MEDIA_ENTRIES = 2;
/** Bytes of the pictures kept in the engage doc: never more than one picture at the cap. */
export const MAX_ENGAGE_MEDIA_BYTES = MAX_PIN_IMAGE_BYTES;
export const MEDIA_ID_RE = /^[0-9a-f]{32}$/;

export interface MediaRef {
  id: string;
  mime: PinImageMime;
  w: number;
  h: number;
  bytes: number;
}

// ---------------------------------------------------------------------------
// SHA-256 (sync; small pictures only). FIPS 180-4.
// ---------------------------------------------------------------------------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data: Uint8Array): Uint8Array {
  const len = data.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000), false);
  dv.setUint32(total - 4, (len << 3) >>> 0, false);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15]!, b = W[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      W[i] = (W[i - 16]! + s0 + W[i - 7]! + s1) >>> 0;
    }
    let a = H[0]!, b = H[1]!, c = H[2]!, d = H[3]!, e = H[4]!, f = H[5]!, g = H[6]!, h = H[7]!;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i]! + W[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0]! + a) >>> 0; H[1] = (H[1]! + b) >>> 0; H[2] = (H[2]! + c) >>> 0; H[3] = (H[3]! + d) >>> 0;
    H[4] = (H[4]! + e) >>> 0; H[5] = (H[5]! + f) >>> 0; H[6] = (H[6]! + g) >>> 0; H[7] = (H[7]! + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, H[i]!, false);
  return out;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** First 32 hex characters of SHA-256(bytes). */
export function mediaId(bytes: Uint8Array): string {
  return hex(sha256(bytes)).slice(0, 32);
}

// ---------------------------------------------------------------------------
// Header sniffing: magic bytes and dimensions, no decode.
// ---------------------------------------------------------------------------

export interface Sniffed {
  mime: PinImageMime;
  w: number;
  h: number;
}

function sniffJpeg(b: Uint8Array): Sniffed | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    let m = b[i + 1]!;
    // Fill bytes.
    while (m === 0xff && i + 2 < b.length) {
      i++;
      m = b[i + 1]!;
    }
    i += 2;
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) continue; // markers without length
    if (m === 0xd9 || m === 0xda) return null; // end, or scan before any frame header
    if (i + 2 > b.length) return null;
    const len = (b[i]! << 8) | b[i + 1]!;
    if (len < 2) return null;
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 7 > b.length) return null;
      const h = (b[i + 3]! << 8) | b[i + 4]!;
      const w = (b[i + 5]! << 8) | b[i + 6]!;
      return { mime: "image/jpeg", w, h };
    }
    i += len;
  }
  return null;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function sniffPng(b: Uint8Array): Sniffed | null {
  if (b.length < 24 || !PNG_SIG.every((v, i) => b[i] === v)) return null;
  if (String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!) !== "IHDR") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { mime: "image/png", w: dv.getUint32(16, false), h: dv.getUint32(20, false) };
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
function sniffWebp(b: Uint8Array): Sniffed | null {
  if (b.length < 30 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8 ") {
    // Frame tag (3 bytes), start code 9d 01 2a, then 14-bit width and height.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { mime: "image/webp", w: ((b[27]! << 8) | b[26]!) & 0x3fff, h: ((b[29]! << 8) | b[28]!) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return { mime: "image/webp", w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    const w = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
    const h = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
    return { mime: "image/webp", w, h };
  }
  return null;
}

/** Type and size from the header, or null for anything that isn't a JPEG, PNG or WebP. */
export function sniffImage(bytes: unknown): Sniffed | null {
  if (!(bytes instanceof Uint8Array)) return null;
  return sniffJpeg(bytes) ?? sniffPng(bytes) ?? sniffWebp(bytes);
}

/** Sides and size inside the pin limits. */
export function imageFits(s: { w: number; h: number }, bytes: number): boolean {
  const ok = (v: number) => Number.isInteger(v) && v >= MIN_PIN_IMAGE_SIDE && v <= MAX_PIN_IMAGE_SIDE;
  return ok(s.w) && ok(s.h) && bytes >= 1 && bytes <= MAX_PIN_IMAGE_BYTES;
}

const verified = new WeakMap<Uint8Array, string>();

/** True when `bytes` are exactly the picture `ref` describes. Cached per bytes object. */
export function checkMedia(ref: MediaRef | null | undefined, bytes: unknown): bytes is Uint8Array {
  if (!ref || !(bytes instanceof Uint8Array)) return false;
  if (bytes.length !== ref.bytes || !imageFits(ref, bytes.length)) return false;
  const s = sniffImage(bytes);
  if (!s || s.mime !== ref.mime || s.w !== ref.w || s.h !== ref.h) return false;
  let id = verified.get(bytes);
  if (id === undefined) {
    id = mediaId(bytes);
    verified.set(bytes, id);
  }
  return id === ref.id;
}

/** A reference for raw bytes (sniffed, sized, hashed), or an error message. */
export function refFor(bytes: Uint8Array): MediaRef | string {
  const s = sniffImage(bytes);
  if (!s) return "image must be JPEG, PNG or WebP";
  if (!imageFits(s, bytes.length)) {
    return `image must be at most ${MAX_PIN_IMAGE_BYTES / 1000} kB and ${MAX_PIN_IMAGE_SIDE} px per side (at least ${MIN_PIN_IMAGE_SIDE} px)`;
  }
  return { id: mediaId(bytes), mime: s.mime, w: s.w, h: s.h, bytes: bytes.length };
}
