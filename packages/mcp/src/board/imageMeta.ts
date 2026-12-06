/**
 * Drop metadata from picture bytes an agent uploads (EXIF with GPS and camera serials,
 * text comments) before they go into the board's media map. Byte-level, no decode:
 *
 *   JPEG: APP1–APP15 and COM segments before the first scan (APP0/JFIF stays).
 *   PNG:  eXIf, tEXt, iTXt and zTXt chunks, and anything after IEND.
 *
 * Other types, and anything this walker can't follow, pass through: from a malformed point
 * on the bytes are kept as they are (the media checks still decide if the picture is valid).
 */

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);

export function stripImageMetadata(b: Uint8Array): Uint8Array {
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return stripJpeg(b);
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return stripPng(b);
  return b;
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
    const dropped = (m >= 0xe1 && m <= 0xef) || m === 0xfe;
    if (!dropped) keep.push(b.subarray(i, i + 2 + len));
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
