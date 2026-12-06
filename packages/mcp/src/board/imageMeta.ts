/**
 * Drop metadata from picture bytes an agent uploads (EXIF with GPS and camera serials,
 * text comments) before they go into the board's media map. Byte-level, no decode:
 *
 *   JPEG: APP1–APP15 and COM segments before the first scan (APP0/JFIF stays). Two things
 *         are kept so the picture still looks right: the EXIF orientation (rewritten as an
 *         EXIF block holding only that tag) and the ICC colour profile (APP2 ICC_PROFILE).
 *   PNG:  eXIf, tEXt, iTXt and zTXt chunks, and anything after IEND.
 *   WebP: EXIF and XMP chunks (and their VP8X flags), and anything after the RIFF end.
 *
 * Other types, and anything this walker can't follow, pass through: from a malformed point
 * on the bytes are kept as they are (the media checks still decide if the picture is valid).
 */

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);

export function stripImageMetadata(b: Uint8Array): Uint8Array {
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return stripJpeg(b);
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return stripPng(b);
  if (b.length >= 12 && fourcc(b, 0) === 'RIFF' && fourcc(b, 8) === 'WEBP') return stripWebp(b);
  return b;
}

const fourcc = (b: Uint8Array, i: number) => String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!);
const startsWith = (b: Uint8Array, t: string) => b.length >= t.length && [...t].every((c, i) => b[i] === c.charCodeAt(0));

/** EXIF orientation (2–8) from an APP1 body ("Exif\0\0" + TIFF), or 0 for none / normal / unreadable. */
function exifOrientation(body: Uint8Array): number {
  if (!startsWith(body, 'Exif\0\0')) return 0;
  const t = body.subarray(6);
  if (t.length < 8) return 0;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return 0;
  if (dv.getUint16(2, le) !== 42) return 0;
  const ifd = dv.getUint32(4, le);
  if (ifd + 2 > t.length) return 0;
  const n = dv.getUint16(ifd, le);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) return 0;
    if (dv.getUint16(e, le) !== 0x0112) continue;
    if (dv.getUint16(e + 2, le) !== 3) return 0;
    const v = dv.getUint16(e + 8, le);
    return v >= 2 && v <= 8 ? v : 0;
  }
  return 0;
}

/** An APP1 segment with an EXIF block holding only the orientation tag (big-endian TIFF). */
function orientationApp1(v: number): Uint8Array {
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([0xff, 0xe1, 0, body.length + 2, ...body]);
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  let kept = false; // orientation already written
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1]!;
    // Fill byte, or a marker without a length (TEM, RSTn): keep as is.
    if (m === 0xff) {
      keep.push(b.subarray(i, i + 1));
      i += 1;
      continue;
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      keep.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    // Start of scan or end of image: the rest is image data.
    if (m === 0xda || m === 0xd9) break;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2 || i + 2 + len > b.length) break;
    const body = b.subarray(i + 4, i + 2 + len);
    const icc = m === 0xe2 && startsWith(body, 'ICC_PROFILE\0');
    const dropped = ((m >= 0xe1 && m <= 0xef) || m === 0xfe) && !icc;
    if (!dropped) keep.push(b.subarray(i, i + 2 + len));
    else if (m === 0xe1 && !kept) {
      const o = exifOrientation(body);
      if (o) {
        keep.push(orientationApp1(o));
        kept = true;
      }
    }
    i += 2 + len;
  }
  keep.push(b.subarray(i));
  return join(keep);
}

function stripPng(b: Uint8Array): Uint8Array {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = dv.getUint32(i, false);
    const end = i + 12 + len;
    if (end > b.length) break;
    const type = String.fromCharCode(b[i + 4]!, b[i + 5]!, b[i + 6]!, b[i + 7]!);
    if (!PNG_DROP.has(type)) keep.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return join(keep); // trailing bytes after IEND are dropped
  }
  keep.push(b.subarray(i));
  return join(keep);
}

function stripWebp(b: Uint8Array): Uint8Array {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = Math.min(b.length, 8 + dv.getUint32(4, true));
  const keep: Uint8Array[] = [b.subarray(0, 12)];
  let i = 12;
  while (i + 8 <= end) {
    const type = fourcc(b, i);
    const size = dv.getUint32(i + 4, true);
    const next = i + 8 + size + (size & 1);
    if (next > end) break;
    if (type === 'VP8X' && size >= 1) {
      const c = b.slice(i, next);
      c[8] = c[8]! & ~0x0c; // EXIF and XMP flags
      keep.push(c);
    } else if (type !== 'EXIF' && type !== 'XMP ') keep.push(b.subarray(i, next));
    i = next;
  }
  keep.push(b.subarray(i, end)); // a malformed tail is kept as is; bytes past the RIFF end are dropped
  const out = join(keep);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}
