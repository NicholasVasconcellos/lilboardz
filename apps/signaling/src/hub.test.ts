import { describe, expect, it } from "vitest";
import { CLOSE_TOO_BIG, CLOSE_UNSUPPORTED, Hub, LIMITS, PONG, originAllowed } from "./hub";

interface Sock {
  id: string;
  got: unknown[];
  closed?: [number, string];
  saved?: string[];
}

function setup() {
  const hub = new Hub<Sock>({
    send: (ws, text) => {
      if (ws.closed) throw new Error("closed");
      ws.got.push(JSON.parse(text));
    },
    close: (ws, code, reason) => {
      ws.closed = [code, reason];
    },
    save: (ws, topics) => {
      ws.saved = topics;
    },
  });
  const sock = (id: string): Sock => {
    const s: Sock = { id, got: [] };
    hub.add(s);
    return s;
  };
  const send = (s: Sock, m: unknown) => hub.message(s, typeof m === "string" ? m : JSON.stringify(m));
  return { hub, sock, send };
}

const T = "ob1-" + "a".repeat(64);
const U = "obe1-" + "b".repeat(64);

describe("hub", () => {
  it("fans publish out to every subscriber, sender included, with clients count", () => {
    const { sock, send } = setup();
    const a = sock("a"), b = sock("b"), c = sock("c");
    send(a, { type: "subscribe", topics: [T] });
    send(b, { type: "subscribe", topics: [T] });
    send(c, { type: "subscribe", topics: [U] });
    send(a, { type: "publish", topic: T, data: "x" });
    const want = { type: "publish", topic: T, data: "x", clients: 2 };
    expect(a.got).toEqual([want]);
    expect(b.got).toEqual([want]);
    expect(c.got).toEqual([]);
    expect(a.saved).toEqual([T]);
  });

  it("lets a non-subscriber publish (like y-webrtc's server)", () => {
    const { sock, send } = setup();
    const a = sock("a"), b = sock("b");
    send(a, { type: "subscribe", topics: [T] });
    send(b, { type: "publish", topic: T, data: 1 });
    expect(a.got).toEqual([{ type: "publish", topic: T, data: 1, clients: 1 }]);
    expect(b.got).toEqual([]);
  });

  it("unsubscribe stops delivery and saves the new list", () => {
    const { hub, sock, send } = setup();
    const a = sock("a"), b = sock("b");
    send(a, { type: "subscribe", topics: [T, U] });
    send(b, { type: "subscribe", topics: [T] });
    send(a, { type: "unsubscribe", topics: [T] });
    expect(a.saved).toEqual([U]);
    send(b, { type: "publish", topic: T });
    expect(a.got).toEqual([]);
    expect(b.got).toEqual([{ type: "publish", topic: T, clients: 1 }]);
    expect(hub.count(T)).toBe(1);
  });

  it("remove cleans up every topic", () => {
    const { hub, sock, send } = setup();
    const a = sock("a");
    send(a, { type: "subscribe", topics: [T, U] });
    hub.remove(a);
    expect(hub.topicCount).toBe(0);
  });

  it("answers ping with pong", () => {
    const { sock, send } = setup();
    const a = sock("a");
    send(a, '{ "type": "ping" }');
    expect(a.got).toEqual([JSON.parse(PONG)]);
  });

  it("ignores malformed JSON and unknown or bad messages", () => {
    const { hub, sock, send } = setup();
    const a = sock("a");
    for (const m of ["{nope", "null", "[1]", "42", '"s"', { type: "x" }, { type: "subscribe", topics: "t" }, { type: "publish" }]) send(a, m);
    send(a, { type: "subscribe", topics: [1, "", "x".repeat(LIMITS.maxTopicLength + 1), null] });
    expect(a.got).toEqual([]);
    expect(a.closed).toBeUndefined();
    expect(hub.topicCount).toBe(0);
  });

  it("closes on binary and on oversize messages", () => {
    const { hub, sock, send } = setup();
    const a = sock("a"), b = sock("b");
    send(a, { type: "subscribe", topics: [T] });
    hub.message(a, new ArrayBuffer(4));
    expect(a.closed?.[0]).toBe(CLOSE_UNSUPPORTED);
    expect(hub.count(T)).toBe(0);
    send(b, { type: "publish", topic: T, pad: "x".repeat(LIMITS.maxMessageBytes) });
    expect(b.closed?.[0]).toBe(CLOSE_TOO_BIG);
  });

  it("counts UTF-8 bytes for the size limit", () => {
    const { sock, send } = setup();
    const a = sock("a"), b = sock("b");
    // ~24k chars of 3-byte text: under the limit in chars, over it in bytes.
    send(a, { type: "publish", topic: T, pad: "€".repeat(24 * 1024) });
    expect(a.closed?.[0]).toBe(CLOSE_TOO_BIG);
    send(b, { type: "publish", topic: T, pad: "x".repeat(60 * 1024) });
    expect(b.closed).toBeUndefined();
  });

  it("caps topics per socket", () => {
    const { hub, sock, send } = setup();
    const a = sock("a");
    const many = Array.from({ length: LIMITS.maxTopicsPerSocket + 20 }, (_, i) => i.toString(16).padStart(64, "0"));
    send(a, { type: "subscribe", topics: many });
    expect(hub.topicCount).toBe(LIMITS.maxTopicsPerSocket);
    expect(a.saved).toHaveLength(LIMITS.maxTopicsPerSocket);
    // The saved list fits the 16 KiB attachment limit.
    expect(JSON.stringify({ t: a.saved }).length).toBeLessThan(16 * 1024);
    const long = Array.from({ length: LIMITS.maxTopicsPerSocket }, (_, i) => i.toString(16).padStart(LIMITS.maxTopicLength, "0"));
    expect(JSON.stringify({ t: long }).length).toBeLessThan(16 * 1024);
  });

  it("rebuilds from saved topics after hibernation", () => {
    const first = setup();
    const a = first.sock("a"), b = first.sock("b");
    first.send(a, { type: "subscribe", topics: [T] });
    first.send(b, { type: "subscribe", topics: [T, U] });
    // Fresh hub (object woke up), same sockets with their saved attachments.
    const { hub, send } = setup();
    hub.add(a, a.saved);
    hub.add(b, b.saved);
    hub.add({ id: "junk", got: [] }, "not-an-array");
    a.got = [];
    b.got = [];
    send(a, { type: "publish", topic: T, n: 1 });
    expect(b.got).toEqual([{ type: "publish", topic: T, n: 1, clients: 2 }]);
    expect(hub.count(U)).toBe(1);
  });

  it("drops a receiver whose send fails, others still get it", () => {
    const { hub, sock, send } = setup();
    const a = sock("a"), b = sock("b");
    send(a, { type: "subscribe", topics: [T] });
    send(b, { type: "subscribe", topics: [T] });
    b.closed = [1006, ""];
    send(a, { type: "publish", topic: T });
    expect(a.got).toHaveLength(1);
    expect(hub.count(T)).toBe(1);
  });
});

describe("originAllowed", () => {
  const list = "https://lilboardz.com,http://localhost:*,http://127.0.0.1:*";
  it("allows the site, localhost on any port and no Origin", () => {
    for (const o of ["https://lilboardz.com", "http://localhost:5173", "http://localhost", "http://127.0.0.1:4173"]) expect(originAllowed(o, list)).toBe(true);
    expect(originAllowed(null, list)).toBe(true);
  });
  it("blocks everything else", () => {
    for (const o of [
      "https://evil.example",
      "http://lilboardz.com",
      "https://lilboardz.com.evil.example",
      "https://www.lilboardz.com",
      "http://localhost.evil.example",
      "http://localhost:5173.evil.example",
      "https://localhost:5173",
      "null",
      "",
    ]) expect(originAllowed(o, list)).toBe(false);
    expect(originAllowed("https://lilboardz.com", "")).toBe(false);
  });
});
