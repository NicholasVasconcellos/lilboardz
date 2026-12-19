#!/usr/bin/env node
/**
 * Opt-in protocol check against a running signaling server (not part of `npm test`).
 *   cd apps/signaling && timeout 1h wrangler dev --ip 127.0.0.1 --port 8787
 *   node apps/signaling/scripts/smoke.mjs ws://127.0.0.1:8787
 * Uses `ws` from the repo's node_modules (installed with y-webrtc).
 */
import WebSocket from "ws";

const url = process.argv[2] ?? "ws://127.0.0.1:8787";
const http = url.replace(/^ws/, "http");
const T = "a".repeat(64);
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) failed++;
};

function open(headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.got = [];
    ws.on("message", (d, binary) => ws.got.push(binary ? "<binary>" : JSON.parse(d.toString())));
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_req, res) => reject(Object.assign(new Error("http " + res.statusCode), { status: res.statusCode })));
    ws.once("error", reject);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const closed = (ws) => new Promise((r) => (ws.readyState === WebSocket.CLOSED ? r({ code: -1 }) : ws.once("close", (code, reason) => r({ code, reason: reason.toString() }))));

// Plain GET
const res = await fetch(http + "/");
check("plain GET -> 200 okay", res.status === 200 && (await res.text()) === "okay");

// Fan-out with clients count, sender included
const a = await open({ Origin: "http://localhost:5173" });
const b = await open(); // no Origin (like the MCP server in Node)
const c = await open({ Origin: "https://lilboardz.com" });
a.send(JSON.stringify({ type: "subscribe", topics: [T] }));
b.send(JSON.stringify({ type: "subscribe", topics: [T] }));
c.send(JSON.stringify({ type: "subscribe", topics: ["b".repeat(64)] }));
await wait(200);
a.send(JSON.stringify({ type: "publish", topic: T, data: "hi" }));
await wait(300);
const want = JSON.stringify({ type: "publish", topic: T, data: "hi", clients: 2 });
check("publish reaches sender", JSON.stringify(a.got) === `[${want}]`, JSON.stringify(a.got));
check("publish reaches other subscriber", JSON.stringify(b.got) === `[${want}]`, JSON.stringify(b.got));
check("other topic gets nothing", c.got.length === 0);

// Ping/pong: exact lib0 string (runtime auto-response) and a variant (handled by the object)
a.got = [];
a.send('{"type":"ping"}');
a.send('{ "type": "ping" }');
await wait(300);
check("ping -> pong (both forms)", a.got.length === 2 && a.got.every((m) => m.type === "pong"), JSON.stringify(a.got));

// Unsubscribe
a.got = [];
b.got = [];
b.send(JSON.stringify({ type: "unsubscribe", topics: [T] }));
await wait(200);
a.send(JSON.stringify({ type: "publish", topic: T, n: 1 }));
await wait(300);
check("unsubscribed socket gets nothing", b.got.length === 0);
check("clients count drops to 1", a.got[0]?.clients === 1, JSON.stringify(a.got));

// Close cleanup: c joins T, closes; a publishes and sees clients=1
c.send(JSON.stringify({ type: "subscribe", topics: [T] }));
await wait(200);
a.got = [];
a.send(JSON.stringify({ type: "publish", topic: T, n: 2 }));
await wait(300);
check("clients counts new subscriber", a.got[0]?.clients === 2, JSON.stringify(a.got));
c.close();
await closed(c);
await wait(300);
a.got = [];
a.send(JSON.stringify({ type: "publish", topic: T, n: 3 }));
await wait(300);
check("closed socket removed from topic", a.got[0]?.clients === 1, JSON.stringify(a.got));

// Malformed JSON ignored, socket stays open
a.send("{not json");
a.send("[1,2]");
await wait(200);
check("malformed JSON ignored", a.readyState === WebSocket.OPEN);

// Bad origin -> 403
let status = 0;
try {
  (await open({ Origin: "https://evil.example" })).close();
} catch (e) {
  status = e.status;
}
check("bad origin -> 403", status === 403, String(status));

// Oversize -> closed 1009
const big = await open();
big.send(JSON.stringify({ type: "publish", topic: T, pad: "x".repeat(70 * 1024) }));
const bigClose = await closed(big);
check("oversize message closes socket (1009)", bigClose.code === 1009, JSON.stringify(bigClose));

// Binary -> closed 1003
const bin = await open();
bin.send(Buffer.from([1, 2, 3]));
const binClose = await closed(bin);
check("binary message closes socket (1003)", binClose.code === 1003, JSON.stringify(binClose));

// Optional: idle long enough for the object to hibernate, then check routing still works.
const idle = Number(process.env.IDLE_MS ?? 0);
if (idle > 0) {
  console.log(`idling ${idle} ms (pinging every 15 s like lib0)...`);
  const ping = setInterval(() => a.send('{"type":"ping"}'), 15000);
  await wait(idle);
  clearInterval(ping);
  b.send(JSON.stringify({ type: "subscribe", topics: [T] }));
  await wait(300);
  a.got = [];
  b.got = [];
  a.send(JSON.stringify({ type: "publish", topic: T, n: 4 }));
  await wait(500);
  check("after idle: fan-out still works", a.got.some((m) => m.clients === 2) && b.got.some((m) => m.n === 4), JSON.stringify(a.got));
}

for (const ws of [a, b]) ws.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
