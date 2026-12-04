/**
 * stdio entry point, for clients that launch a local process (Claude Desktop, Cursor, Gemini CLI, Codex...).
 * Authenticates once from OPENBOARD_TOKEN (a personal access token minted in the app).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { OAuthTokenVerifier } from '@modelcontextprotocol/server';
import { buildServer } from './tools.js';
import { principalFrom } from './auth/verifier.js';
import type { BoardService } from './session.js';
import type { Principal } from './auth/principal.js';

export async function startStdio(service: BoardService, auth: { token: string; verifier: OAuthTokenVerifier } | { principal: Principal }) {
  const principal = 'principal' in auth ? auth.principal : principalFrom(await auth.verifier.verifyAccessToken(auth.token));
  // stdout carries protocol frames only; everything else goes to stderr.
  return serveStdio(() => buildServer(service, principal));
}
