# Lil Boardz

Free, open-source whiteboard for brainstorming together. MIT licensed.

> Early development. Placeholder README; final copy coming.

## Develop

```sh
npm install
npm run dev
```

## Layout

- `apps/web` — landing page (`/`) and board app (`/app/`)
- `packages/schema` — shared record schema (zod) and Y.Doc layout, SVG sanitizer, shape pack format
- `apps/web/public/packs` — bundled shape packs, built by `scripts/build-packs.ts` (see [docs/shape-packs.md](docs/shape-packs.md))

## Limits

Each board has caps (`MAX_RECORDS`, `MAX_TOTAL_POINTS` in `packages/schema`). They bound what your browser loads and draws, and what you can add. They don't limit the shared document: a peer can still send more, and it syncs and saves in full. Shapes past the caps aren't shown.
