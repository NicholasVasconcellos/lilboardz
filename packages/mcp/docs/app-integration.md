# What the app must provide for `http` mode (self-hosted)

> Status: not built yet. The Lil Boardz app in this repo is static and syncs peer to peer. It has no sync server, auth server or internal API, so `http` and `stdio` modes have nothing to connect to today. Use `link` mode with the public app. This page is the contract a server must meet; the MCP side is built and tested against it (`test/hocuspocus.test.ts`).

The MCP server talks to the app in three ways.

## 1. OAuth authorization server (the app)
- Issues JWT access tokens with:
  - `iss` = `OPENBOARD_ISSUER`
  - `aud` = the MCP URL
  - `sub` = user id
  - `exp`
  - `scope` (space-separated: `board:read board:write board:delete board:script`)
  - `client_id`
  - optional `boards: string[]`
- Publishes a JWKS (`OPENBOARD_JWKS_URL`) and RFC 8414 metadata.
- Supports PKCE.
- Supports Client ID Metadata Documents, which ChatGPT and Claude use. Dynamic Client Registration is optional; MCP 2026-07-28 deprecates it.
- A consent screen shows the client name and the scopes, and lets the user restrict access to specific boards.
- Better Auth has OIDC/MCP provider plugins that cover this.
- Personal access tokens for CLI use are the same JWTs with a long expiry and a `jti` that can be revoked.

## 2. Internal REST API (authenticated with the service token)
The service token is an HS256 JWT signed with `HKDF(OPENBOARD_SERVICE_SECRET, salt "openboard-mcp-v1", info "openboard-mcp->app")`. It carries `typ: openboard-service+jwt`, `iss: openboard-mcp`, `aud: openboard-app`, `sub: mcp-service` and a 1-minute expiry.

- `GET /api/internal/mcp/boards?user=<id>` returns `{ boards: [{ id, name, role }] }`
- `GET /api/internal/mcp/role?user=<id>&board=<id>` returns `{ role: "viewer"|"commenter"|"editor"|"owner"|null }`
- `GET /api/internal/mcp/revoked?jti=<id>` returns `{ revoked: boolean }`. It is checked for every token that has a `jti`. Unknown ids should return `false`; errors count as revoked.

Always verify `aud`, `iss`, `typ` and `alg`.

## 3. Hocuspocus `onAuthenticate`
Accept MCP connections whose token is an HS256 JWT signed with `HKDF(..., info "openboard-mcp->sync")`. The token carries `typ: openboard-sync+jwt`, `iss: openboard-mcp`, `aud: openboard-sync`, `sub` = user, `board` = the document name, and `act.sub = openboard-mcp`.

To verify it:
1. Check the signature, `aud`, `iss`, `typ` and `alg`.
2. Check that `board` equals the document name.
3. Re-check the user's role in the database.
4. Make the connection read-only for viewers.
5. Record `act` in the activity log, so AI edits show as "<user> via AI".

`test/hocuspocus.test.ts` contains a working reference `onAuthenticate`.

## Link mode (current hosted MVP)
The MCP server imports `roomOptions`, `parseSignalingUrls` and the board-id rules from `@open-board/schema`, so it always matches the web app. Peers whose awareness has `user.isAgent: true` are the AI.
