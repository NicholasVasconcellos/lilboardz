# Open Board — agent notes

- Product: free, open-source (MIT) brainstorming whiteboard. Original look; Miro-inspired features only. Never use "miro" in names/domains/assets.
- Product name only in `apps/web/src/config.ts` (`APP_NAME`). Name may change.
- Monorepo, npm workspaces: `apps/*`, `packages/*`. Each package self-contained. Don't break the globs.
- Hosting: GitHub Pages at `/open-board/` (static only). Landing `/` must not load the canvas bundle. Board app at `/app/`, board id in URL hash: `/app/#<boardId>`.
- Data: Yjs. Layout and record schema in `packages/schema` (zod). Root map `records`: id -> Y.Map of flat record fields; `props`/`meta` stored as whole JSON values. Validate remote records with `parseRecord` before use.
- Sync (free): y-indexeddb local-first + y-webrtc for live peers. Hocuspocus server is optional self-host, later.
- Security: never `innerHTML` board data; allowlist link protocols (http, https, mailto); board ids from `createBoardId()`.
- Deps: no GPL/AGPL/BUSL; no tldraw packages.
- Before PR: `npm run typecheck && npm test && npm run build` must pass.
