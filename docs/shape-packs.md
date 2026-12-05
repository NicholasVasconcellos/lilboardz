# Shape packs

A shape pack is a named set of SVG shapes. Packs show up as sections in the board's **Shapes** panel (toolbar button, or press `S`). Placed shapes are `icon` records: the cleaned SVG is stored on the record, so everyone on the board sees it even if they don't have the pack.

## Add your own shapes (in the app)

Open **Shapes → +**, or drop files straight on the board:

- **Pack file**: one `.json` file in the format below.
- **Folder or zip of SVGs**: every SVG becomes a shape. Folder names become search tags. Vendor downloads with several sizes per icon keep only the largest.
- **Folder or zip with a `pack.json`**: the manifest names the shapes; `file` paths point at the SVGs next to it.
- **A few loose SVG files** dropped on the board are placed directly.
- **Paste SVG markup** on the board to place it.
- **Paste pack JSON** in the panel (for example an AI chat's answer).

Imported packs stay in this browser (IndexedDB). They are never uploaded.

## Make a pack with AI

In **Shapes → + → Copy AI prompt**, paste the prompt into any AI chat, describe the shapes you want, then paste the answer back into **Paste a pack**. The prompt asks for the format below with self-contained SVGs that use `currentColor`, so the color picker works on them.

Agents using the MCP server can do the same with `import_shape_pack`, then `add_pack_shapes`.

## Format

```json
{
  "format": "lilboardz.shapepack/1",
  "id": "my-pack",
  "name": "My pack",
  "description": "One line about it",
  "version": "1.0.0",
  "license": "CC0-1.0",
  "author": "You",
  "homepage": "https://example.com",
  "attribution": "Text shown with the license",
  "shapes": [
    { "id": "server", "name": "Server", "tags": ["infra", "compute"], "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\">…</svg>" },
    { "id": "db", "name": "Database", "file": "icons/db.svg" }
  ]
}
```

- `id`, `name` and `shapes` are required. Up to 10,000 shapes.
- Each shape needs `svg` (inline) or `file` (folder/zip import only).
- SVGs need a `viewBox` (or `width` and `height`). Use `currentColor` for single-color shapes so users can recolor them.
- Max 100 KB per shape after cleaning.

### What happens to the SVG

Every SVG goes through one sanitizer (`packages/schema/src/svg.ts`), used by the app, the pack build and the MCP server:

- Only drawing elements are kept (paths, shapes, gradients, masks, filters, text, `<style>`).
- Removed: scripts, event attributes, `<foreignObject>`, animation, links, external `href`s and `url(...)`s, `@import`, comments, doctypes and editor metadata.
- Embedded raster images are kept only as `data:image/png|jpeg|gif|webp`.
- Icons are always drawn as images (`<img>`/canvas), where browsers never run scripts or load other files. Peers' icon records are checked again with `isSafeSvg` before use.

## Bundled packs

Built by `npx tsx scripts/build-packs.ts` into `apps/web/public/packs/` (committed). Sources and versions are pinned in the script. License texts ship in `packs/NOTICE.txt`.

- **UML** (24)
  - Drawn for this project. MIT.
  - Basic, flowchart and BPMN shapes are built-in shape kinds (`packages/shapes`), which hold text.
- **Kubernetes** (41)
  - kubernetes/community `icons/`. Apache-2.0. Kubernetes is a registered trademark of The Linux Foundation.
- **Lucide icons** (2,500)
  - ISC.
- **Tabler icons** (5,500)
  - MIT.
- **Brand logos** (3,300, Simple Icons)
  - CC0-1.0 for the collection.
  - Icons whose own license is not CC0, MIT, Apache-2.0, BSD-3-Clause or Unlicense are left out (GPL, CC-BY-SA, NC, ND and "custom" ones).
  - Logos are trademarks of their owners. Use them to name the product (nominative use), don't alter them or imply endorsement.

## Not bundled (import them yourself)

These vendors allow their icons in architecture diagrams but don't allow redistributing them in an open-source library. Download the official zip and import it in the Shapes panel. It stays in your browser.

- **AWS Architecture Icons**: https://aws.amazon.com/architecture/icons/
- **Azure Architecture Icons**: https://learn.microsoft.com/azure/architecture/icons/
- **Google Cloud icons**: https://cloud.google.com/icons
- **Oracle, IBM Cloud, Alibaba Cloud, Cisco**: vendor terms, same approach.
- **Salesforce, Slack** and other official brand kits: brand guidelines apply. Many common brands are already in the Brand logos pack.

Also left out: OpenMoji (CC BY-SA), PlantUML sprite sets (GPL family), bulk icons from sites with mixed per-icon licenses.

## Good next packs

Safe to add later (permissive licenses): Material Symbols (Apache-2.0), Carbon icons and pictograms (Apache-2.0), Fluent UI System Icons (MIT), Phosphor (MIT), Fluent Emoji (MIT), devicon (MIT, trademarks apply).

To add one: add a function to `scripts/build-packs.ts` that reads the source and calls `finish()`, add its license to `NOTICE.txt`, run the script, and commit the output.
