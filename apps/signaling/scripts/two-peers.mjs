#!/usr/bin/env node
/**
 * Opt-in check: two real y-webrtc peers (separate Node processes, @roamhq/wrtc) find each other
 * through a running signaling server and sync a Y.Doc. Not part of `npm test`.
 *   cd apps/signaling && timeout 1h wrangler dev --ip 127.0.0.1 --port 8787
 *   node apps/signaling/scripts/two-peers.mjs ws://127.0.0.1:8787
 * Room name and password are shaped like the app's roomOptions ("ob1-" + 64-hex hash, 22-char board id as password).
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const [url = "ws://127.0.0.1:8787", role, room, password] = process.argv.slice(2);

if (role) {
  // Child: one peer. Writes its own key, exits 0 once it sees the other peer's key.
  const require = createRequire(import.meta.url);
  const Y = await import("yjs");
  const { WebrtcProvider } = await import("y-webrtc");
  const doc = new Y.Doc();
  const map = doc.getMap("records");
  const other = role === "a" ? "b" : "a";
  const provider = new WebrtcProvider(room, doc, { password, signaling: [url], peerOpts: { wrtc: require("@roamhq/wrtc") } });
  map.set(role, `hello from ${role}`);
  const done = () => {
    if (map.get(other) === `hello from ${other}`) {
      console.log(`${role}: got ${JSON.stringify(map.toJSON())}`);
      setTimeout(() => {
        provider.destroy();
        process.exit(0);
      }, 1500); // let the other side finish too
    }
  };
  doc.on("update", done);
  done();
  setTimeout(() => {
    console.log(`${role}: timed out, have ${JSON.stringify(map.toJSON())}`);
    process.exit(1);
  }, 30000);
} else {
  const boardId = randomBytes(16).toString("base64").replace(/[^A-Za-z0-9]/g, "").padEnd(22, "x").slice(0, 22);
  const roomName = "ob1-" + createHash("sha256").update(`open-board:room:v1:${boardId}`).digest("hex");
  const self = fileURLToPath(import.meta.url);
  const run = (r) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [self, url, r, roomName, boardId], { stdio: ["ignore", "inherit", "inherit"] });
      p.on("exit", (code) => resolve(code));
    });
  // Start b a moment later: two peers joining in the same millisecond both send offers, and
  // y-webrtc 10.3 can stall on that glare (same with its own server.js). Real users don't.
  const codes = await Promise.all([run("a"), new Promise((r) => setTimeout(r, 1500)).then(() => run("b"))]);
  const ok = codes.every((c) => c === 0);
  console.log(ok ? "PASS two y-webrtc peers synced through the signaling server" : `FAIL exit codes ${codes}`);
  process.exit(ok ? 0 : 1);
}
