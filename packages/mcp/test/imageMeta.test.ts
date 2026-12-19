import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { MEDIA_MAP, refFor } from '@open-board/schema/engage';
import { stripImageMetadata } from '../src/board/imageMeta.js';
import { BoardStore } from '../src/board/store.js';
import { setup, principal } from './helpers.js';
import { connectClient } from './engage-harness.js';

const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
const seg = (m: number, body: number[]) => [0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const be = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const chunk = (type: string, body: number[]) => [...be(body.length), ...ascii(type), ...body, 1, 2, 3, 4];
const has = (b: Uint8Array, t: string) => Buffer.from(b).includes(Buffer.from(t, 'latin1'));

const APP0 = seg(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const SOF = seg(0xc0, [8, 0, 48, 0, 64, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const SCAN = [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), ...Array.from({ length: 1500 }, (_, i) => (i * 7) & 0x7f), 0xff, 0xd9];
function jpeg(meta: boolean) {
  return new Uint8Array([
    0xff, 0xd8, ...APP0,
    ...(meta ? seg(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPS 51.5N camera SN123')]) : []),
    ...(meta ? seg(0xe2, ascii('ICC_PROFILE')) : []),
    ...(meta ? seg(0xfe, ascii('secret comment')) : []),
    ...SOF, ...SCAN,
  ]);
}
const IHDR = chunk('IHDR', [...be(64), ...be(48), 8, 2, 0, 0, 0]);
const IDAT = chunk('IDAT', Array.from({ length: 1500 }, (_, i) => i & 255));
const IEND = chunk('IEND', []);
function png(meta: boolean) {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...IHDR,
    ...(meta ? [...chunk('eXIf', ascii('MM GPS')), ...chunk('tEXt', ascii('Author\0Ann')), ...chunk('iTXt', ascii('XML:com.adobe.xmp')), ...chunk('zTXt', ascii('Raw profile'))] : []),
    ...IDAT, ...IEND, ...(meta ? ascii('trailing secret') : []),
  ]);
}

describe('stripImageMetadata', () => {
  it('JPEG: drops APP1–APP15 and COM, keeps SOI, APP0, SOF and the scan', () => {
    const out = stripImageMetadata(jpeg(true));
    expect(out).toEqual(jpeg(false));
    for (const t of ['Exif', 'ICC_PROFILE', 'secret comment', 'SN123']) expect(has(out, t)).toBe(false);
    expect(has(out, 'JFIF')).toBe(true);
  });
  it('PNG: drops eXIf/tEXt/iTXt/zTXt and bytes after IEND', () => {
    const out = stripImageMetadata(png(true));
    expect(out).toEqual(png(false));
    expect(has(out, 'trailing')).toBe(false);
  });
  it('JPEG: keeps only the EXIF orientation and the ICC profile (#173)', () => {
    const le16 = (v: number) => [v & 255, v >> 8];
    const le32 = (v: number) => [...le16(v & 0xffff), ...le16(v >>> 16)];
    // Little-endian TIFF, IFD0 with a camera serial (ASCII, 0xa431) before the orientation tag.
    const exif = (o: number) => seg(0xe1, [
      ...ascii('Exif'), 0, 0, 0x49, 0x49, ...le16(42), ...le32(8), ...le16(2),
      ...le16(0xa431), ...le16(2), ...le32(6), ...le32(38), ...le16(0x0112), ...le16(3), ...le32(1), ...le16(o), 0, 0,
      ...le32(0), ...ascii('SN123'), 0,
    ]);
    const icc = seg(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1, ...ascii('sRGB')]);
    const pic = (...mid: number[][]) => new Uint8Array([0xff, 0xd8, ...APP0, ...mid.flat(), ...SOF, ...SCAN]);
    const orient6 = [0xff, 0xe1, 0, 34, ...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    expect(stripImageMetadata(pic(exif(6), icc, seg(0xfe, ascii('c'))))).toEqual(pic(orient6, icc));
    expect(has(stripImageMetadata(pic(exif(6))), 'SN123')).toBe(false);
    // Normal orientation needs no EXIF at all.
    expect(stripImageMetadata(pic(exif(1), icc))).toEqual(pic(icc));
  });
  it('WebP: drops EXIF and XMP chunks, clears their VP8X flags and fixes the RIFF size (#173)', () => {
    const le32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
    const ck = (type: string, body: number[]) => [...ascii(type), ...le32(body.length), ...body, ...(body.length & 1 ? [0] : [])];
    const webp = (flags: number, ...chunks: number[][]) => {
      const body = [...ascii('WEBP'), ...chunks.flat()];
      return new Uint8Array([...ascii('RIFF'), ...le32(body.length), ...body]);
    };
    const vp8x = (flags: number) => ck('VP8X', [flags, 0, 0, 0, 63, 0, 0, 47, 0, 0]);
    const iccp = ck('ICCP', ascii('sRGB'));
    const img = ck('VP8L', Array.from({ length: 301 }, (_, i) => i & 255));
    const dirty = webp(0x2c, vp8x(0x2c), iccp, img, ck('EXIF', ascii('MM GPS SN123')), ck('XMP ', ascii('<x:xmpmeta>')));
    const out = stripImageMetadata(new Uint8Array([...dirty, ...ascii('trailing')]));
    expect(out).toEqual(webp(0x20, vp8x(0x20), iccp, img));
    for (const t of ['SN123', 'xmpmeta', 'trailing']) expect(has(out, t)).toBe(false);
    const clean = webp(0, img);
    expect(stripImageMetadata(clean)).toEqual(clean);
  });
  it('clean pictures, other types and malformed bytes pass through', () => {
    expect(stripImageMetadata(jpeg(false))).toEqual(jpeg(false));
    expect(stripImageMetadata(png(false))).toEqual(png(false));
    const gif = new Uint8Array(ascii('GIF89a\x10\x00'));
    expect(stripImageMetadata(gif)).toBe(gif);
    // Truncated segment length: kept from that point on, nothing lost.
    const cut = new Uint8Array([0xff, 0xd8, ...APP0, 0xff, 0xe1, 0x7f, 0xff, 1, 2]);
    expect(stripImageMetadata(cut)).toEqual(cut);
  });
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

describe('MCP pin picture upload strips metadata', () => {
  it.each([['jpeg', jpeg], ['png', png]] as const)('%s: stored bytes and ref are the stripped picture', async (_n, make) => {
    const base = setup();
    const alice = await connectClient(base.svc, principal('alice'), clients);
    const b64 = Buffer.from(make(true)).toString('base64');
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Where?', imageBase64: b64 }, x: 0, y: 0 });
    expect(r.error).toBeUndefined();
    const def = (new BoardStore(base.doc).get(r.data.activity.id)!.props as any).def;
    const ref = refFor(make(false)) as any;
    expect(typeof ref).not.toBe('string');
    expect(def.image).toEqual({ ...ref, alt: '' });
    expect(base.doc.getMap(MEDIA_MAP).get(ref.id)).toEqual(make(false));
  });
});
