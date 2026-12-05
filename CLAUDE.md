# Lil Boardz — agent notes

- Product: free, open-source (MIT) brainstorming whiteboard. Original look; Miro-inspired features only. Never use "miro" in names/domains/assets.
- Product name only in `apps/web/src/config.ts` (`APP_NAME`). Name may change.
- Monorepo, npm workspaces: `apps/*`, `packages/*`. Each package self-contained. Don't break the globs.
- Hosting: GitHub Pages, custom domain lilboardz.com, base path `/` (static only; CNAME in apps/web/public). Landing `/` must not load the canvas bundle. Board app at `/app/`, board id in URL hash: `/app/#<boardId>`.
- Data: Yjs. Layout and record schema in `packages/schema` (zod). Root map `records`: id -> Y.Map of flat record fields; `props`/`meta` stored as whole JSON values. Validate remote records with `parseRecord` before use.
- Comments: separate root map `comments` (`packages/schema/src/comments.ts`), plain JSON per thread/message, validated with `parseCommentValue`. Not on the shape undo stack, not in the board file.
- Version history: root map `versions` (`packages/schema/src/versions.ts`, import `@open-board/schema/versions` so yjs/fflate stay out of the main entry): `h:`/`d:`/`e:` keys, outside the undo scope, untrusted (zod headers, bounded inflate, `collectRecords`). Web: `apps/web/src/app/versions/history.ts` (autosave, restore) and `ui/VersionHistory.tsx` (read-only preview; live editor suspended). Restore = before-restore version + one undo step + restore version.
- Every new board feature must also be exposed in the MCP server (`packages/mcp`: BoardApi, tools, script typings) with tests.
- Sync (free): y-indexeddb local-first + y-webrtc for live peers. Hocuspocus server is optional self-host, later.
- Icon/pack SVG: clean with `sanitizeSvg` (`packages/schema/src/svg.ts`), draw only as an image (img/canvas/`<image href=data:>`), never inline. Bundled packs: `scripts/build-packs.ts`, permissive licenses only (docs/shape-packs.md).
- Security: never `innerHTML` board data; links from board data go through `safeLinkHref()` (`apps/web/src/security/links.ts`); board ids from `createBoardId()`.
- y-webrtc: always `new WebrtcProvider(roomName, doc, { password, signaling })` with values from `roomOptions(boardId)` (`packages/schema/src/room.ts`, re-exported by `apps/web/src/sync/room.ts`; the MCP server uses the same export). Live sync: `apps/web/src/sync/live.ts`. Never pass the board id as the room name.
- Board caps (`MAX_RECORDS`, `MAX_TOTAL_POINTS` in `packages/schema`) bound what this client loads, renders and writes. They don't bound the shared Y.Doc: a peer can still send a bigger doc, and it syncs and persists in full. Records past the caps just stay out of the store.
- Text being edited is merged against the exact base (the Yjs item a remote `props` write replaced; see `TextEditor.remoteChanged`). Text stays one string per record; don't switch to Y.Text (schema and MCP depend on it).
- CSP is injected at build (`vite.config.ts`). New external origins (signaling, embeds, fonts) must be added there.
- No inline `<script>`; no `eval`/`new Function`. Actions pinned to commit SHAs.
- Deps: no GPL/AGPL/BUSL; no tldraw packages.
- Before PR: `npm run typecheck && npm test && npm run build` must pass.
