/**
 * Chunked WebRTC data channel messages.
 *
 * A data channel can't carry a message bigger than the remote's SCTP max message size
 * (Chrome: 256 KiB). y-webrtc sends each Yjs message as one `send()`, so a big version or a
 * big first sync throws inside y-webrtc, which swallows the error: the peer never gets it.
 *
 * `chunkingWrtc()` wraps RTCPeerConnection so every data channel it makes splits big messages
 * into frames and joins them on the other side. Pass it to y-webrtc (simple-peer) as
 * `peerOpts: { wrtc: chunkingWrtc() }`. Messages that fit go out unchanged, so small messages
 * still work with older peers. Older peers drop chunk frames (unknown message type).
 *
 * Frame: 20-byte header + payload.
 *   0..3  magic FF 4C 42 01 (never a y-webrtc message: those start with a small varUint type)
 *   4..7  message id (u32)  8..11 index (u32)  12..15 count (u32)  16..19 total bytes (u32)
 */

const MAGIC = [0xff, 0x4c, 0x42, 0x01] as const;
export const CHUNK_HEADER_BYTES = 20;
/** Used when the channel's max message size is unknown. */
export const FALLBACK_MAX_MESSAGE = 64 * 1024;
/** Frames never get bigger than this, even when the peer allows more. */
export const MAX_FRAME = 256 * 1024;
/**
 * Every frame but the last carries at least this much, so a peer can't flood us with tiny
 * frames. A remote max message size below MIN_PAYLOAD + header is treated as unknown.
 */
export const MIN_PAYLOAD = 1024;
/**
 * Largest message we join, and most bytes held in partial messages per connection. Bigger
 * messages are dropped (a Y.Doc over 64 MiB doesn't live-sync).
 */
export const MAX_REASSEMBLED_BYTES = 64 * 1024 * 1024;
/** Most bytes (and frames) waiting to be sent per channel. Past this the channel is closed (peer resyncs on reconnect). */
export const MAX_QUEUED_BYTES = MAX_REASSEMBLED_BYTES + 16 * 1024 * 1024;
export const MAX_QUEUED_FRAMES = 1 << 16;
/** Most messages being joined at once per connection. Oldest is dropped past this. */
export const MAX_PARTIALS = 8;
/** Stop sending while this much is buffered in the channel; resume on `bufferedamountlow`. */
export const HIGH_WATER = 1024 * 1024;
/** Retry interval while blocked, for channels that never fire `bufferedamountlow`. */
const PUMP_RETRY_MS = 50;

/** Frame size to use for a channel whose remote allows `maxMessageSize` bytes. */
export function frameLimit(maxMessageSize: number | null | undefined): number {
  const m = typeof maxMessageSize === "number" && Number.isFinite(maxMessageSize) && maxMessageSize >= MIN_PAYLOAD + CHUNK_HEADER_BYTES
    ? maxMessageSize
    : FALLBACK_MAX_MESSAGE;
  return Math.min(m, MAX_FRAME);
}

export function isChunkFrame(b: Uint8Array): boolean {
  return b.length >= CHUNK_HEADER_BYTES && b[0] === MAGIC[0] && b[1] === MAGIC[1] && b[2] === MAGIC[2] && b[3] === MAGIC[3];
}

/**
 * Frames to send for `data` with frames of at most `limit` bytes. A message that fits (and
 * isn't itself shaped like a frame) is returned as is, so small messages stay compatible.
 */
export function splitMessage(data: Uint8Array, id: number, limit: number): Uint8Array[] {
  if (data.length <= limit && !isChunkFrame(data)) return [data];
  const payload = limit - CHUNK_HEADER_BYTES;
  if (payload < MIN_PAYLOAD) throw new RangeError("frame limit too small");
  const count = Math.max(1, Math.ceil(data.length / payload));
  const frames: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const part = data.subarray(i * payload, Math.min(data.length, (i + 1) * payload));
    const f = new Uint8Array(CHUNK_HEADER_BYTES + part.length);
    f.set(MAGIC, 0);
    const v = new DataView(f.buffer);
    v.setUint32(4, id >>> 0);
    v.setUint32(8, i);
    v.setUint32(12, count);
    v.setUint32(16, data.length);
    f.set(part, CHUNK_HEADER_BYTES);
    frames.push(f);
  }
  return frames;
}

interface PartialMsg {
  count: number;
  total: number;
  parts: Map<number, Uint8Array>;
  received: number;
  bytes: number;
}

/** Joins frames back into messages. Frames may come in any order. */
export class Reassembler {
  /** Key: `${channel tag}:${message id}`, so channels sharing this budget never mix messages. */
  private partials = new Map<string, PartialMsg>();
  /** Bytes currently held across all partial messages. */
  heldBytes = 0;

  constructor(private readonly maxBytes = MAX_REASSEMBLED_BYTES, private readonly maxPartials = MAX_PARTIALS) {}

  get pending(): number {
    return this.partials.size;
  }

  /**
   * Takes one frame from channel `tag`. Returns the whole message once its last frame is in,
   * else null. Bad frames are ignored.
   */
  push(frame: Uint8Array, tag = 0): Uint8Array | null {
    if (!isChunkFrame(frame)) return null;
    const v = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const id = `${tag}:${v.getUint32(4)}`, index = v.getUint32(8), count = v.getUint32(12), total = v.getUint32(16);
    const part = frame.subarray(CHUNK_HEADER_BYTES);
    if (count < 1 || index >= count || total > this.maxBytes || count > Math.max(1, Math.ceil(total / MIN_PAYLOAD))) return null;
    // Only the last frame may be short (and empty only for an empty message).
    if (index < count - 1 ? part.length < MIN_PAYLOAD : part.length < Math.min(1, total)) return null;
    let p = this.partials.get(id);
    if (p && (p.count !== count || p.total !== total)) {
      this.drop(id);
      p = undefined;
    }
    if (!p) {
      while (this.partials.size >= this.maxPartials) {
        const oldest = this.partials.keys().next().value as string;
        this.drop(oldest);
      }
      p = { count, total, parts: new Map(), received: 0, bytes: 0 };
      this.partials.set(id, p);
    }
    if (p.parts.has(index)) return null; // duplicate
    if (p.bytes + part.length > total) {
      this.drop(id);
      return null;
    }
    // All partials together stay under maxBytes: drop the oldest others first.
    for (const other of this.partials.keys()) {
      if (this.heldBytes + part.length <= this.maxBytes) break;
      if (other !== id) this.drop(other);
    }
    p.parts.set(index, part.slice());
    p.received++;
    p.bytes += part.length;
    this.heldBytes += part.length;
    if (p.received < p.count) return null;
    this.drop(id);
    if (p.bytes !== total) return null;
    const out = new Uint8Array(total);
    let o = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.parts.get(i)!;
      out.set(x, o);
      o += x.length;
    }
    return out;
  }

  /** Forget partial messages (peer gone): all, or only channel `tag`'s. */
  clear(tag?: number): void {
    if (tag === undefined) {
      this.partials.clear();
      this.heldBytes = 0;
      return;
    }
    for (const k of [...this.partials.keys()]) if (k.startsWith(`${tag}:`)) this.drop(k);
  }

  private drop(id: string) {
    const p = this.partials.get(id);
    if (!p) return;
    this.heldBytes -= p.bytes;
    this.partials.delete(id);
  }
}

/** The parts of RTCDataChannel that simple-peer uses. */
export interface ChannelLike {
  readonly label: string;
  readonly readyState: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold?: number;
  binaryType: string;
  send(data: Uint8Array | ArrayBuffer | string | Blob): void;
  close(): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onbufferedamountlow: ((ev: unknown) => void) | null;
  onclosing?: ((ev: unknown) => void) | null;
}

type Handler = ((ev: never) => void) | null;
type EventName = "message" | "open" | "close" | "error" | "bufferedamountlow" | "closing";

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

/**
 * A data channel that splits big sends and joins big receives. Same surface simple-peer uses:
 * send/close, readyState, bufferedAmount, binaryType, label and the on* handlers.
 */
export class ChunkedChannel {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onopen: Handler = null;
  onclose: Handler = null;
  onerror: Handler = null;
  onbufferedamountlow: Handler = null;
  onclosing: Handler = null;
  private listeners = new Map<string, Set<(ev: unknown) => void>>();
  private queue: Uint8Array[] = [];
  private queuedBytes = 0;
  private nextId = 1;
  private static tags = 0;
  /** This channel's key in a shared Reassembler. */
  private readonly tag = ++ChunkedChannel.tags;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private binaryType_ = "arraybuffer";
  readonly reassembler: Reassembler;

  constructor(
    readonly channel: ChannelLike,
    private readonly maxMessageSize: () => number | null | undefined = () => null,
    reassembler?: Reassembler,
  ) {
    this.reassembler = reassembler ?? new Reassembler();
    channel.binaryType = "arraybuffer"; // frames must be read synchronously
    channel.onmessage = (ev) => this.onRaw(ev);
    channel.onopen = (ev) => this.emit("open", ev);
    channel.onclose = (ev) => {
      this.reset();
      this.emit("close", ev);
    };
    channel.onerror = (ev) => this.emit("error", ev);
    channel.onbufferedamountlow = (ev) => {
      this.pump();
      this.emit("bufferedamountlow", ev);
    };
    if ("onclosing" in channel) channel.onclosing = (ev) => this.emit("closing", ev);
  }

  get label() { return this.channel.label; }
  get readyState() { return this.channel.readyState; }
  /** Bytes in the channel plus frames still waiting here. */
  get bufferedAmount() { return this.channel.bufferedAmount + this.queuedBytes; }
  get bufferedAmountLowThreshold() { return this.channel.bufferedAmountLowThreshold; }
  set bufferedAmountLowThreshold(v) { if (typeof v === "number") this.channel.bufferedAmountLowThreshold = v; }
  get binaryType() { return this.binaryType_; }
  set binaryType(v: string) { this.binaryType_ = v; }

  send(data: Uint8Array | ArrayBuffer | string | Blob): void {
    const bytes = toBytes(data);
    if (!bytes || this.channel.readyState !== "open") {
      if (this.queue.length === 0) return this.channel.send(data); // native behaviour (and errors)
      if (!bytes) throw new TypeError("can't queue non-binary data");
      return; // channel closing: queue is about to be dropped
    }
    const frames = splitMessage(bytes, this.nextId, frameLimit(this.maxMessageSize()));
    if (frames.length > 1 || frames[0] !== bytes) this.nextId = (this.nextId + 1) >>> 0 || 1;
    if (frames.length === 1 && this.queue.length === 0 && this.channel.bufferedAmount < HIGH_WATER) {
      try {
        return this.channel.send(frames[0]!);
      } catch (e) {
        if (this.channel.readyState === "open") this.fail(); // too big for the peer after all: resync
        throw e;
      }
    }
    let size = 0;
    for (const f of frames) size += f.length;
    if (this.queuedBytes + size > MAX_QUEUED_BYTES || this.queue.length + frames.length > MAX_QUEUED_FRAMES) return this.fail(); // peer too slow (or asking for sync over and over)
    for (const f of frames) {
      this.queue.push(f);
      this.queuedBytes += f.length;
    }
    this.pump();
  }

  close(): void {
    this.reset();
    this.channel.close();
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    let s = this.listeners.get(type);
    if (!s) this.listeners.set(type, (s = new Set()));
    s.add(fn);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  /** Frames waiting to go out (for tests). */
  get queued(): number {
    return this.queue.length;
  }

  private pump = (): void => {
    if (this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    while (this.queue.length > 0) {
      if (this.channel.readyState !== "open") return this.dropQueue();
      if (this.channel.bufferedAmount >= HIGH_WATER) {
        this.retry = setTimeout(this.pump, PUMP_RETRY_MS);
        return;
      }
      const f = this.queue.shift()!;
      this.queuedBytes -= f.length;
      try {
        this.channel.send(f);
      } catch {
        return this.fail();
      }
    }
  };

  /**
   * A message can't go out whole. Dropping it quietly would leave the peer missing an update
   * (and every later one that depends on it), so close the channel: y-webrtc reconnects and
   * runs a full sync again.
   */
  private fail() {
    this.dropQueue();
    try {
      this.channel.close();
    } catch {
      // already closed
    }
  }

  private dropQueue() {
    this.queue = [];
    this.queuedBytes = 0;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }

  /** Peer gone: drop what is queued and what was half received. */
  private reset() {
    this.dropQueue();
    this.reassembler.clear(this.tag);
  }

  private onRaw(ev: { data: unknown }) {
    const bytes = toBytes(ev.data);
    if (!bytes || !isChunkFrame(bytes)) return this.emit("message", ev);
    const whole = this.reassembler.push(bytes, this.tag);
    if (whole) this.emit("message", { type: "message", data: whole.buffer });
  }

  private emit(type: EventName, ev: unknown) {
    const h = this[`on${type}`] as ((ev: unknown) => void) | null;
    if (h) h.call(this, ev);
    for (const fn of this.listeners.get(type) ?? []) fn.call(this, ev);
  }
}

export interface WrtcLike {
  RTCPeerConnection: new (config?: unknown) => unknown;
  RTCSessionDescription: unknown;
  RTCIceCandidate: unknown;
}

interface PcLike {
  createDataChannel(label: string, init?: unknown): ChannelLike;
  ondatachannel: ((ev: { channel: ChannelLike }) => void) | null;
  sctp?: { maxMessageSize?: number } | null;
}

/** The remote's max message size for `pc`, or null when unknown (not connected yet, or no `sctp`). */
function maxMessageSizeOf(pc: PcLike): number | null {
  try {
    const m = pc.sctp?.maxMessageSize;
    return typeof m === "number" ? m : null;
  } catch {
    return null;
  }
}

/**
 * simple-peer `wrtc` option whose data channels chunk big messages. `base` is the WebRTC
 * implementation to wrap (default: the browser's globals; Node: `require('@roamhq/wrtc')`).
 * Returns undefined when there is no WebRTC, so simple-peer reports that itself.
 */
export function chunkingWrtc(base?: WrtcLike | null): WrtcLike | undefined {
  const g = globalThis as unknown as Partial<WrtcLike>;
  const impl = base ?? (g.RTCPeerConnection ? { RTCPeerConnection: g.RTCPeerConnection, RTCSessionDescription: g.RTCSessionDescription, RTCIceCandidate: g.RTCIceCandidate } : undefined);
  if (!impl?.RTCPeerConnection) return undefined;
  const Base = impl.RTCPeerConnection;
  // A Proxy, not a subclass: browsers keep `ondatachannel` as a native accessor, @roamhq/wrtc as a
  // non-configurable own field, and both work through the proxy. Methods run on the real object.
  function ChunkingRTCPeerConnection(config?: unknown) {
    const pc = new Base(config) as PcLike & Record<PropertyKey, unknown>;
    let userOnDataChannel: PcLike["ondatachannel"] = null;
    const sizeOf = () => maxMessageSizeOf(pc);
    // One reassembly budget per connection, however many channels the remote opens.
    const reassembler = new Reassembler();
    return new Proxy(pc, {
      get(t, k) {
        if (k === "createDataChannel") return (label: string, init?: unknown) => {
          const ch = t.createDataChannel(label, init);
          return ch ? new ChunkedChannel(ch, sizeOf, reassembler) : ch;
        };
        if (k === "ondatachannel") return userOnDataChannel;
        const v = Reflect.get(t, k, t);
        return typeof v === "function" ? v.bind(t) : v;
      },
      set(t, k, v) {
        if (k === "ondatachannel") {
          userOnDataChannel = typeof v === "function" ? v : null;
          const h = userOnDataChannel;
          t.ondatachannel = h ? (ev) => h({ channel: (ev.channel ? new ChunkedChannel(ev.channel, sizeOf, reassembler) : ev.channel) as ChannelLike }) : null;
          return true;
        }
        return Reflect.set(t, k, v, t);
      },
    });
  }
  return {
    RTCPeerConnection: ChunkingRTCPeerConnection as unknown as WrtcLike["RTCPeerConnection"],
    RTCSessionDescription: impl.RTCSessionDescription,
    RTCIceCandidate: impl.RTCIceCandidate,
  };
}
