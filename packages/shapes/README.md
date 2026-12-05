# @open-board/shapes

Every `geo` shape kind on a board: built-ins (basic, flowchart, BPMN) and shape packs.
Pure TypeScript, no DOM. Used by the web app (render, hit test, SVG export, shapes panel) and the MCP server (`list_shape_kinds`, validation).

- A shape is stored as a normal `geo` record; its kind is `props.geo`.
- Built-in ids are kebab-case (`terminator`, `bpmn-gateway`). Pack ids are `<packId>/<shapeId>`.
- A client that doesn't have a shape draws it as a rectangle. Nothing breaks.

## Add a built-in shape

Add a `ShapeDef` in `src/builtins.ts` and list it in a category. Geometry is a function of the shape's own `w x h`:

```ts
{ id: "my-shape", label: "My shape", keywords: ["..."], size: [160, 110],
  body: (w, h) => path().poly([[0, 0], [w, 0], [w, h], [0, h]]).ops,   // filled + stroked
  lines: (w, h) => path().line(0, h / 2, w, h / 2).ops,                  // stroke-only details
  text: (w, h) => ({ x: 0, y: 0, w, h }) }                               // label area
```

Draw original geometry only. Don't copy other products' assets.

## Outline shape packs (JSON)

These are text-holding outline shapes stored as `geo` records. For icon packs (colored SVG icons such as cloud, brand and UML sets, imported in the app's Shapes panel), see [docs/shape-packs.md](../../docs/shape-packs.md).

A pack is plain JSON: one category in the shapes panel. Only SVG path data is accepted (no markup, scripts or URLs).

```json
{
  "format": 1,
  "id": "my-pack",
  "label": "My pack",
  "version": "1.0.0",
  "author": "you",
  "license": "CC0-1.0",
  "source": "https://example.com/where-the-art-came-from",
  "shapes": [
    {
      "id": "badge",
      "label": "Badge",
      "keywords": ["award"],
      "viewBox": [100, 100],
      "path": "M50 0 L100 50 L50 100 L0 50 Z",
      "lines": "M25 50 H75",
      "text": [20, 30, 60, 40],
      "size": [120, 120]
    }
  ]
}
```

| field | meaning |
|---|---|
| `viewBox` | `[width, height]` the paths are drawn in. Shapes stretch to the box on the board. |
| `path` | Outline. Filled with the fill color, stroked with the line color. |
| `lines` | Optional stroke-only details. |
| `ink` | Optional details filled with the line color (even-odd). |
| `open` | Outline is stroke-only (brackets, lines). |
| `layered` | Fill + stroke each subpath in order (stacks). |
| `text` | Optional label area `[x, y, w, h]` in viewBox units. |
| `size` | Optional size in board px when placed with a click. |

Load it with `registerPack(json)`; it throws a readable error if anything is off.

### Make a pack with AI

Paste this into any AI chat:

> Make a Lil Boardz shape pack as JSON in this exact format: {format:1, id, label, license, shapes:[{id, label, keywords, viewBox:[w,h], path, lines?, ink?, open?, text?:[x,y,w,h], size?:[w,h]}]}. ids are lowercase-with-dashes. `path` is SVG path data for a single-color outline (M L H V C S Q T A Z only). Put inner details in `lines` (stroke only) or `ink` (solid). No other fields. Shapes: <describe the shapes you want>.
