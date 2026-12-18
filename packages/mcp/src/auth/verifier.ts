/**
 * Access-token verification (MCP server = OAuth 2.1 resource server).
 * Accepts JWTs from the Lil Boardz app's authorization server, checked against its JWKS
 * (or an HS256 secret for local development). Checks issuer, audience (= this server's URL,
 * RFC 8707), expiry, and scopes. Personal access tokens for CLI clients are JWTs from the same issuer.
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { Principal } from './principal.js';

export interface VerifierOptions {
  issuer: string;
  /** This MCP server's canonical URL, e.g. https://board.example.com/mcp */
  audience: string;
  jwksUrl?: string;
  /** Dev only: refused unless allowDevSecret is true (the CLI sets it only when NODE_ENV=development). */
  hs256Secret?: string;
  allowDevSecret?: boolean;
  /** Optional revocation check (e.g. PAT deny-list). Return true when revoked. */
  isRevoked?: (jti: string, payload: JWTPayload) => Promise<boolean>;
}

export function createVerifier(o: VerifierOptions): OAuthTokenVerifier {
  if (!o.jwksUrl && !o.hs256Secret) throw new Error('set a JWKS URL or (dev only) an HS256 secret');
  if (!o.jwksUrl && !o.allowDevSecret) throw new Error('HS256 dev secret is only allowed with NODE_ENV=development; use a JWKS URL');
  if (o.hs256Secret && o.hs256Secret.length < 32) throw new Error('HS256 secret must be at least 32 characters');
  const key = o.jwksUrl
    ? createRemoteJWKSet(new URL(o.jwksUrl), { timeoutDuration: 5000, cooldownDuration: 30_000 })
    : new TextEncoder().encode(o.hs256Secret!);
  const algorithms = o.jwksUrl ? ['RS256', 'ES256', 'EdDSA', 'PS256'] : ['HS256'];

  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      if (token.length > 8192) throw new OAuthError(OAuthErrorCode.InvalidToken, 'token too long');
      let payload: JWTPayload;
      try {
        const r = typeof key === 'function'
          ? await jwtVerify(token, key, { issuer: o.issuer, audience: o.audience, algorithms, clockTolerance: 30, requiredClaims: ['exp', 'sub'] })
          : await jwtVerify(token, key, { issuer: o.issuer, audience: o.audience, algorithms, clockTolerance: 30, requiredClaims: ['exp', 'sub'] });
        payload = r.payload;
      } catch {
        throw new OAuthError(OAuthErrorCode.InvalidToken, 'invalid or expired token');
      }
      if (payload.jti && o.isRevoked && (await o.isRevoked(payload.jti, payload))) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, 'token revoked');
      }
      const scopes = String(payload.scope ?? '').split(' ').filter(Boolean);
      // A malformed allow-list must fail closed, never widen access.
      if (payload.boards !== undefined && !(Array.isArray(payload.boards) && payload.boards.every((b) => typeof b === 'string'))) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, 'malformed boards claim');
      }
      const boards = payload.boards as string[] | undefined;
      return {
        token,
        clientId: String(payload.client_id ?? payload.azp ?? 'unknown'),
        scopes,
        expiresAt: payload.exp,
        resource: new URL(o.audience),
        extra: { sub: payload.sub, boards },
      };
    },
  };
}

export function principalFrom(auth: AuthInfo): Principal {
  const extra = (auth.extra ?? {}) as { sub?: string; boards?: string[] };
  if (!extra.sub) throw new Error('token has no subject');
  return {
    userId: extra.sub,
    clientId: auth.clientId,
    scopes: new Set(auth.scopes),
    boards: extra.boards ? new Set(extra.boards) : undefined,
    expiresAt: auth.expiresAt ?? 0,
  };
}
