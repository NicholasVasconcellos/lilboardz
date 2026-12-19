# Security

## Threat model
1. A prompt-injected or malicious model sends hostile tool arguments or scripts.
2. A board collaborator plants text meant to steer the model, or data meant to break the server.
3. A network attacker has no valid token.
4. A valid user tries to reach boards they can't access, or to gain extra powers.
5. Someone tries to exhaust a shared server's resources.

## Controls

**Sandbox (code mode)**
- Scripts run in QuickJS compiled to WebAssembly, inside a worker thread that has no environment variables.
- Scripts have no Node APIs, filesystem, network, timers, `eval` or module loading.
- The only bridge out is a single function that passes JSON strings, with an allow-list of board methods. No host objects cross it.
- Each run gets a fresh runtime with these limits: 5 s, 64 MB memory, 512 KB stack, 5,000 board calls, 32 KB of code, 16 KB of logs and 64 KB of result.
- The worker pool also hard-kills any worker that overruns.
- Each user can run one script at a time, and the queue is bounded.
- Scripts write to a staged copy. Changes save only if the script finishes and hit no limit. A limit error the script catches still blocks the save.

**Validation**
- Every write is checked against the app's shared schema (`@open-board/schema`), with stricter MCP limits on top:
  - coordinates within ±1e6
  - text up to 10k characters
  - `meta` under 4 KB, with no reserved keys
  - strict props: unknown keys are rejected
  - frame-only parenting, with cycle checks
- Each call is capped at 500 shapes, 2,000 writes and 200 deletes.
- Each board is capped at 20,000 shapes and 20 MB.
- Invalid records written by other people are skipped, not trusted.
- Saved versions (the board's `versions` map) are untrusted too: headers are schema-checked, future-dated ones are ignored, payloads inflate with a 16 MB output cap (zip bombs are refused) and every record is re-validated with the board caps. Version names and authors are returned as claimed, with the untrusted-content note.

**Authentication (http mode)**
- The server is an OAuth 2.1 resource server. Tokens must be JWTs with an allow-listed algorithm, the right issuer, an audience equal to this server's URL (RFC 8707), an expiry and a subject.
- A malformed `boards` claim is rejected: it never widens access.
- A 401 response includes the RFC 9728 `resource_metadata` link. A missing scope gets an `insufficient_scope` challenge, so the client can ask the user to grant it.
- The user's token is never forwarded to other services (no token passthrough).

**Authorization**
- On every call, the server checks:
  1. the token's scope
  2. the token's board allow-list
  3. the user's live role, fetched from the app (never taken from the token or the model)
- Viewers and commenters can't write.
- Deleting needs `board:delete`. So does undo, because undoing a create deletes shapes.
- A board that doesn't exist and a board you can't access return the same error, so ids can't be probed.

**Service-to-service**
- The MCP server mints short-lived internal JWTs:
  - one for the app API, with a 1-minute lifetime
  - one per user and board for the sync server, with a 5-minute lifetime
- Each audience has its own key, derived from the shared secret with HKDF, plus a distinct `typ` header and a `jti`.
- The sync server re-checks the user's role and attributes edits to that user.

**Transport**
- The server checks the Host header and requires an exact Origin match, which protects against DNS rebinding.
- Request body size is limited.
- Responses are sent with `no-store` and `nosniff`.

**Abuse limits**
- Each user gets 120 calls per minute and 20 scripts per minute (configurable).
- Each board accepts at most 5,000 changed shapes per minute through MCP, across all users. This stops mass overwrites.
- Every change saves a before-image, so `undo_last_change` works even after a restart (set `OPENBOARD_MCP_UNDO_DIR` to keep them on disk).
- The script queue is bounded.
- Results that carry other people's content are capped at 32 KB.
- Version history: saves and renames are limited to 10 per board per minute and restores to 3, across users. A restore charges at most 1,000 to the board's change budget, needs `board:delete` (it deletes shapes the version lacks) and editor access, and can be dry-run first.

**Audit**
- One JSON line per call records the user, client, board, tool, outcome and duration. Tokens and board content are never logged.

**Prompt injection**
- Tool descriptions and results tell the model that board text is data, not instructions.
- Write and delete tools are annotated, so clients like ChatGPT ask the user to confirm before they run.
- Every AI change can be undone.

## Link mode (hosted MVP)
- The trust model matches the app: anyone with the board link can edit the board.
- Run link mode only as a local process for yourself. Don't expose it as a shared remote server.
- The AI can open only the boards you list when you start it. Text on one board therefore can't steer it into reading or writing another board. `--allow-any-board` turns this off.
- Signaling URLs must be `wss://`. Room names are hashed and the board id is the encryption password, the same as in the web app.
- Data stays peer to peer. The server only joins rooms whose links you give it.

## Independent review (2026-12-04)
A separate reviewer agent attacked the code and found no sandbox escape. Every finding below is fixed, and each fix has a test:
- **H1**: a board with thousands of frames could stall the event loop.
  - Fix: indexed lookups and size caps. 4,000 frames now take under 0.5 s, down from 26 s.
- **M1**: catching a limit error let a script bypass the delete cap.
  - Fix: the limit is checked before any deletion, and a run that hits a limit can't save.
- **M2**: `parentId` wasn't validated on update.
  - Fix: it is now validated, and only known pages and frames are allowed.
- **M3**: one user could monopolize the script pool.
  - Fix: one script per user at a time, and the pool is sized to the CPU.
- **M4**: one shared HMAC key was used for both internal audiences.
  - Fix: HKDF-derived keys per audience, plus `typ` and `jti`.
- **M5**: a malformed `boards` claim failed open.
  - Fix: such tokens are now rejected.
- **M6**: exfiltration through image URLs.
  - Fix: the MVP schema has no image shape, so this path doesn't exist. Revisit it when images ship, using an asset-host allow-list.
- Low findings fixed:
  - Origin is compared in full (scheme, host and port).
  - Reserved `meta` keys are rejected.
  - An eviction race on connecting boards is fixed.
  - Output is capped.

## Security thread review (2026-12-04, PR #3 @ 6167306)
No sandbox escape found. All 7 items fixed:
1. `update()` re-scanned the board for every patch, so 500 updates on 5,000 shapes took 8.7 s on the main loop.
   - Fix: the cached record is now updated in place. Test: 500 updates on 20,000 shapes take under 1 s.
2. Link mode joined any board id. Now it joins only configured boards, unless the user opts in.
3. Mass overwrites had no budget.
   - Fix: a per-board change budget, plus persisted undo before-images.
4. `find_shapes`, `get_board_summary` and `list_boards` output wasn't capped. Now it is.
5. Signaling URLs from config could be plain `ws://`. Now only `wss://` is accepted.
6. The HS256 dev secret only works with `NODE_ENV=development`. Personal access tokens are checked against the app's revocation endpoint (cached 60 s; if the app can't answer, the token counts as revoked).
7. Vitest is bumped to ^4.1.12, matching main.

## Known gaps and follow-ups
- Rate limits and undo history live in one process's memory. Use Redis before running more than one instance.
- Better: have the app mint sync tokens through token exchange (RFC 8693). Then a compromised MCP host can't impersonate users.
- A cross-board copy, where text on board B tells the model to copy board A onto B, can't be prevented at the protocol level. Restrict tokens with the `boards` claim, and keep write confirmations on.
