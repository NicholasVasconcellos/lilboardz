/**
 * Topic pub/sub for y-webrtc signaling. Wire-compatible with y-webrtc 10.3.0 `bin/server.js`:
 *   {type:"subscribe", topics:[...]}   join topics
 *   {type:"unsubscribe", topics:[...]} leave topics
 *   {type:"publish", topic, ...}       send to every subscriber of the topic (sender too), with `clients` = subscriber count
 *   {type:"ping"}                      reply {type:"pong"}
 *
 * No Cloudflare APIs here, so it runs in plain vitest. The Durable Object (worker.ts) passes in
 * how to send, close and save a socket's topics (the save survives hibernation).
 * Nothing here logs: not topics, not messages.
 */

export const LIMITS = {
  /** y-webrtc signaling messages are a few KiB (an encrypted SDP offer is the biggest). */
  maxMessageBytes: 64 * 1024,
  /** Topics one socket may hold. Our room names are ~69 chars ("ob1-"/"obe1-" + 64-hex SHA-256); 100 of the longest allowed fit the 16 KiB attachment. */
  maxTopicsPerSocket: 100,
  maxTopicLength: 128,
  /** Open sockets for the whole server (Cloudflare allows 32,768 per Durable Object). */
  maxSockets: 5000,
} as const;

/** WebSocket close codes we use. */
export const CLOSE_UNSUPPORTED = 1003;
export const CLOSE_TOO_BIG = 1009;

/** The exact string lib0/websocket sends every 15 s: JSON.stringify({ type: "ping" }). */
export const PING = '{"type":"ping"}';
export const PONG = '{"type":"pong"}';

export interface HubIO<S> {
  send(ws: S, text: string): void;
  close(ws: S, code: number, reason: string): void;
  /** Store this socket's topics (Durable Object: socket attachment). */
  save(ws: S, topics: string[]): void;
}

const utf8 = new TextEncoder();

/** UTF-8 size of a string, without encoding it when it is clearly small or clearly too big. */
function byteLength(s: string): number {
  if (s.length * 3 <= LIMITS.maxMessageBytes) return s.length * 3;
  if (s.length > LIMITS.maxMessageBytes) return s.length;
  return utf8.encode(s).length;
}

const validTopic = (t: unknown): t is string =>
  typeof t === "string" && t.length > 0 && t.length <= LIMITS.maxTopicLength;

export class Hub<S> {
  private readonly topics = new Map<string, Set<S>>();
  private readonly subs = new Map<S, Set<string>>();

  constructor(private readonly io: HubIO<S>) {}

  /** Register a socket; `saved` = its topics from before hibernation. Bad or extra entries are dropped. */
  add(ws: S, saved: unknown = []): void {
    const mine = new Set<string>();
    this.subs.set(ws, mine);
    if (!Array.isArray(saved)) return;
    for (const t of saved) {
      if (mine.size >= LIMITS.maxTopicsPerSocket) break;
      if (validTopic(t)) this.join(ws, mine, t);
    }
  }

  /** Forget a socket (closed or errored). */
  remove(ws: S): void {
    const mine = this.subs.get(ws);
    if (!mine) return;
    for (const t of mine) this.leave(ws, t);
    this.subs.delete(ws);
  }

  /** Handle one incoming WebSocket message. */
  message(ws: S, raw: string | ArrayBuffer): void {
    if (typeof raw !== "string") return this.kick(ws, CLOSE_UNSUPPORTED, "text only");
    if (byteLength(raw) > LIMITS.maxMessageBytes) return this.kick(ws, CLOSE_TOO_BIG, "message too big");
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return; // malformed JSON: ignore, like a missing type
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;
    const m = msg as Record<string, unknown>;
    let mine = this.subs.get(ws);
    if (!mine) {
      this.add(ws);
      mine = this.subs.get(ws)!;
    }
    switch (m.type) {
      case "subscribe": {
        if (!Array.isArray(m.topics)) return;
        let changed = false;
        for (const t of m.topics) {
          if (mine.size >= LIMITS.maxTopicsPerSocket) break;
          if (validTopic(t) && !mine.has(t)) {
            this.join(ws, mine, t);
            changed = true;
          }
        }
        if (changed) this.io.save(ws, [...mine]);
        return;
      }
      case "unsubscribe": {
        if (!Array.isArray(m.topics)) return;
        let changed = false;
        for (const t of m.topics) {
          if (typeof t === "string" && mine.has(t)) {
            mine.delete(t);
            this.leave(ws, t);
            changed = true;
          }
        }
        if (changed) this.io.save(ws, [...mine]);
        return;
      }
      case "publish": {
        if (!validTopic(m.topic)) return;
        const receivers = this.topics.get(m.topic);
        if (!receivers) return;
        m.clients = receivers.size;
        const out = JSON.stringify(m);
        for (const r of [...receivers]) {
          try {
            this.io.send(r, out);
          } catch {
            this.kick(r, 1011, "send failed");
          }
        }
        return;
      }
      case "ping":
        // Exact PING strings are answered by the runtime without waking us; this catches the rest.
        this.io.send(ws, PONG);
        return;
    }
  }

  /** Subscriber count for a topic (tests). */
  count(topic: string): number {
    return this.topics.get(topic)?.size ?? 0;
  }

  /** Number of topics with subscribers (tests). */
  get topicCount(): number {
    return this.topics.size;
  }

  private join(ws: S, mine: Set<string>, t: string): void {
    mine.add(t);
    let set = this.topics.get(t);
    if (!set) this.topics.set(t, (set = new Set()));
    set.add(ws);
  }

  private leave(ws: S, t: string): void {
    const set = this.topics.get(t);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) this.topics.delete(t);
  }

  private kick(ws: S, code: number, reason: string): void {
    this.remove(ws);
    try {
      this.io.close(ws, code, reason);
    } catch {
      // already closed
    }
  }
}

/**
 * Origin allow-list, from a comma-separated list like
 * "https://lilboardz.com,http://localhost:*". A trailing ":*" means any port (or none).
 * No Origin header (a non-browser client such as the MCP server) is allowed: the list only
 * stops other websites from using this server from their pages.
 */
export function originAllowed(origin: string | null, list: string): boolean {
  if (origin === null) return true;
  for (const raw of list.split(",")) {
    const entry = raw.trim();
    if (!entry) continue;
    if (entry.endsWith(":*")) {
      const base = entry.slice(0, -2);
      if (origin === base) return true;
      if (origin.startsWith(base + ":") && /^\d{1,5}$/.test(origin.slice(base.length + 1))) return true;
    } else if (origin === entry) {
      return true;
    }
  }
  return false;
}
