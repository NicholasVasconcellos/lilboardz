import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK_HEADER_BYTES,
  ChunkedChannel,
  FALLBACK_MAX_MESSAGE,
  HIGH_WATER,
  MAX_FRAME,
  MAX_QUEUED_FRAMES,
  Reassembler,
  chunkingWrtc,
  frameLimit,
  isChunkFrame,
  splitMessage,
  type ChannelLike,
} from "./chunk";

const bytes = (n: number, seed = 1) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
};

/** Byte-for-byte check. toEqual walks a typed array one element at a time
 * (~1 s per MiB), which made the multi-MiB tests time out on CI. */
const expectBytes = (got: Uint8Array | null | undefined, want: Uint8Array) => {
  expect(got).toBeInstanceOf(Uint8Array);
  expect(got!.length).toBe(want.length);
  let diff = -1;
  for (let i = 0; i < want.length; i++) if (got![i] !== want[i]) { diff = i; break; }
  expect(diff, "index of first different byte").toBe(-1);
};

describe("frameLimit", () => {
  it("uses the channel's max, capped", () => {
    expect(frameLimit(262144)).toBe(262144);
    expect(frameLimit(16 * 1024)).toBe(16 * 1024);
    expect(frameLimit(1 << 30)).toBe(MAX_FRAME);
  });
  it("falls back when unknown or silly", () => {
    for (const v of [null, undefined, 0, -1, NaN, Infinity, 5, 1000]) expect(frameLimit(v)).toBe(FALLBACK_MAX_MESSAGE);
  });
});

describe("splitMessage + Reassembler", () => {
  it("leaves small messages as they are", () => {
    const m = bytes(100);
    const f = splitMessage(m, 1, 1000);
    expect(f).toEqual([m]);
    expect(f[0]).toBe(m);
  });

  it("frames a small message that looks like a frame", () => {
    const m = splitMessage(bytes(3000), 9, 2048)[0]!;
    expect(isChunkFrame(m)).toBe(true);
    const f = splitMessage(m, 2, 4000);
    expect(f).toHaveLength(1);
    expect(f[0]).not.toBe(m);
    expect(new Reassembler().push(f[0]!)).toEqual(m);
  });

  it("splits into frames no bigger than the limit and joins them in order", () => {
    const m = bytes(992_691);
    const f = splitMessage(m, 7, 262144);
    expect(f.length).toBe(Math.ceil(m.length / (262144 - CHUNK_HEADER_BYTES)));
    for (const x of f) expect(x.length).toBeLessThanOrEqual(262144);
    const r = new Reassembler();
    const out = f.map((x) => r.push(x));
    expect(out.slice(0, -1).every((x) => x === null)).toBe(true);
    expectBytes(out.at(-1), m);
    expect(r.pending).toBe(0);
    expect(r.heldBytes).toBe(0);
  });

  it("joins frames that arrive out of order and interleaved", () => {
    const a = bytes(11000, 1), b = bytes(7000, 2);
    const fa = splitMessage(a, 1, 2044), fb = splitMessage(b, 2, 2044);
    expect([fa.length, fb.length]).toEqual([6, 4]);
    const order = [fb[2]!, fa[0]!, fb[0]!, fa[3]!, fa[1]!, fb[3]!, fa[5]!, fa[2]!, fb[1]!, fa[4]!];
    const r = new Reassembler();
    const got = order.map((x) => r.push(x)).filter((x): x is Uint8Array => x !== null);
    expect(got).toHaveLength(2);
    expect(got).toContainEqual(a);
    expect(got).toContainEqual(b);
    expect(r.pending).toBe(0);
  });

  it("ignores duplicates and bad frames", () => {
    const m = bytes(5000);
    const f = splitMessage(m, 3, 2044);
    const r = new Reassembler();
    expect(r.push(f[0]!)).toBeNull();
    expect(r.push(f[0]!)).toBeNull(); // duplicate
    expect(r.push(bytes(10))).toBeNull(); // not a frame
    const bad = f[1]!.slice();
    new DataView(bad.buffer).setUint32(8, 99); // index >= count
    expect(r.push(bad)).toBeNull();
    expect(r.push(f[1]!)).toBeNull();
    expect(r.push(f[2]!)).toEqual(m);
  });

  it("rejects tiny frames and frame counts the size can't need", () => {
    const frame = (id: number, index: number, count: number, total: number, len: number) => {
      const f = new Uint8Array(20 + len);
      f.set([0xff, 0x4c, 0x42, 0x01]);
      const v = new DataView(f.buffer);
      v.setUint32(4, id); v.setUint32(8, index); v.setUint32(12, count); v.setUint32(16, total);
      return f;
    };
    const r = new Reassembler();
    expect(r.push(frame(1, 0, 1000, 1_000_000, 0))).toBeNull(); // empty non-last frame
    expect(r.push(frame(1, 0, 1000, 1_000_000, 10))).toBeNull(); // short non-last frame
    expect(r.push(frame(2, 5, 1_000_000, 1_000_000, 1))).toBeNull(); // count > total / MIN_PAYLOAD
    expect(r.pending).toBe(0);
    expect(r.push(frame(3, 0, 1, 0, 0))).toEqual(new Uint8Array(0)); // empty message is fine
  });

  it("throws when asked to split with a tiny limit", () => {
    expect(() => splitMessage(bytes(5000), 1, 500)).toThrow(RangeError);
  });

  it("drops messages over the size cap", () => {
    const r = new Reassembler(3000);
    for (const x of splitMessage(bytes(5000), 1, 2044)) expect(r.push(x)).toBeNull();
    expect(r.pending).toBe(0);
  });

  it("keeps at most maxPartials and drops the oldest", () => {
    const r = new Reassembler(1 << 20, 2);
    const msgs = [1, 2, 3].map((id) => ({ id, m: bytes(3000, id), f: splitMessage(bytes(3000, id), id, 2044) }));
    for (const { f } of msgs) r.push(f[0]!);
    expect(r.pending).toBe(2);
    expect(r.push(msgs[0]!.f[1]!)).toBeNull(); // message 1 was dropped; this starts it again
    expect(r.push(msgs[2]!.f[1]!)).toEqual(msgs[2]!.m);
  });

  it("clear() forgets partial messages (lost peer)", () => {
    const m = bytes(7000);
    const f = splitMessage(m, 4, 2044);
    expect(f).toHaveLength(4);
    const r = new Reassembler();
    r.push(f[0]!);
    r.push(f[1]!);
    r.clear();
    expect(r.pending).toBe(0);
    expect(r.heldBytes).toBe(0);
    expect(r.push(f[2]!)).toBeNull();
    expect(r.push(f[3]!)).toBeNull();
  });
});

/** A fake RTCDataChannel pair. Sent data sits in `bufferedAmount` until `drain()`. */
class FakeChannel implements ChannelLike {
  label = "x";
  readyState = "open";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  binaryType = "blob";
  maxMessage = 262144;
  sent: Uint8Array[] = [];
  peer: FakeChannel | null = null;
  autoDrain = true;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onbufferedamountlow: ((ev: unknown) => void) | null = null;
  send(data: Uint8Array | ArrayBuffer | string | Blob) {
    if (this.readyState !== "open") throw new Error("InvalidStateError");
    const b = data instanceof Uint8Array ? data.slice() : new Uint8Array(data as ArrayBuffer);
    if (b.length > this.maxMessage) throw new TypeError("Trying to send message larger than max-message-size");
    this.sent.push(b);
    this.bufferedAmount += b.length;
    if (this.autoDrain) this.drain();
  }
  drain() {
    const out = this.sent.splice(0);
    this.bufferedAmount = 0;
    for (const b of out) this.peer?.onmessage?.({ data: b.buffer });
    if (out.length) this.onbufferedamountlow?.({});
  }
  close() {
    this.readyState = "closed";
    this.onclose?.({});
  }
}

function pair() {
  const a = new FakeChannel(), b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  const ca = new ChunkedChannel(a, () => a.maxMessage);
  const cb = new ChunkedChannel(b, () => b.maxMessage);
  const got: Uint8Array[] = [];
  cb.onmessage = (ev) => got.push(new Uint8Array(ev.data as ArrayBuffer));
  return { a, b, ca, cb, got };
}

describe("ChunkedChannel", () => {
  afterEach(() => vi.useRealTimers());

  it("forces arraybuffer on the real channel", () => {
    const { a } = pair();
    expect(a.binaryType).toBe("arraybuffer");
  });

  it("sends small messages unchanged", () => {
    const { a, ca, got } = pair();
    const m = bytes(1000);
    ca.send(m);
    expect(got).toEqual([m]);
    expect(isChunkFrame(got[0]!)).toBe(false);
    expect(a.onmessage).not.toBeNull();
  });

  it("delivers a ~1 MB message as one message to the other side", () => {
    const { a, ca, got } = pair();
    const m = bytes(992_691);
    ca.send(m);
    expect(got).toHaveLength(1);
    expectBytes(got[0], m);
    expect(a.sent).toHaveLength(0);
  });

  it("falls back to 64 KiB frames when the max size is unknown", () => {
    const a = new FakeChannel();
    a.maxMessage = FALLBACK_MAX_MESSAGE;
    a.autoDrain = false;
    const ca = new ChunkedChannel(a, () => null);
    ca.send(bytes(200_000));
    expect(a.sent.length).toBe(4);
    for (const x of a.sent) expect(x.length).toBeLessThanOrEqual(FALLBACK_MAX_MESSAGE);
  });

  it("waits for bufferedamountlow when the buffer is full, and keeps order", () => {
    vi.useFakeTimers();
    const { a, ca, got } = pair();
    a.autoDrain = false;
    const big = bytes(3 * 1024 * 1024, 5);
    const small = bytes(10, 6);
    ca.send(big);
    ca.send(small);
    // Stopped at the high-water mark; the rest waits here.
    expect(a.bufferedAmount).toBeGreaterThanOrEqual(HIGH_WATER);
    expect(a.bufferedAmount).toBeLessThan(HIGH_WATER + 262144);
    expect(ca.queued).toBeGreaterThan(0);
    expect(ca.bufferedAmount).toBeGreaterThan(a.bufferedAmount);
    expect(got).toHaveLength(0);
    let rounds = 0;
    while (ca.queued > 0 && rounds++ < 100) a.drain();
    a.drain();
    expect(got).toHaveLength(2);
    expectBytes(got[0], big);
    expectBytes(got[1], small);
  });

  it("retries on a timer when bufferedamountlow never fires", () => {
    vi.useFakeTimers();
    const a = new FakeChannel();
    a.autoDrain = false;
    const ca = new ChunkedChannel(a, () => a.maxMessage);
    a.onbufferedamountlow = null; // a channel that never fires the event
    ca.send(bytes(2 * 1024 * 1024));
    const before = a.sent.length;
    a.sent = [];
    a.bufferedAmount = 0;
    vi.advanceTimersByTime(100);
    expect(a.sent.length).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(0);
  });

  it("drops queued frames and partial messages when the channel closes", () => {
    vi.useFakeTimers();
    const { a, b, ca, cb, got } = pair();
    a.autoDrain = false;
    ca.send(bytes(3 * 1024 * 1024));
    const first = a.sent.splice(0, 2);
    a.bufferedAmount = 0;
    for (const x of first) b.onmessage?.({ data: x.buffer });
    expect(cb.reassembler.pending).toBe(1);
    a.readyState = "closed";
    a.onclose?.({});
    expect(ca.queued).toBe(0);
    b.close();
    expect(cb.reassembler.pending).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(got).toHaveLength(0);
  });

  it("closes the channel when a send throws mid-message (peer resyncs)", () => {
    const { a, ca } = pair();
    a.autoDrain = false;
    ca.send(bytes(2 * 1024 * 1024));
    a.bufferedAmount = 0;
    a.maxMessage = 10; // next frame throws
    a.onbufferedamountlow?.({});
    expect(ca.queued).toBe(0);
    expect(a.readyState).toBe("closed");
  });

  it("closes the channel when too much is queued", () => {
    const { a, ca } = pair();
    a.autoDrain = false;
    ca.send(new Uint8Array(50 * 1024 * 1024));
    expect(a.readyState).toBe("open");
    ca.send(new Uint8Array(50 * 1024 * 1024));
    expect(a.readyState).toBe("closed");
    expect(ca.queued).toBe(0);
  });

  it("closes the channel when too many small messages are queued", () => {
    const { a, ca } = pair();
    a.autoDrain = false;
    ca.send(bytes(2 * 1024 * 1024)); // fills the buffer, rest queued
    for (let i = 0; i < MAX_QUEUED_FRAMES && a.readyState === "open"; i++) ca.send(new Uint8Array(0));
    expect(a.readyState).toBe("closed");
  });

  it("closes the channel when a single-frame send fails on an open channel", () => {
    const { a, ca } = pair();
    a.maxMessage = 100; // remote takes less than it said
    expect(() => ca.send(bytes(1500))).toThrow();
    expect(a.readyState).toBe("closed");
  });

  it("keeps channels sharing a reassembler apart", () => {
    const shared = new Reassembler();
    const x = new FakeChannel(), y = new FakeChannel();
    const cx = new ChunkedChannel(x, () => null, shared);
    const cy = new ChunkedChannel(y, () => null, shared);
    const got: Uint8Array[] = [];
    cx.onmessage = (ev) => got.push(new Uint8Array(ev.data as ArrayBuffer));
    cy.onmessage = (ev) => got.push(new Uint8Array(ev.data as ArrayBuffer));
    const m1 = bytes(5000, 1), m2 = bytes(5000, 2);
    const f1 = splitMessage(m1, 1, 2044), f2 = splitMessage(m2, 1, 2044); // same id and size
    x.onmessage?.({ data: f1[0]!.slice().buffer });
    y.onmessage?.({ data: f2[0]!.slice().buffer });
    x.onmessage?.({ data: f1[1]!.slice().buffer });
    y.onmessage?.({ data: f2[1]!.slice().buffer });
    x.close(); // drops only x's partial
    expect(shared.pending).toBe(1);
    y.onmessage?.({ data: f2[2]!.slice().buffer });
    expect(got).toEqual([m2]);
    expect(cx.queued + cy.queued).toBe(0);
  });

  it("stops the message when the channel starts closing", () => {
    const { a, ca } = pair();
    a.autoDrain = false;
    ca.send(bytes(2 * 1024 * 1024));
    a.readyState = "closing";
    a.bufferedAmount = 0;
    a.onbufferedamountlow?.({});
    expect(ca.queued).toBe(0);
  });

  it("forwards open/close/error to on* and listeners", () => {
    const { a, ca } = pair();
    const seen: string[] = [];
    ca.onopen = () => seen.push("open");
    ca.addEventListener("open", () => seen.push("open2"));
    ca.onerror = () => seen.push("error");
    ca.onclose = () => seen.push("close");
    a.onopen?.({});
    a.onerror?.({});
    a.close();
    expect(seen).toEqual(["open", "open2", "error", "close"]);
  });

  it("passes non-chunk binary and strings through as is", () => {
    const { b, cb } = pair();
    const seen: unknown[] = [];
    cb.onmessage = (ev) => seen.push(ev.data);
    b.onmessage?.({ data: "hi" });
    expect(seen).toEqual(["hi"]);
  });
});

describe("chunkingWrtc", () => {
  class FakePC {
    static made: FakePC[] = [];
    ondatachannel: ((ev: { channel: ChannelLike }) => void) | null = null;
    sctp = { maxMessageSize: 100_000 };
    private secret = 42;
    constructor(readonly config?: unknown) {
      FakePC.made.push(this);
    }
    createDataChannel(label: string) {
      const c = new FakeChannel();
      c.label = label;
      c.maxMessage = 100_000;
      c.autoDrain = false;
      return c;
    }
    getSecret() {
      return this.secret; // needs `this` to be the real object
    }
  }
  const base = { RTCPeerConnection: FakePC, RTCSessionDescription: class {}, RTCIceCandidate: class {} };

  it("returns undefined without WebRTC", () => {
    expect(chunkingWrtc(null)).toBeUndefined();
  });

  it("wraps created and incoming channels, keeps other members working", () => {
    const w = chunkingWrtc(base)!;
    expect(w.RTCSessionDescription).toBe(base.RTCSessionDescription);
    const pc = new w.RTCPeerConnection({ x: 1 }) as unknown as FakePC;
    const real = FakePC.made.at(-1)!;
    expect(real.config).toEqual({ x: 1 });
    expect(pc.getSecret()).toBe(42);
    const ch = pc.createDataChannel("d") as unknown as ChunkedChannel;
    expect(ch).toBeInstanceOf(ChunkedChannel);
    ch.send(bytes(250_000));
    const raw = (ch as unknown as { channel: FakeChannel }).channel;
    for (const x of raw.sent) expect(x.length).toBeLessThanOrEqual(100_000); // used sctp.maxMessageSize

    let incoming: unknown = null;
    const h = (ev: { channel: ChannelLike }) => (incoming = ev.channel);
    pc.ondatachannel = h;
    expect(pc.ondatachannel).toBe(h);
    real.ondatachannel!({ channel: new FakeChannel() });
    expect(incoming).toBeInstanceOf(ChunkedChannel);
    // Channels of one connection share one reassembly budget.
    expect((incoming as ChunkedChannel).reassembler).toBe(ch.reassembler);
    pc.ondatachannel = null;
    expect(real.ondatachannel).toBeNull();
  });
});
