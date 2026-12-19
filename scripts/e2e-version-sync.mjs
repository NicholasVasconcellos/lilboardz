#!/usr/bin/env node
/**
 * Opt-in end-to-end check (issue #95): a version near MAX_VERSION_BYTES (1 MiB compressed)
 * syncs over REAL y-webrtc between two headless Chromium browsers, shows in the other
 * peer's history and opens. Not part of `npm test` / CI.
 *
 *   npm run e2e:version-sync
 *
 * Needs Playwright (not a repo dependency). Either have `playwright` resolvable from here, or:
 *   mkdir -p /tmp/pw && cd /tmp/pw && npm i playwright && npx playwright install chromium-headless-shell
 *   PLAYWRIGHT_PATH=/tmp/pw npm run e2e:version-sync
 *
 * What it runs (all local, nothing public):
 *   - y-webrtc's own signaling server (node_modules/y-webrtc/bin/server.js) behind a local TLS
 *     proxy with a throwaway self-signed cert, because the app only accepts wss:// signaling.
 *   - a test-only build into a temp dir with VITE_SIGNALING_URLS=wss://localhost:<port>,
 *     so the CSP of that build allows only that local server. The real build is untouched.
 *   - `vite preview` of that build, and two separate browser contexts (no shared
 *     BroadcastChannel/IndexedDB, so data can only move over WebRTC).
 *
 * Flow: A opens a 1-note board, B joins, A pastes the rest one note at a time (each update
 * ~20 KiB), A saves a named version (~0.95 MiB), B must list it in history and open it.
 * Then C joins late and must get the whole board (over 1 MiB) in its first sync.
 *
 * Env:
 *   E2E_CHANNEL=chrome  use installed Google Chrome instead of Playwright's Chromium. Only needed if
 *                       the macOS firewall blocks incoming UDP to Playwright's Chromium (peers never
 *                       connect); allowing it in the firewall works too.
 *   E2E_NOTES=n         total notes of 20k random chars (default: sized to ~0.95 MiB compressed).
 *   E2E_TIMEOUT_MS      per wait (default 120000).  E2E_DEBUG=1  y-webrtc logs.  E2E_KEEP=1  keep temp dir.
 *
 * Result (Dec 2026, Playwright Chromium 161, headless): PASS. Data channels cap one message at
 * 256 KiB, so big y-webrtc messages go in chunks (packages/schema/src/chunk.ts). Before chunking
 * the ~970 KiB version failed with "Trying to send message larger than max-message-size".
 */
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import net from "node:net";
import tls from "node:tls";
import { deflateSync, strToU8 } from "fflate";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "apps/web");
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MS ?? 120_000);
const MAX_VERSION_BYTES = 1024 * 1024; // packages/schema/src/versions.ts
const VERSION_NAME = "e2e big version";
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    const base = process.env.PLAYWRIGHT_PATH;
    if (!base) throw new Error("playwright not found. See the header of scripts/e2e-version-sync.mjs (PLAYWRIGHT_PATH).");
    const req = createRequire(join(resolve(base), "package.json"));
    return import(pathToFileURL(req.resolve("playwright")).href);
  }
}

const freePort = () =>
  new Promise((res, rej) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on("error", rej);
  });

const procs = [];
function run(cmd, args, opts) {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  procs.push(p);
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  p.output = () => out;
  return p;
}

async function waitHttp(url, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timeout waiting for ${url}`);
}

// --- board file: sticky notes of random text (deflate can't shrink it much) -----------------
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .";
function randomText(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = "";
  for (let i = 0; i < n; i++) s += ALPHA[b[i] & 63];
  return s;
}
function note(i) {
  return {
    id: `shape:e2e${String(i).padStart(5, "0")}`, typeName: "shape", type: "sticky", parentId: "page:main",
    index: `a${String(i).padStart(5, "0")}`, x: (i % 10) * 260, y: Math.floor(i / 10) * 260, rotation: 0, opacity: 1,
    isLocked: false, meta: {}, props: { w: 240, h: 240, color: "yellow", size: "s", align: "start", text: randomText(20_000) },
  };
}
/** Approximate the version payload (encodeContent deflates the canonical JSON of the records). */
const estimate = (records) => deflateSync(strToU8(JSON.stringify({ schemaVersion: 1, meta: {}, records }))).byteLength;
function makeBoard() {
  const records = [];
  const fixed = process.env.E2E_NOTES ? Number(process.env.E2E_NOTES) : null;
  if (fixed) for (let i = 0; i < fixed; i++) records.push(note(i));
  else while (estimate([...records, note(records.length)]) < 0.95 * MAX_VERSION_BYTES) records.push(note(records.length));
  return { records, est: estimate(records), raw: JSON.stringify(records).length };
}

// --- main ---------------------------------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), "ob-e2e-"));
let browser;
let tlsServer;
let exitCode = 1;
try {
  const pw = await loadPlaywright();
  const chromium = pw.chromium ?? pw.default?.chromium;

  // Signaling: y-webrtc server (ws) + TLS proxy (wss) with a self-signed localhost cert.
  const [sigPort, wssPort, appPort] = [await freePort(), await freePort(), await freePort()];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost",
    "-keyout", join(tmp, "key.pem"), "-out", join(tmp, "cert.pem")], { stdio: "ignore" });
  run(process.execPath, [join(ROOT, "node_modules/y-webrtc/bin/server.js")], { env: { ...process.env, PORT: String(sigPort) } });
  tlsServer = tls
    .createServer({ key: readFileSync(join(tmp, "key.pem")), cert: readFileSync(join(tmp, "cert.pem")) }, (s) => {
      const up = net.connect(sigPort, "127.0.0.1");
      s.pipe(up).pipe(s);
      s.on("error", () => up.destroy());
      up.on("error", () => s.destroy());
    })
    .listen(wssPort, "127.0.0.1");
  await waitHttp(`http://127.0.0.1:${sigPort}/`);
  log(`signaling ws://127.0.0.1:${sigPort} behind wss://localhost:${wssPort}`);

  // Test-only build: CSP + signaling point at the local server only.
  const dist = join(tmp, "dist");
  const env = { ...process.env, VITE_SIGNALING_URLS: `wss://localhost:${wssPort}` };
  const vite = join(ROOT, "node_modules/vite/bin/vite.js");
  execFileSync(process.execPath, [vite, "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], { cwd: WEB, env, stdio: "inherit" });
  const csp = readFileSync(join(dist, "app/index.html"), "utf8").match(/connect-src [^\n"]*?wss:\/\/[^\s;"&]+/)?.[0];
  log(`built test app (${csp})`);
  run(process.execPath, [vite, "preview", "--outDir", dist, "--port", String(appPort), "--strictPort", "--host", "127.0.0.1"], { cwd: WEB, env });
  const origin = `http://localhost:${appPort}`;
  await waitHttp(`http://127.0.0.1:${appPort}/app/`);

  const { records, est, raw } = makeBoard();
  const file = join(tmp, "big.openboard");
  // The file holds one note; the rest are pasted once B is connected (see below).
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, name: "e2e big board", records: records.slice(0, 1) }));
  log(`content: ${records.length} notes, ${(raw / 1024).toFixed(0)} KiB raw, version ≈ ${(est / 1024).toFixed(0)} KiB compressed (cap ${MAX_VERSION_BYTES / 1024} KiB)`);

  // Host candidates as plain IPs (no mDNS lookups). E2E_CHANNEL=chrome uses installed Google Chrome.
  const channel = process.env.E2E_CHANNEL || undefined;
  browser = await chromium.launch({ headless: true, channel, args: ["--ignore-certificate-errors", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
  log(`browser: ${channel ?? "playwright chromium"} ${browser.version()} (headless)`);
  const page = async (who) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript((debug) => {
      localStorage.setItem("ob:intro-seen", "1");
      if (debug) localStorage.setItem("log", "y-webrtc");
      // Diagnostics only: note peer connection states and data channel send failures.
      const rtc = (window.__e2eRtc = { pcs: [], sendErrors: [], maxSent: 0, maxMessageSize: null });
      const PC = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends PC {
        constructor(...a) {
          super(...a);
          const i = rtc.pcs.push("new") - 1;
          this.addEventListener("connectionstatechange", () => (rtc.pcs[i] = this.connectionState));
          this.addEventListener("datachannel", () => (rtc.maxMessageSize = this.sctp?.maxMessageSize ?? null));
          setTimeout(() => (rtc.maxMessageSize ??= this.sctp?.maxMessageSize ?? null), 3000);
        }
      };
      const send = RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send = function (d) {
        const n = d?.byteLength ?? d?.length ?? 0;
        try {
          send.call(this, d);
          rtc.maxSent = Math.max(rtc.maxSent, n);
        } catch (e) {
          rtc.sendErrors.push(`${n} bytes: ${e?.name}: ${e?.message}`);
          throw e;
        }
      };
    }, !!process.env.E2E_DEBUG);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => log(`${who} pageerror:`, e.message));
    p.on("console", (m) => (m.type() === "error" || process.env.E2E_DEBUG) && log(`${who} console:`, m.text().slice(0, 300)));
    return p;
  };
  const A = await page("A");
  const B = await page("B");
  const rtcReport = async () => {
    const parts = [];
    for (const [who, p] of [["A", A], ["B", B]]) parts.push(`${who}: ${JSON.stringify(await p.evaluate(() => window.__e2eRtc).catch(() => null))}`);
    return `RTC ${parts.join("; ")}`;
  };
  const opts = { timeout: TIMEOUT };

  // A: open a board, then load the big file (the app moves to a fresh board id).
  await A.goto(`${origin}/app/`);
  await A.waitForFunction(() => /^#[A-Za-z0-9]{22}$/.test(location.hash), null, opts);
  const firstId = await A.evaluate(() => location.hash);
  await A.locator('input[type="file"]').setInputFiles(file);
  await A.waitForFunction((h) => location.hash !== h && /^#[A-Za-z0-9]{22}$/.test(location.hash), firstId, opts);
  const boardId = (await A.evaluate(() => location.hash)).slice(1);
  await A.waitForTimeout(1500);
  log(`A opened a 1-note board`);

  // B joins the same board.
  const tJoin = Date.now();
  await B.goto(`${origin}/app/#${boardId}`);
  await B.locator('[aria-label="Main menu"]').waitFor(opts);
  const menuItem = async (p, label) => {
    await p.locator('[aria-label="Main menu"]').click();
    await p.getByRole("menuitem", { name: "Board", exact: true }).click();
    await p.getByRole("menuitem", { name: label }).click();
  };

  // B gets the board over WebRTC (the board name is doc data, like the records).
  try {
    await B.waitForFunction(() => document.getElementById("ob-board-name")?.value === "e2e big board", null, opts);
  } catch {
    throw new Error(
      `B never got the board. ${await rtcReport()}. If every peer connection "failed": the browser can't take ` +
        `incoming UDP (macOS firewall blocks unsigned browser builds); try E2E_CHANNEL=chrome.`,
    );
  }
  log(`A and B connected; B got the board over WebRTC ${Date.now() - tJoin} ms after opening it`);

  // A grows the board live, one note per paste (~20 KiB per doc update). A late joiner (C, below)
  // gets the whole board in one sync message instead, which needs chunking past 256 KiB.
  const tGrow = Date.now();
  await A.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  for (const r of records.slice(1)) {
    const html = `<div data-open-board="${encodeURIComponent(JSON.stringify({ type: "open-board/clipboard", schemaVersion: 1, records: [r] }))}">x</div>`;
    await A.evaluate((h) => {
      const dt = new DataTransfer();
      dt.setData("text/html", h);
      dt.setData("text/plain", "x");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, html);
  }
  await A.waitForTimeout(2000);
  const growErr = await A.evaluate(() => window.__e2eRtc.sendErrors.length);
  if (growErr) throw new Error(`A could not send pasted notes. ${await rtcReport()}`);
  log(`A pasted ${records.length - 1} notes in ${Date.now() - tGrow} ms, all sent`);

  // A: save a named version.
  await menuItem(A, /Name current version/);
  await A.getByLabel("Version name").fill(VERSION_NAME);
  const tSave = Date.now();
  await A.getByRole("button", { name: "Save", exact: true }).click();
  const saved = await Promise.race([
    A.locator(".ob-toast", { hasText: "Saved version" }).waitFor(opts).then(() => true),
    A.locator("#ob-ver-name-error").waitFor(opts).then(async () => {
      throw new Error(`A could not save: ${await A.locator("#ob-ver-name-error").textContent()}`);
    }),
  ]);
  log(`A saved version (${saved ? "ok" : "?"}) in ${Date.now() - tSave} ms; B joined ${((tSave - tJoin) / 1000).toFixed(1)} s ago`);

  // B: the version shows in history and opens.
  await menuItem(B, /^Version history$/);
  const row = B.locator(".ob-ver-main", { hasText: VERSION_NAME });
  try {
    await row.waitFor(opts);
  } catch {
    throw new Error(`B never saw the version. ${await rtcReport()}`);
  }
  log(`B sees version in history ${Date.now() - tSave} ms after save`);
  const tOpen = Date.now();
  await row.click();
  const banner = B.locator('[aria-label="Version preview"]', { hasText: VERSION_NAME });
  const bad = B.locator(".ob-toast", { hasText: "can't be opened" });
  await Promise.race([
    banner.waitFor(opts),
    bad.waitFor(opts).then(() => {
      throw new Error("B: version can't be opened");
    }),
  ]);
  await B.waitForTimeout(500);
  if (await bad.isVisible()) throw new Error("B: version can't be opened");
  log(`B opened version in ${Date.now() - tOpen} ms`);

  // C joins late: the whole board (notes + version, over 1 MiB) arrives in its first sync.
  const C = await page("C");
  const tLate = Date.now();
  await C.goto(`${origin}/app/#${boardId}`);
  await C.locator('[aria-label="Main menu"]').waitFor(opts);
  await menuItem(C, /^Version history$/);
  try {
    await C.locator(".ob-ver-main", { hasText: VERSION_NAME }).waitFor(opts);
  } catch {
    throw new Error(`late joiner C never got the board. ${await rtcReport()}; C: ${JSON.stringify(await C.evaluate(() => window.__e2eRtc).catch(() => null))}`);
  }
  log(`late joiner C got the whole board and sees the version ${Date.now() - tLate} ms after opening it`);
  log(await rtcReport());
  log("PASS");
  exitCode = 0;
} catch (e) {
  log("FAIL:", e instanceof Error ? e.message : e);
} finally {
  await browser?.close().catch(() => {});
  tlsServer?.close();
  for (const p of procs) p.kill();
  if (process.env.E2E_KEEP) log(`kept ${tmp}`);
  else rmSync(tmp, { recursive: true, force: true });
  process.exit(exitCode);
}
