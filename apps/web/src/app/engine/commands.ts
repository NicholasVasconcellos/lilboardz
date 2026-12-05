/**
 * Selection commands used by the right-click menu and keyboard shortcuts:
 * groups, lock, arrange (z-order, align, distribute), style copy/paste,
 * frames, templates, CSV, links and clipboard helpers.
 */
import {
  createShapeId, DEFAULT_PAGE_ID, facingSides, invertIds, isShape, MAX_CONNECT_NODES, MAX_RECORDS, orderNodes, planConnections, sameKindIds, ShapeId, SIDE_ANCHORS,
  type AnyRecord, type BindingRecord, type ConnectNode, type ExistingLink, type ShapeOf, type ShapeRecord,
} from "@open-board/schema";
import type { RecordPatch } from "../store";
import type { Box, Vec } from "./camera";
import { parseClipboardData, parseClipboardPayload, serializeClipboard } from "./clipboard";
import { INDEX_SOFT_MAX, type Editor } from "./editor";
import { exportPng } from "./export";
import { keysBetween } from "./fractional";
import { computeGeom } from "./shapes";
import { boxCenter, unionBoxes } from "./geom";
import { newArrowProps } from "./arrows";

// ---------------------------------------------------------------------
// Groups (stored as meta.groupId; null or missing = not grouped)
// ---------------------------------------------------------------------
export function groupIdOf(s: ShapeRecord | undefined | null): string | null {
  const g = s?.meta?.groupId;
  return typeof g === "string" && g ? g : null;
}

/** Ids plus every shape that shares a group with one of them. */
export function expandGroups(editor: Editor, ids: Iterable<string>): string[] {
  const out = new Set(ids);
  const groups = new Set<string>();
  for (const id of out) {
    const g = groupIdOf(editor.store.getShape(id));
    if (g) groups.add(g);
  }
  if (groups.size) {
    for (const s of editor.store.shapes()) {
      const g = groupIdOf(s);
      if (g && groups.has(g)) out.add(s.id);
    }
  }
  return [...out];
}

/** True when the whole selection is one group already. */
export function isSingleGroup(editor: Editor): boolean {
  const shapes = editor.selectedShapes();
  if (shapes.length < 2) return false;
  const g = groupIdOf(shapes[0]);
  return !!g && shapes.every((s) => groupIdOf(s) === g);
}

export function hasGroup(editor: Editor): boolean {
  return editor.selectedShapes().some((s) => groupIdOf(s));
}

export function group(editor: Editor) {
  const shapes = editor.selectedShapes();
  if (shapes.length < 2 || isSingleGroup(editor)) return;
  const id = createShapeId().slice("shape:".length);
  editor.store.updateMany(shapes.map((s) => [s.id, { meta: { groupId: id } }] as const));
  editor.emitUi();
}

export function ungroup(editor: Editor) {
  const patches = editor.selectedShapes().filter((s) => groupIdOf(s)).map((s) => [s.id, { meta: { groupId: null } }] as const);
  if (patches.length) editor.store.updateMany(patches);
  editor.emitUi();
}

// ---------------------------------------------------------------------
// Connect (join selected shapes with arrows, in click or reading order)
// ---------------------------------------------------------------------
export type ConnectableNode = ConnectNode & { members: ShapeRecord[] };

/** Selected shapes an arrow can attach to, with groups collapsed to one node. */
export function connectNodes(editor: Editor): ConnectableNode[] {
  // Insertion order (click order when known); selectedShapes() sorts by z.
  const shapes: ShapeRecord[] = [];
  for (const id of editor.selection) {
    const s = editor.store.getShape(id);
    if (s && s.type !== "arrow" && s.type !== "draw") shapes.push(s);
  }
  // A frame whose children are selected too is a container here, not a node.
  const parents = new Set(shapes.map((s) => s.parentId));
  const kept = shapes.filter((s) => !(s.type === "frame" && parents.has(s.id)));
  const buckets = new Map<string, ShapeRecord[]>();
  for (const s of kept) {
    const g = groupIdOf(s);
    const key = g ? `group:${g}` : s.id;
    const list = buckets.get(key);
    if (list) list.push(s);
    else buckets.set(key, [s]);
  }
  const single = (s: ShapeRecord): ConnectableNode => {
    const g = editor.geom(s);
    return { id: s.id, box: g.box, rotation: g.rotation, members: [s] };
  };
  if (buckets.size === 1) {
    const [[key, members]] = [...buckets] as [[string, ShapeRecord[]]];
    // One whole group selected: connect its members.
    if (key.startsWith("group:") && members.length >= 2) return members.map(single);
  }
  return [...buckets].map(([key, members]) => {
    // A lone shape (or a group with one selected member) keeps its own box and rotation.
    if (members.length === 1) return single(members[0]!);
    const box = unionBoxes(members.map((m) => editor.geom(m).box))!;
    return { id: key, box, rotation: 0, members };
  });
}

/** True when `L` / Connect would act: select tool, not typing, 2..MAX_CONNECT_NODES nodes. */
export function canConnect(editor: Editor): boolean {
  if (editor.tool !== "select" || editor.textEditor.editingId || editor.selection.size < 2) return false;
  const n = connectNodes(editor).length;
  return n >= 2 && n <= MAX_CONNECT_NODES;
}

/** True when the selection has more connectable nodes than one run may chain (`L` then only toasts). */
function tooManyToConnect(editor: Editor): boolean {
  return editor.tool === "select" && !editor.textEditor.editingId && editor.selection.size > MAX_CONNECT_NODES
    && connectNodes(editor).length > MAX_CONNECT_NODES;
}

/** The member of `node` nearest to point `p` (ties: lower z). */
function nearestMember(editor: Editor, node: ConnectableNode, p: Vec): ShapeRecord {
  if (node.members.length === 1) return node.members[0]!;
  const byZ = editor.sortByZ(node.members.map((m) => m.id));
  let best = node.members[0]!, bestD = Infinity;
  for (const id of byZ) {
    const m = node.members.find((x) => x.id === id)!;
    const c = boxCenter(editor.geom(m).box);
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bestD) { best = m; bestD = d; }
  }
  return best;
}

/** Join the selected shapes with arrows. Returns the ids of the arrows created. */
export function connectShapes(editor: Editor): string[] {
  if (!canConnect(editor)) {
    if (tooManyToConnect(editor)) {
      editor.toast(`Select up to ${MAX_CONNECT_NODES} shapes to connect.`);
    }
    return [];
  }
  const nodes = connectNodes(editor);
  const ordered = editor.selectionOrdered ? nodes : orderNodes(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeOf = new Map<string, string>();
  for (const n of nodes) for (const m of n.members) nodeOf.set(m.id, n.id);
  // Arrows already joining two of these nodes, either way.
  const ends = new Map<string, { start?: string; end?: string }>();
  for (const b of editor.store.bindings()) {
    const e = ends.get(b.fromId) ?? {};
    e[b.terminal] = b.toId;
    ends.set(b.fromId, e);
  }
  const existing: ExistingLink[] = [];
  for (const [arrowId, e] of ends) {
    const from = e.start && nodeOf.get(e.start), to = e.end && nodeOf.get(e.end);
    if (from && to && from !== to) existing.push({ arrowId, from, to });
  }
  const plan = planConnections(ordered, existing);
  if (!plan.create.length) {
    editor.setSelection(plan.skipped.map((s) => s.existing));
    editor.toast("Already connected");
    return [];
  }
  if (editor.store.size + plan.create.length * 3 > MAX_RECORDS) {
    editor.toast("This board is full.");
    return [];
  }
  const indexes = editor.indexAbove(plan.create.length);
  const arrows: ShapeOf<"arrow">[] = [];
  const bindings: BindingRecord[] = [];
  plan.create.forEach((link, i) => {
    const na = byId.get(link.from)!, nb = byId.get(link.to)!;
    const from = nearestMember(editor, na, boxCenter(nb.box));
    const to = nearestMember(editor, nb, boxCenter(na.box));
    let sides = { from: link.fromSide, to: link.toSide };
    if (na.members.length > 1 || nb.members.length > 1) {
      // The plan's sides were for the group boxes; redo them for the chosen members.
      const ga = editor.geom(from), gb = editor.geom(to);
      sides = facingSides({ id: from.id, box: ga.box, rotation: ga.rotation }, { id: to.id, box: gb.box, rotation: gb.rotation });
    }
    const a = boxCenter(editor.geom(from).box), b = boxCenter(editor.geom(to).box);
    const arrow: ShapeOf<"arrow"> = {
      ...editor.baseShape(a.x, a.y, indexes[i]),
      type: "arrow",
      props: newArrowProps(editor.styles, { x: b.x - a.x, y: b.y - a.y }),
    };
    arrows.push(arrow);
    bindings.push(
      editor.makeBinding(arrow.id, "start", from.id, SIDE_ANCHORS[sides.from]),
      editor.makeBinding(arrow.id, "end", to.id, SIDE_ANCHORS[sides.to]),
    );
  });
  const step = editor.store.beginStep();
  editor.store.transact(() => {
    editor.store.put(arrows);
    editor.store.put(bindings);
  }, { merge: step });
  const ids = arrows.map((a) => a.id);
  editor.setSelection(ids);
  if (ordered.length > 2) editor.toast(`Connected ${ordered.length} shapes`);
  editor.emitUi();
  return ids;
}

// ---------------------------------------------------------------------
// Selection queries (results are "not ordered": no click order)
// ---------------------------------------------------------------------
const selectable = (editor: Editor) => editor.store.shapes().filter((s) => !s.isLocked && !editor.isHidden(s));

/** Mod+Shift+A: every unlocked, visible shape that is not selected. */
export function invertSelection(editor: Editor) {
  const ids = invertIds(selectable(editor).map((s) => s.id), editor.selection);
  editor.setTool("select");
  editor.setSelection(ids);
}

/** Mod+Alt+A: unlocked, visible shapes of the same kind as the selection. No-op when nothing is selected. */
export function selectSameType(editor: Editor) {
  if (!editor.selection.size) return;
  const seeds = editor.selectedShapes();
  const pool = selectable(editor);
  const ok = new Set(pool.map((s) => s.id));
  // Locked seeds still name a kind, so they join the pool for the kind lookup only.
  const ids = sameKindIds([...pool, ...seeds.filter((s) => !ok.has(s.id))], seeds.map((s) => s.id)).filter((id) => ok.has(id));
  editor.setTool("select");
  // Group expansion may reach locked or hidden members; leave them out.
  editor.setSelection(expandGroups(editor, ids).filter((id) => ok.has(id)));
}

export function hasFrameSelected(editor: Editor): boolean {
  return editor.selectedShapes().some((s) => s.type === "frame");
}

/** Direct children of the selected frames (unlocked, visible), groups expanded. */
export function selectFrameContents(editor: Editor) {
  const frames = editor.selectedShapes().filter((s) => s.type === "frame");
  if (!frames.length) return;
  const ok = new Set(selectable(editor).map((s) => s.id));
  const ids = frames.flatMap((f) => editor.childrenOf(f.id)).filter((id) => ok.has(id));
  editor.setTool("select");
  editor.setSelection(expandGroups(editor, ids).filter((id) => ok.has(id)));
}

// ---------------------------------------------------------------------
// Lock
// ---------------------------------------------------------------------
export function allLocked(editor: Editor): boolean {
  const shapes = editor.selectedShapes();
  return shapes.length > 0 && shapes.every((s) => s.isLocked);
}

export function toggleLock(editor: Editor) {
  const shapes = editor.selectedShapes();
  if (!shapes.length) return;
  const lock = !shapes.every((s) => s.isLocked);
  editor.store.updateMany(shapes.map((s) => [s.id, { isLocked: lock }] as const));
  editor.toast(lock ? "Locked" : "Unlocked");
  editor.requestRender(false);
}

// ---------------------------------------------------------------------
// Z-order
// ---------------------------------------------------------------------
const isFrame = (s: ShapeRecord | undefined) => s?.type === "frame";

/** Indexes between two keys, rebalancing once when keys collide or grow long. */
function between(editor: Editor, lo: () => string | null, hi: () => string | null, n: number): string[] | null {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const keys = keysBetween(lo(), hi(), n);
      if (keys.every((k) => k.length <= INDEX_SOFT_MAX)) return keys;
    } catch {
      /* equal or out-of-order keys: rebalance and retry */
    }
    editor.rebalanceIndexes();
  }
  return null;
}

/**
 * Move the selection one step forward (dir 1) or backward (-1): past the
 * nearest overlapping shape, or the next shape if none overlap. Frames
 * always draw below other shapes, so each kind moves within its own layer.
 */
export function shiftZ(editor: Editor, dir: 1 | -1) {
  const sel = editor.selectedShapes();
  if (!sel.length) return;
  const patches: Array<[string, RecordPatch]> = [];
  for (const frames of [true, false]) {
    const mine = sel.filter((s) => isFrame(s) === frames);
    if (!mine.length) continue;
    const layer = () => editor.zOrder().filter((id) => isFrame(editor.store.getShape(id)) === frames);
    const ids = new Set(mine.map((s) => s.id));
    const bounds = editor.contentBounds(ids);
    const order = layer();
    const pos = order.map((id, i) => (ids.has(id) ? i : -1)).filter((i) => i >= 0);
    const edge = dir === 1 ? Math.max(...pos) : Math.min(...pos);
    const candidates: number[] = [];
    for (let i = edge + dir; i >= 0 && i < order.length; i += dir) if (!ids.has(order[i]!)) candidates.push(i);
    if (!candidates.length) continue;
    const overlaps = (i: number) => {
      const s = editor.store.getShape(order[i]!);
      const b = s && editor.geom(s).bounds;
      return !!(b && bounds && b.x < bounds.x + bounds.w && b.x + b.w > bounds.x && b.y < bounds.y + bounds.h && b.y + b.h > bounds.y);
    };
    const target = order[candidates.find(overlaps) ?? candidates[0]!]!;
    const neighbour = () => {
      const o = layer().filter((id) => !ids.has(id));
      const t = o.indexOf(target);
      return o[t + dir] ?? null;
    };
    const keyOf = (id: string | null) => (id ? editor.store.getShape(id)?.index ?? null : null);
    const keys = dir === 1
      ? between(editor, () => keyOf(target), () => keyOf(neighbour()), mine.length)
      : between(editor, () => keyOf(neighbour()), () => keyOf(target), mine.length);
    if (!keys) continue;
    mine.forEach((s, i) => patches.push([s.id, { index: keys[i]! }]));
  }
  if (patches.length) editor.store.updateMany(patches);
}

// ---------------------------------------------------------------------
// Align and distribute
// ---------------------------------------------------------------------
export type AlignKind = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Selected shapes that move as units: unlocked, not inside another selected frame. */
function movable(editor: Editor): ShapeRecord[] {
  const sel = new Set(editor.selection);
  return editor.selectedShapes().filter((s) => !s.isLocked && !sel.has(s.parentId));
}

function moveBy(editor: Editor, moves: Array<[ShapeRecord, number, number]>) {
  const patches: Array<[string, RecordPatch]> = [];
  for (const [s, dx, dy] of moves) {
    if (!dx && !dy) continue;
    for (const id of editor.withDescendants([s.id])) {
      const r = editor.store.getShape(id);
      if (r && !r.isLocked) patches.push([id, { x: r.x + dx, y: r.y + dy }]);
    }
  }
  if (patches.length) editor.store.updateMany(patches);
}

export function align(editor: Editor, kind: AlignKind) {
  const shapes = movable(editor);
  if (shapes.length < 2) return;
  const all = unionBoxes(shapes.map((s) => editor.geom(s).bounds))!;
  moveBy(editor, shapes.map((s) => {
    const b = editor.geom(s).bounds;
    switch (kind) {
      case "left": return [s, all.x - b.x, 0];
      case "center": return [s, all.x + all.w / 2 - (b.x + b.w / 2), 0];
      case "right": return [s, all.x + all.w - (b.x + b.w), 0];
      case "top": return [s, 0, all.y - b.y];
      case "middle": return [s, 0, all.y + all.h / 2 - (b.y + b.h / 2)];
      case "bottom": return [s, 0, all.y + all.h - (b.y + b.h)];
    }
  }));
}

/** Equal gaps between shapes, keeping the outermost two in place. */
export function distribute(editor: Editor, axis: "x" | "y") {
  const shapes = movable(editor);
  if (shapes.length < 3) return;
  const items = shapes.map((s) => ({ s, b: editor.geom(s).bounds }));
  const pos = (b: Box) => (axis === "x" ? b.x : b.y);
  const len = (b: Box) => (axis === "x" ? b.w : b.h);
  items.sort((p, q) => pos(p.b) + len(p.b) / 2 - (pos(q.b) + len(q.b) / 2));
  const first = items[0]!.b;
  const last = items[items.length - 1]!.b;
  const span = pos(last) + len(last) - pos(first);
  const total = items.reduce((a, i) => a + len(i.b), 0);
  const gap = (span - total) / (items.length - 1);
  let cursor = pos(first);
  const moves: Array<[ShapeRecord, number, number]> = [];
  for (const { s, b } of items) {
    const d = cursor - pos(b);
    moves.push(axis === "x" ? [s, d, 0] : [s, 0, d]);
    cursor += len(b) + gap;
  }
  moveBy(editor, moves);
}

// ---------------------------------------------------------------------
// Style copy / paste
// ---------------------------------------------------------------------
const STYLE_KEYS = ["color", "fill", "dash", "size", "align", "geo", "kind", "arrowheadStart", "arrowheadEnd"] as const;
const copiedStyles = new WeakMap<Editor, Record<string, unknown>>();

export function copyStyle(editor: Editor) {
  const [s] = editor.selectedShapes();
  if (!s) return;
  const p = s.props as Record<string, unknown>;
  const style: Record<string, unknown> = {};
  for (const k of STYLE_KEYS) if (p[k] !== undefined) style[k] = p[k];
  copiedStyles.set(editor, style);
  editor.toast("Style copied");
  editor.emitUi();
}

export const hasCopiedStyle = (editor: Editor) => copiedStyles.has(editor);

export function pasteStyle(editor: Editor) {
  const style = copiedStyles.get(editor);
  if (!style) return;
  const patches: Array<[string, RecordPatch]> = [];
  for (const s of editor.selectedShapes()) {
    if (s.isLocked) continue;
    const p = s.props as Record<string, unknown>;
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(style)) {
      // Arrow-only keys may be missing on older arrows; geo only fits geo shapes.
      const fits = k in p || (s.type === "arrow" && (k === "kind" || k.startsWith("arrowhead")));
      if (fits && !(k === "geo" && s.type !== "geo")) props[k] = v;
    }
    if (Object.keys(props).length) patches.push([s.id, { props }]);
  }
  if (patches.length) editor.store.updateMany(patches);
  editor.emitUi();
}

// ---------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------
export function hasText(editor: Editor): boolean {
  return editor.selectedShapes().some((s) => !s.isLocked && typeof (s.props as { text?: unknown }).text === "string" && (s.props as { text: string }).text !== "");
}

export function clearContent(editor: Editor) {
  editor.textEditor.stop();
  const patches = editor.selectedShapes()
    .filter((s) => !s.isLocked && typeof (s.props as { text?: unknown }).text === "string")
    .map((s) => [s.id, { props: { text: "" } }] as const);
  if (patches.length) editor.store.updateMany(patches);
}

/** Wrap the selection in a new frame placed behind it. */
export function createFrame(editor: Editor) {
  const shapes = editor.selectedShapes().filter((s) => s.type !== "frame");
  if (!shapes.length) return;
  const b = editor.contentBounds(shapes.map((s) => s.id));
  if (!b) return;
  const pad = 40;
  const frame: ShapeOf<"frame"> = {
    ...editor.baseShape(b.x - pad, b.y - pad),
    type: "frame",
    props: { w: Math.max(1, b.w + pad * 2), h: Math.max(1, b.h + pad * 2), name: "Frame" },
  };
  const sel = new Set(shapes.map((s) => s.id));
  editor.store.transact(() => {
    editor.store.put([frame]);
    // Only shapes not already inside another selected shape join the frame.
    editor.store.updateMany(shapes.filter((s) => !sel.has(s.parentId)).map((s) => [s.id, { parentId: frame.id }] as const));
  });
  editor.setSelection([frame.id]);
}

// ---------------------------------------------------------------------
// Paste at a point
// ---------------------------------------------------------------------
export function insertAt(editor: Editor, records: AnyRecord[], at: Vec): string[] {
  const shapes = records.filter(isShape);
  const boxes = shapes.map((s) => computeGeom(s, () => ({ a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } })).bounds);
  const b = unionBoxes(boxes);
  if (!b) return [];
  return editor.insertRecords(records, at.x - (b.x + b.w / 2), at.y - (b.y + b.h / 2));
}

/** Paste from the system clipboard (menu click). Needs clipboard read permission. */
export async function pasteFromClipboard(editor: Editor, at: Vec) {
  try {
    const clip = navigator.clipboard;
    let html = "", plain = "";
    if (clip?.read) {
      for (const item of await clip.read()) {
        if (!html && item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
        if (!plain && item.types.includes("text/plain")) plain = await (await item.getType("text/plain")).text();
      }
    } else if (clip?.readText) {
      plain = await clip.readText();
    } else throw new Error("no clipboard");
    const res = parseClipboardData(html, plain);
    if (!res) return editor.toast("Clipboard is empty.");
    if (res.kind === "records") insertAt(editor, res.records, at);
    else editor.pasteLines(res.text);
  } catch {
    editor.toast(`Clipboard blocked. Press ${modLabel()}V to paste.`);
  }
}

/** Copy via the browser's copy event, so the normal clipboard path runs. */
export function copySelection(editor: Editor) {
  if (!editor.selection.size) return;
  editor.overlayCanvas.focus({ preventScroll: true });
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  if (!ok) editor.toast(`Press ${modLabel()}C to copy.`);
}

export async function copyAsImage(editor: Editor) {
  const ids = editor.selection.size ? [...editor.selection] : null;
  try {
    const blob = exportPng(editor, ids);
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("unsupported");
    // Pass the promise straight in: Safari needs the write to start inside the click.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob.then((b) => b ?? Promise.reject(new Error("empty"))) })]);
    editor.toast("Image copied");
  } catch {
    editor.toast("Couldn't copy the image. Try Export PNG.");
  }
}

// ---------------------------------------------------------------------
// Links: /app/?item=<shapeId>#<boardId>
// ---------------------------------------------------------------------
export const ITEM_PARAM = "item";

export function itemLink(shapeId: string, loc: { origin: string; pathname: string; hash: string } = location): string {
  return `${loc.origin}${loc.pathname}?${ITEM_PARAM}=${encodeURIComponent(shapeId)}${loc.hash}`;
}

/** Shape id from a link's query string, if well-formed. */
export function readItemParam(search: string): string | null {
  const v = new URLSearchParams(search).get(ITEM_PARAM);
  return v && ShapeId.safeParse(v).success ? v : null;
}

export async function copyLink(editor: Editor) {
  const [first] = editor.selectedShapes();
  const url = first ? itemLink(first.id) : location.href;
  try {
    await navigator.clipboard.writeText(url);
    editor.toast("Link copied");
  } catch {
    editor.toast("Couldn't copy the link.");
  }
}

/** Select and show a linked item once the board has loaded. */
export function focusItem(editor: Editor, id: string): boolean {
  const s = editor.store.getShape(id);
  if (!s) return false;
  editor.setSelection(expandGroups(editor, [id]));
  const b = editor.contentBounds(editor.selection);
  if (b) editor.showBox(b);
  return true;
}

// ---------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------
const TYPE_LABEL: Record<string, string> = {
  sticky: "Sticky note", text: "Text", geo: "Shape", arrow: "Connector", draw: "Drawing", frame: "Frame",
};

/** Quote a CSV cell. Leading = + - @ get a ' so spreadsheets don't run them as formulas. */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(editor: Editor, ids: Iterable<string> | null): string {
  const set = ids ? editor.withDescendants(ids) : new Set(editor.zOrder());
  const rows: Array<Array<string | number>> = [["Type", "Text", "Color", "Frame", "X", "Y", "Width", "Height"]];
  for (const id of editor.sortByZ(set)) {
    const s = editor.store.getShape(id);
    if (!s || editor.isHidden(s)) continue;
    const p = s.props as { text?: string; name?: string; color?: string };
    const parent = editor.store.getShape(s.parentId);
    const frameName = parent?.type === "frame" ? parent.props.name || "Frame" : "";
    const b = editor.geom(s).bounds;
    const r = (n: number) => Math.round(n);
    rows.push([TYPE_LABEL[s.type] ?? s.type, p.text ?? p.name ?? "", p.color ?? "", frameName, r(b.x), r(b.y), r(b.w), r(b.h)]);
  }
  // BOM so Excel reads UTF-8.
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------
// Templates (this browser only, localStorage)
// ---------------------------------------------------------------------
const TEMPLATE_KEY = "lilboardz.templates.v1";
const MAX_TEMPLATES = 50;
const MAX_TEMPLATE_CHARS = 1_000_000;

export interface Template {
  id: string;
  name: string;
  records: AnyRecord[];
}

interface StoredTemplate { id: string; name: string; data: string }

function readStored(): StoredTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((t): t is StoredTemplate =>
      !!t && typeof t.id === "string" && typeof t.name === "string" && typeof t.data === "string");
  } catch {
    return [];
  }
}

export function listTemplates(): Array<{ id: string; name: string }> {
  return readStored().map(({ id, name }) => ({ id, name: name.slice(0, 80) }));
}

export function loadTemplate(id: string): AnyRecord[] | null {
  const t = readStored().find((x) => x.id === id);
  if (!t) return null;
  try {
    return parseClipboardPayload(JSON.parse(t.data));
  } catch {
    return null;
  }
}

function templateName(records: AnyRecord[], count: number): string {
  for (const r of records) {
    if (!isShape(r)) continue;
    const p = r.props as { text?: unknown; name?: unknown };
    const t = typeof p.text === "string" && p.text.trim() ? p.text : typeof p.name === "string" ? p.name : "";
    const line = t.trim().split(/\r?\n/)[0]?.trim();
    if (line) return line.slice(0, 40);
  }
  return `Template ${count + 1}`;
}

export function saveTemplate(editor: Editor): boolean {
  const records = editor.collectRecords(editor.selection);
  if (!records.length) return false;
  const data = serializeClipboard(records);
  if (data.length > MAX_TEMPLATE_CHARS) {
    editor.toast("Selection is too big for a template.");
    return false;
  }
  const list = readStored();
  const t = { id: createShapeId().slice(6), name: templateName(records, list.length), data };
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify([t, ...list].slice(0, MAX_TEMPLATES)));
  } catch {
    editor.toast("Couldn't save the template. Browser storage is full.");
    return false;
  }
  editor.toast(`Saved template "${t.name}"`);
  return true;
}

export function deleteTemplate(id: string) {
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(readStored().filter((t) => t.id !== id)));
  } catch {
    /* ignore */
  }
}

export function insertTemplate(editor: Editor, id: string, at: Vec) {
  const recs = loadTemplate(id);
  if (!recs?.length) return editor.toast("This template can't be opened.");
  insertAt(editor, recs, at);
}

// ---------------------------------------------------------------------
// Shortcut labels (Mac glyphs, Ctrl+ elsewhere)
// ---------------------------------------------------------------------
export type Key = "mod" | "alt" | "shift" | string;

let mac: boolean | null = null;
export function setMacForTests(v: boolean | null) {
  mac = v;
}
export const isMacNow = (): boolean =>
  mac ?? (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));

export function modLabel(): string {
  return isMacNow() ? "⌘" : "Ctrl+";
}

export function shortcutLabel(keys: Key[]): string {
  const m = isMacNow();
  const name = (k: Key) => {
    if (k === "mod") return m ? "⌘" : "Ctrl";
    if (k === "alt") return m ? "⌥" : "Alt";
    if (k === "shift") return m ? "⇧" : "Shift";
    if (k === "Backspace") return m ? "⌫" : "Backspace";
    if (k === "Delete") return m ? "⌦" : "Del";
    return k;
  };
  return m ? keys.map(name).join("") : keys.map(name).join("+");
}

// ---------------------------------------------------------------------
// Keyboard shortcuts for these commands
// ---------------------------------------------------------------------
/** Handles a keydown aimed at the board. Returns true if it ran a command. */
export function handleCommandKey(editor: Editor, e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  const code = e.code;
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
    return true;
  };
  const has = editor.selection.size > 0;
  if (mod) {
    // "A" by key (AZERTY keeps working); Mac Option+A types "å", so the Alt variant also accepts the code.
    const isA = e.key.toLowerCase() === "a" || (e.altKey && code === "KeyA");
    if (isA && !(e.altKey && e.shiftKey)) {
      if (e.altKey) return run(() => selectSameType(editor));
      if (e.shiftKey) return run(() => invertSelection(editor));
      return run(() => editor.selectAll());
    }
    if (e.altKey && e.shiftKey && code === "KeyC") return has ? run(() => void copyLink(editor)) : false;
    if (e.altKey && !e.shiftKey && code === "KeyC") return has ? run(() => copyStyle(editor)) : false;
    if (e.altKey && !e.shiftKey && code === "KeyV") return run(() => pasteStyle(editor));
    if (e.altKey) return false;
    if (e.shiftKey && code === "KeyC") return has ? run(() => void copyAsImage(editor)) : false;
    if (code === "KeyG") return run(() => (e.shiftKey ? ungroup(editor) : group(editor)));
    if (e.shiftKey && code === "KeyL") return run(() => toggleLock(editor));
    if (!e.shiftKey && code === "Backspace") return has ? run(() => clearContent(editor)) : false;
    if (!e.shiftKey && code === "BracketRight") return run(() => shiftZ(editor, 1));
    if (!e.shiftKey && code === "BracketLeft") return run(() => shiftZ(editor, -1));
    return false;
  }
  // R3-01: move to keymap
  if (!e.altKey && !e.shiftKey && !e.repeat && e.key.toLowerCase() === "l") {
    return canConnect(editor) || tooManyToConnect(editor) ? run(() => void connectShapes(editor)) : false;
  }
  if (e.shiftKey && has && editor.turnable().length) {
    // Rotate & flip: Shift+R / Alt+Shift+R turn 90°, Shift+H / Shift+V mirror.
    if (code === "KeyR") return run(() => editor.rotateSelection(e.altKey ? -90 : 90));
    if (!e.altKey && code === "KeyH") return run(() => editor.flipSelection("horizontal"));
    if (!e.altKey && code === "KeyV") return run(() => editor.flipSelection("vertical"));
  }
  if (e.altKey && has) {
    const alignKeys: Record<string, AlignKind> = {
      KeyA: "left", KeyH: "center", KeyD: "right", KeyW: "top", KeyV: "middle", KeyS: "bottom",
    };
    if (e.shiftKey && code === "KeyH") return run(() => distribute(editor, "x"));
    if (e.shiftKey && code === "KeyV") return run(() => distribute(editor, "y"));
    const a = !e.shiftKey ? alignKeys[code] : undefined;
    if (a) return run(() => align(editor, a));
  }
  return false;
}
