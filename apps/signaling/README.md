# Signaling server

A small y-webrtc signaling server for Lil Boardz, run as a Cloudflare Worker at `wss://signal.lilboardz.com`. It helps browsers on the same board find each other. Board content never goes through it.

- Same protocol as y-webrtc 10.3.0's `bin/server.js`: `subscribe`, `unsubscribe`, `publish` (sent to every subscriber of the topic, `clients` = subscriber count), `ping` → `pong`. A plain GET returns `okay`.
- One global Durable Object with the WebSocket Hibernation API (SQLite class, works on the Workers Free plan). Each socket's topics live in its attachment, so they survive hibernation. lib0's `{"type":"ping"}` (every 15 s per socket) gets an automatic `{"type":"pong"}` without waking the object.
- Logic in `src/hub.ts` (tested with vitest), Cloudflare glue in `src/worker.ts`.

## What it sees

Your IP address (Cloudflare sees it to serve any request), the Origin header and a hashed room name. The connection details peers swap through it are encrypted with a key from the board link. The code logs nothing; Workers Logs and Logpush are off in `wrangler.toml`.

## Limits

- Text messages only, at most 64 KiB (UTF-8). Binary or bigger → socket closed (1003 / 1009).
- At most 100 topics per socket, 128 chars per topic. Extra topics are ignored.
- At most 5,000 open sockets (503 after that).
- Malformed JSON and unknown types are ignored.
- Origins: `ALLOWED_ORIGINS` in `wrangler.toml` (`https://lilboardz.com`, `http://localhost:*`, `http://127.0.0.1:*`). Other origins get 403. No Origin header (non-browser clients such as the MCP server) is allowed.

## Run locally

```sh
cd apps/signaling
timeout 1h wrangler dev --ip 127.0.0.1 --port 8787
# in another shell, from the repo root:
node apps/signaling/scripts/smoke.mjs ws://127.0.0.1:8787        # protocol + limits
node apps/signaling/scripts/two-peers.mjs ws://127.0.0.1:8787    # two real y-webrtc peers sync
```

`wrangler` is not a repo dependency: `npm i -g wrangler` (4.x).

## Deploy and undo

Needs a Cloudflare account with the `lilboardz.com` zone. `custom_domain = true` creates the `signal.lilboardz.com` DNS record and certificate.

```sh
cd apps/signaling
wrangler login
wrangler deploy
curl https://signal.lilboardz.com    # okay
```

Undo: `wrangler delete` (in `apps/signaling`) removes the Worker and its Durable Object. Then check in the dashboard (Workers & Pages → Domains) that `signal.lilboardz.com` is gone. The server keeps no stored data.

## Self-hosting

This server only accepts pages from lilboardz.com and localhost. If you host the app elsewhere, deploy your own copy: change `name`, `routes` and `ALLOWED_ORIGINS` in `wrangler.toml`, deploy, then build the app with `VITE_SIGNALING_URLS=wss://your-signal.example`.
