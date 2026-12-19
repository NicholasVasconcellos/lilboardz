/**
 * Lil Boardz signaling server: a Cloudflare Worker plus one global Durable Object that relays
 * y-webrtc signaling (see hub.ts for the protocol). Uses the WebSocket Hibernation API, so idle
 * sockets cost nothing and lib0's `{"type":"ping"}` is answered without waking the object.
 *
 * Privacy: this code logs nothing (no IPs, topics or messages).
 */
import { DurableObject } from "cloudflare:workers";
import { Hub, LIMITS, PING, PONG, originAllowed } from "./hub";

export interface Env {
  SIGNAL: DurableObjectNamespace;
  /** Comma-separated; ":*" = any port. Set in wrangler.toml [vars]. */
  ALLOWED_ORIGINS: string;
}

interface Attachment {
  t: string[];
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("okay", { headers: { "Content-Type": "text/plain" } });
    }
    if (!originAllowed(request.headers.get("Origin"), env.ALLOWED_ORIGINS ?? "")) {
      return new Response("forbidden origin", { status: 403 });
    }
    return env.SIGNAL.getByName("global").fetch(request);
  },
};

export class SignalingRoom extends DurableObject<Env> {
  private readonly hub: Hub<WebSocket>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.hub = new Hub<WebSocket>({
      send: (ws, text) => ws.send(text),
      close: (ws, code, reason) => ws.close(code, reason),
      save: (ws, topics) => ws.serializeAttachment({ t: topics } satisfies Attachment),
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // After hibernation the object starts fresh: rebuild topics from each socket's attachment.
    for (const ws of ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Partial<Attachment> | null;
      this.hub.add(ws, a?.t);
    }
  }

  async fetch(_request: Request): Promise<Response> {
    if (this.ctx.getWebSockets().length >= LIMITS.maxSockets) {
      return new Response("server full", { status: 503 });
    }
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ t: [] } satisfies Attachment);
    this.hub.add(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.hub.message(ws, message);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.hub.remove(ws);
    // Compat date >= 2026-04-07 auto-replies to Close frames; this is a harmless fallback.
    try {
      ws.close(code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000, reason);
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.hub.remove(ws);
  }
}
