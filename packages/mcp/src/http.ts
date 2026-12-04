/**
 * Streamable HTTP entry point (remote connector for Claude, ChatGPT, Gemini, Cursor, VS Code...).
 * Serves both the 2026-07-28 stateless protocol and 2025-era clients (SDK legacy fallback).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createMcpHandler, verifyBearerToken, bearerAuthChallengeResponse, getOAuthProtectedResourceMetadataUrl, type OAuthTokenVerifier, type AuthInfo } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { buildServer } from './tools.js';
import { principalFrom } from './auth/verifier.js';
import { SCOPES } from './auth/principal.js';
import type { BoardService } from './session.js';

export interface HttpOptions {
  /** Public URL of the MCP endpoint, e.g. https://board.example.com/mcp. Also the token audience. */
  publicUrl: string;
  /** OAuth authorization server issuer (the Lil Boardz app). */
  issuer: string;
  verifier: OAuthTokenVerifier;
  service: BoardService;
  /** Extra allowed origins (scheme://host[:port]) for browser-based clients. Requests with any other Origin are refused. */
  allowedOrigins?: string[];
  port?: number;
  host?: string;
}

const SUPPORTED_SCOPES = Object.values(SCOPES);

export function createHttpServer(o: HttpOptions) {
  const resource = new URL(o.publicUrl);
  const mcpPath = resource.pathname.replace(/\/$/, '') || '/mcp';
  const prmUrl = getOAuthProtectedResourceMetadataUrl(resource);
  const prmPath = new URL(prmUrl).pathname;
  const allowedHosts = new Set([resource.hostname, 'localhost', '127.0.0.1', '[::1]']);
  const allowedOrigins = new Set([resource.origin, ...(o.allowedOrigins ?? []).map((x) => new URL(x).origin)]);

  const handler = createMcpHandler(({ authInfo }) => {
    if (!authInfo) throw new Error('unauthenticated request reached the MCP handler');
    return buildServer(o.service, principalFrom(authInfo));
  }, { onerror: (e) => process.stderr.write(`[openboard-mcp] ${e.message}\n`) });

  const node = toNodeHandler(handler);

  const prm = JSON.stringify({
    resource: resource.href,
    authorization_servers: [o.issuer],
    scopes_supported: SUPPORTED_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Lil Boardz',
  });

  const server = createServer(async (req: IncomingMessage & { auth?: AuthInfo }, res: ServerResponse) => {
    try {
      // DNS-rebinding protection
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (!allowedHosts.has(host)) return send(res, 421, { error: 'misdirected request' });
      const origin = req.headers.origin;
      if (origin) {
        let oo = '';
        try { oo = new URL(origin).origin; } catch { /* invalid */ }
        if (!allowedOrigins.has(oo)) return send(res, 403, { error: 'origin not allowed' });
      }
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('cache-control', 'no-store');

      if (req.method === 'GET' && (path === prmPath || path === '/.well-known/oauth-protected-resource')) {
        res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        return res.end(prm);
      }
      if (req.method === 'GET' && path === '/healthz') return send(res, 200, { ok: true });
      if (path !== mcpPath) return send(res, 404, { error: 'not found' });

      // Bearer auth (401 carries resource_metadata so clients can discover the authorization server)
      const authHeader = req.headers.authorization;
      let auth: AuthInfo;
      try {
        auth = await verifyBearerToken(authHeader, { verifier: o.verifier, resourceMetadataUrl: prmUrl, expectedResource: resource, requiredScopes: [SCOPES.read] });
      } catch (e) {
        const r = bearerAuthChallengeResponse(e, { resourceMetadataUrl: prmUrl, requiredScopes: [SCOPES.read] });
        res.writeHead(r.status, Object.fromEntries(r.headers));
        return res.end(await r.text());
      }
      req.auth = auth;
      await node(req, res);
    } catch (e) {
      process.stderr.write(`[openboard-mcp] http error: ${(e as Error)?.stack ?? e}\n`);
      if (!res.headersSent) send(res, 500, { error: 'internal error' });
      else res.end();
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 15_000;
  return {
    server,
    listen: () => new Promise<void>((r) => server.listen(o.port ?? 8787, o.host ?? '0.0.0.0', r)),
    close: async () => { await handler.close(); await o.service.close(); await new Promise<void>((r) => server.close(() => r())); },
  };
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
