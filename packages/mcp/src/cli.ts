#!/usr/bin/env node
/**
 * openboard-mcp link    Local stdio server for the hosted app (peer-to-peer boards). The board link is the key.
 * openboard-mcp http    Remote MCP server for self-hosters with a sync server (OAuth). Needs the env vars below.
 * openboard-mcp stdio   Local stdio server for self-hosters (same env + OPENBOARD_TOKEN).
 * openboard-mcp demo    stdio server with an in-memory demo board. No auth, no network. For trying it out.
 */
import { SignJWT } from 'jose';
import { BoardService } from './session.js';
import { createHttpServer } from './http.js';
import { startStdio } from './stdio.js';
import { createVerifier } from './auth/verifier.js';
import { HocuspocusBackend } from './board/hocuspocus.js';
import { MemoryBackend } from './board/backend.js';
import { SCOPES } from './auth/principal.js';
import { WebrtcBackend, parseSignalingUrls } from './board/webrtc.js';

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') { process.stderr.write(`missing env ${name}\n`); process.exit(2); }
  return v;
}

let backend_: HocuspocusBackend | undefined;
function prodBackend() {
  backend_ ??= new HocuspocusBackend({
    appUrl: env('OPENBOARD_APP_URL'),
    syncUrl: env('OPENBOARD_SYNC_URL'),
    serviceSecret: env('OPENBOARD_SERVICE_SECRET'),
  });
  return backend_;
}
function prodService() {
  return new BoardService({
    backend: prodBackend(),
    undoDir: process.env.OPENBOARD_MCP_UNDO_DIR,
    packs: process.env.OPENBOARD_PACKS || undefined,
    libraryDir: process.env.OPENBOARD_MCP_LIBRARY_DIR,
    callsPerMinute: Number(process.env.OPENBOARD_MCP_CALLS_PER_MIN ?? 120),
    scriptsPerMinute: Number(process.env.OPENBOARD_MCP_SCRIPTS_PER_MIN ?? 20),
    agentName: process.env.OPENBOARD_AI_NAME,
    appUrl: process.env.OPENBOARD_APP_URL,
  });
}
function verifier() {
  return createVerifier({
    issuer: env('OPENBOARD_ISSUER'),
    audience: env('OPENBOARD_MCP_URL'),
    jwksUrl: process.env.OPENBOARD_JWKS_URL,
    hs256Secret: process.env.OPENBOARD_DEV_JWT_SECRET,
    allowDevSecret: process.env.NODE_ENV === 'development',
    // Personal access tokens can be revoked in the app; ask it (cached briefly).
    isRevoked: (jti) => prodBackend().isRevoked(jti),
  });
}

const cmd = process.argv[2] ?? 'link';
const localPrincipal = { userId: 'local', clientId: 'local', scopes: new Set<string>(Object.values(SCOPES)), expiresAt: 0 };
if (cmd === 'link') {
  // Board links from args or OPENBOARD_BOARDS (comma separated). Any other link works too when passed as boardId.
  const links = [...process.argv.slice(3).filter((a) => !a.startsWith('--')), ...(process.env.OPENBOARD_BOARDS ?? '').split(',')].map((s) => s.trim()).filter(Boolean);
  const backend = new WebrtcBackend({
    boards: links.map((id) => ({ id })),
    signaling: process.env.OPENBOARD_SIGNALING ? parseSignalingUrls(process.env.OPENBOARD_SIGNALING) : undefined,
    allowAnyBoard: process.argv.includes('--allow-any-board') || process.env.OPENBOARD_ALLOW_ANY_BOARD === '1',
    displayName: process.env.OPENBOARD_AI_NAME,
  });
  await startStdio(new BoardService({ backend, packs: process.env.OPENBOARD_PACKS || undefined, agentName: process.env.OPENBOARD_AI_NAME, appUrl: process.env.OPENBOARD_APP_URL || undefined }), { principal: localPrincipal });
} else if (cmd === 'http') {
  const url = env('OPENBOARD_MCP_URL');
  const http = createHttpServer({
    publicUrl: url,
    issuer: env('OPENBOARD_ISSUER'),
    verifier: verifier(),
    service: prodService(),
    allowedOrigins: process.env.OPENBOARD_MCP_ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
    port: Number(process.env.PORT ?? 8787),
    host: process.env.HOST ?? '0.0.0.0',
  });
  await http.listen();
  process.stderr.write(`openboard-mcp listening for ${url}\n`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void http.close().then(() => process.exit(0)));
} else if (cmd === 'stdio') {
  await startStdio(prodService(), { token: env('OPENBOARD_TOKEN'), verifier: verifier() });
} else if (cmd === 'demo') {
  const backend = new MemoryBackend();
  backend.addBoard('demo', 'Demo board', { '*': 'owner' });
  const service = new BoardService({ backend });
  await startStdio(service, { principal: localPrincipal });
} else if (cmd === 'dev-token') {
  // Dev only: mint a token signed with OPENBOARD_DEV_JWT_SECRET.
  const secret = env('OPENBOARD_DEV_JWT_SECRET');
  const token = await new SignJWT({ scope: Object.values(SCOPES).join(' '), client_id: 'dev' })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer(env('OPENBOARD_ISSUER')).setAudience(env('OPENBOARD_MCP_URL'))
    .setSubject(process.argv[3] ?? 'dev-user').setIssuedAt().setExpirationTime('8h').sign(new TextEncoder().encode(secret));
  process.stdout.write(token + '\n');
} else {
  process.stderr.write('usage: openboard-mcp link [board-link...] | http | stdio | demo | dev-token [user]\n');
  process.exit(2);
}
