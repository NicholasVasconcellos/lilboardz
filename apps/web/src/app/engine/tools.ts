/** Pointer interactions for each tool. Each drag is one undo step. */
import { getShapeDef } from "@open-board/shapes";
import { expandGroupsSelectable } from "./commands";
import { ACTIVITY_MIN_H, ACTIVITY_MIN_W, DEFAULT_PAGE_ID, JOINCARD_MIN, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import { POINTER_MODS } from "@open-board/schema/keymap";
import type { RecordPatch, UndoStep } from "../store";
import type { Box, Vec } from "./camera";
import type { Editor, HandleId, Interaction, PointerInfo, SelectionSnapshot } from "./editor";
import { MAX_ROUTE_LANES, beginSegmentDrag, laneIsX, lanesFromPage, lanesToPage, mapLanes, type ManualRoute } from "@open-board/schema";
import { bendFromDrag, midpointAnchorNear, newArrowProps, segmentOf, slideAnchor } from "./arrows";
import { boundsOfPoints, boxCenter, dist, distToPolyline, rotateAround, unionBoxes } from "./geom";
import { snapBox } from "./snapping";
import { keepsAspect } from "./shapes";
import { normalizeRotation, pivotOf, rotatePatches, snapAngle, type Turnable } from "./transform";
import { FONT_SIZE, ACTIVE_THEME } from "./theme";

const SNAP_PX = 8;
const dragThreshold = (e: PointerInfo) => (e.pointerType === "touch" ? 6 : 4);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Undo an interaction's writes without leaving a redo entry. Only rolls back
 * if the interaction actually added to the undo stack, so cancelling a drag
 * that wrote nothing never undoes the user's previous action.
 */
function rollback(editor: Editor, step: UndoStep) {
  editor.store.rollbackStep(step);
}

// ---------------------------------------------------------------------
export class PanInteraction implements Interaction {
  private last: Vec;
  constructor(private editor: Editor, start: PointerInfo) {
    this.last = start.screen;
  }
  move(e: PointerInfo) {
    const { editor } = this;
    const c = editor.camera;
    editor.setCamera({ x: c.x + (e.screen.x - this.last.x) / c.z, y: c.y + (e.screen.y - this.last.y) / c.z, z: c.z });
    this.last = e.screen;
  }
  up() {}
  cancel() {}
}

// ---------------------------------------------------------------------
/** Waits for the drag threshold, then hands off to another interaction. */
export class PointingInteraction implements Interaction {
  inner: Interaction | null = null;
  constructor(
    private editor: Editor,
    private start: PointerInfo,
    private onDrag: (start: PointerInfo) => Interaction | null,
    private onClick: (e: PointerInfo) => void,
  ) {}
  move(e: PointerInfo) {
    if (!this.inner) {
      if (dist(e.screen, this.start.screen) < dragThreshold(e)) return;
      this.inner = this.onDrag(this.start);
      this.editor.hoverId = null;
    }
    this.inner?.move(e);
  }
  up(e: PointerInfo) {
    if (this.inner) this.inner.up(e);
    else this.onClick(e);
  }
  cancel() {
    this.inner?.cancel();
  }
}

// ---------------------------------------------------------------------
export class TranslateInteraction implements Interaction {
  private ids: Set<string>;
  private topLevel: Set<string>;
  private start = new Map<string, Vec>();
  private initBounds: Box | null;
  private step: UndoStep;
  private large: boolean;
  private snapTargets: Box[] | null = null;
  private delta: Vec = { x: 0, y: 0 };

  constructor(private editor: Editor, private origin: PointerInfo) {
    const { store } = editor;
    this.step = store.beginStep();
    this.topLevel = new Set([...editor.selection].filter((id) => !store.getShape(id)?.isLocked));
    this.ids = editor.withDescendants(this.topLevel);
    const boxes: Box[] = [];
    for (const id of this.ids) {
      const s = store.getShape(id)!;
      this.start.set(id, { x: s.x, y: s.y });
      if (s.type !== "arrow") boxes.push(boundsOfPoints(editor.geom(s).outline));
    }
    this.initBounds = unionBoxes(boxes);
    this.large = this.ids.size > 150;
    // Arrows moved without their targets let go of them.
    const unbind: string[] = [];
    const freeze: Array<[string, RecordPatch]> = [];
    for (const id of this.ids) {
      const s = store.getShape(id);
      if (s?.type !== "arrow") continue;
      const [a, b] = editor.geom(s).outline as [Vec, Vec];
      const props: Record<string, unknown> = {};
      for (const bnd of editor.bindingsOf(id)) {
        if (this.ids.has(bnd.toId)) continue;
        const p = bnd.terminal === "start" ? a : b;
        props[bnd.terminal] = { x: p.x - s.x, y: p.y - s.y };
        unbind.push(bnd.id);
      }
      if (Object.keys(props).length) freeze.push([id, { props }]);
    }
    if (unbind.length) {
      store.transact(() => {
        store.updateMany(freeze);
        store.delete(unbind);
      });
    }
  }

  private targets(): Box[] {
    if (this.snapTargets) return this.snapTargets;
    const { editor } = this;
    const out: Box[] = [];
    for (const id of editor.spatial.query(editor.viewport)) {
      if (this.ids.has(id)) continue;
      const s = editor.store.getShape(id);
      if (!s || s.type === "arrow" || s.type === "draw") continue;
      out.push(boundsOfPoints(editor.geom(s).outline));
      if (out.length > 2000) break;
    }
    return (this.snapTargets = out);
  }

  move(e: PointerInfo) {
    const { editor } = this;
    let dx = e.page.x - this.origin.page.x;
    let dy = e.page.y - this.origin.page.y;
    if (e[POINTER_MODS.axisLock]) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    editor.guides = [];
    if (!e[POINTER_MODS.noSnap] && this.initBounds && editor.prefs.get().snapping) {
      const b = this.initBounds;
      const snap = snapBox({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, this.targets(), SNAP_PX / editor.camera.z);
      dx += snap.dx;
      dy += snap.dy;
      editor.guides = snap.guides;
    }
    this.delta = { x: dx, y: dy };
    if (this.large) {
      editor.transient = { ids: this.ids, dx, dy };
      editor.requestRender();
      return;
    }
    this.apply(dx, dy);
  }

  private apply(dx: number, dy: number) {
    const patches: Array<[string, RecordPatch]> = [];
    for (const [id, p] of this.start) patches.push([id, { x: p.x + dx, y: p.y + dy }]);
    this.editor.store.updateMany(patches, { merge: this.step });
  }

  up() {
    const { editor } = this;
    if (this.large) {
      editor.transient = null;
      this.apply(this.delta.x, this.delta.y);
    }
    // Reparent moved shapes into (or out of) frames.
    const patches = editor.reparentPatches(this.topLevel, this.ids);
    if (patches.length) editor.store.updateMany(patches, { merge: this.step });
    editor.guides = [];
  }

  cancel() {
    this.editor.transient = null;
    this.editor.guides = [];
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
/**
 * Free rotate (from the right-click menu): no button held, the selection follows the
 * pointer around its center. Snaps to every 45° (Shift: every 15°). A click commits
 * (the editor calls up()), Esc cancels.
 */
export class FreeRotateInteraction implements Interaction {
  readonly pivot: Vec;
  pointer: Vec;
  /** Shown angle: the shape's own rotation (one shape) or the turn so far (several). */
  angle: number;
  private items: Turnable[];
  private base: number;
  private a0: number;
  private step: UndoStep;
  constructor(private editor: Editor, at: Vec) {
    this.step = editor.store.beginStep();
    this.items = editor.turnable();
    this.pivot = pivotOf(this.items);
    this.base = this.items.length === 1 ? this.items[0]!.rec.rotation : 0;
    this.angle = normalizeRotation(this.base);
    // Start from where the pointer is, so nothing jumps until it moves.
    this.pointer = dist(at, this.pivot) > 1 ? at : { x: this.pivot.x + 100, y: this.pivot.y };
    this.a0 = Math.atan2(this.pointer.y - this.pivot.y, this.pointer.x - this.pivot.x);
  }
  move(e: PointerInfo) {
    this.pointer = e.page;
    const a = Math.atan2(e.page.y - this.pivot.y, e.page.x - this.pivot.x);
    const target = snapAngle(this.base + a - this.a0, { fine: e[POINTER_MODS.fineRotate] });
    this.angle = normalizeRotation(target);
    this.editor.store.updateMany(rotatePatches(this.items, target - this.base, this.pivot), { merge: this.step });
  }
  up(_e?: PointerInfo) {}
  cancel() {
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
interface Snap {
  rec: ShapeRecord;
  box: Box;
  rotation: number;
  outline: Vec[];
}

function snapshot(editor: Editor): Snap[] {
  return editor.selectedShapes().filter((s) => !s.isLocked).map((rec) => {
    const g = editor.geom(rec);
    return { rec, box: g.box, rotation: g.rotation, outline: g.outline };
  });
}

/** Patch that places a shape's pre-rotation box at `nb` (w/h already scaled). */
function placePatch(snap: Snap, nb: Box, flipX: boolean, flipY: boolean, rotation?: number): RecordPatch {
  const { rec, box } = snap;
  const w = Math.max(1, nb.w);
  const h = Math.max(1, nb.h);
  const extra: RecordPatch = rotation === undefined ? {} : { rotation };
  switch (rec.type) {
    case "sticky":
    case "geo":
    case "frame":
    case "icon":
    case "emoji":
    case "gif":
    case "embed":
      return { ...extra, x: nb.x, y: nb.y, props: { w, h } };
    case "text":
      return { ...extra, x: nb.x, y: nb.y + (nb.h - box.h) / 2, props: { w, autoSize: false } };
    case "draw": {
      const points = rec.props.points.map(([px, py, pr]) => {
        let u = box.w ? (rec.x + px - box.x) / box.w : 0.5;
        let v = box.h ? (rec.y + py - box.y) / box.h : 0.5;
        if (flipX) u = 1 - u;
        if (flipY) v = 1 - v;
        return [round2(u * (box.w ? w : 0)), round2(v * (box.h ? h : 0)), pr] as [number, number, number];
      });
      return { ...extra, x: nb.x, y: nb.y, props: { points } };
    }
    case "activity":
    case "joincard": {
      const min = minSize(rec)!;
      return { ...extra, x: nb.x, y: nb.y, props: { w: Math.max(min.w, w), h: Math.max(min.h, h) } };
    }
    case "arrow":
      return {};
  }
}

/** Smallest box a shape may be resized to (cards), or null for no minimum. */
export function minSize(rec: ShapeRecord): { w: number; h: number } | null {
  if (rec.type === "activity") return { w: ACTIVITY_MIN_W, h: ACTIVITY_MIN_H };
  if (rec.type === "joincard") return { w: JOINCARD_MIN, h: JOINCARD_MIN };
  return null;
}

export class ResizeInteraction implements Interaction {
  private snaps: Snap[];
  private frame: { box: Box; rotation: number };
  private step: UndoStep;
  constructor(private editor: Editor, private handle: HandleId) {
    this.step = editor.store.beginStep();
    const f = editor.selectionFrame()!;
    this.frame = { box: f.box, rotation: f.rotation };
    this.snaps = snapshot(editor);
  }

  move(e: PointerInfo) {
    const { box, rotation } = this.frame;
    const C = boxCenter(box);
    const p = rotateAround(e.page, C, -rotation);
    const h = this.handle;
    const hasW = h.includes("w"), hasE = h.includes("e"), hasN = h.includes("n"), hasS = h.includes("s");
    const ax = hasW ? box.x + box.w : box.x;
    const ex = hasW ? box.x : box.x + box.w;
    const ay = hasN ? box.y + box.h : box.y;
    const ey = hasN ? box.y : box.y + box.h;
    let sx = hasW || hasE ? (box.w ? (p.x - ax) / (ex - ax) : 1) : 1;
    let sy = hasN || hasS ? (box.h ? (p.y - ay) / (ey - ay) : 1) : 1;
    const corner = (hasW || hasE) && (hasN || hasS);
    const keepAspect = corner && (e[POINTER_MODS.keepAspect] || this.snaps.some((s) => keepsAspect(s.rec)));
    if (keepAspect) {
      const s = Math.max(Math.abs(sx), Math.abs(sy));
      sx = Math.sign(sx || 1) * s;
      sy = Math.sign(sy || 1) * s;
    }
    const minS = 1 / Math.max(box.w, box.h, 1);
    if (Math.abs(sx) < minS) sx = minS * Math.sign(sx || 1);
    if (Math.abs(sy) < minS) sy = minS * Math.sign(sy || 1);
    // Cards have a minimum size: clamp the scale so the anchored edge stays put.
    const min = this.snaps.length === 1 ? minSize(this.snaps[0]!.rec) : null;
    if (min && box.w && box.h) {
      if (Math.abs(sx) * box.w < min.w) sx = (min.w / box.w) * Math.sign(sx || 1);
      if (Math.abs(sy) * box.h < min.h) sy = (min.h / box.h) * Math.sign(sy || 1);
    }
    const X = (x: number) => ax + (x - ax) * sx;
    const Y = (y: number) => ay + (y - ay) * sy;
    const patches: Array<[string, RecordPatch]> = [];
    if (this.snaps.length === 1) {
      const snap = this.snaps[0]!;
      const x0 = X(box.x), x1 = X(box.x + box.w), y0 = Y(box.y), y1 = Y(box.y + box.h);
      const nbLocal = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      const cp = rotateAround(boxCenter(nbLocal), C, rotation);
      const nb = { x: cp.x - nbLocal.w / 2, y: cp.y - nbLocal.h / 2, w: nbLocal.w, h: nbLocal.h };
      patches.push([snap.rec.id, placePatch(snap, nb, sx < 0, sy < 0)]);
    } else {
      for (const snap of this.snaps) {
        if (snap.rec.type === "arrow") {
          const [a, b] = snap.outline as [Vec, Vec];
          const na = { x: X(a.x), y: Y(a.y) };
          const nbp = { x: X(b.x), y: Y(b.y) };
          const props: Record<string, unknown> = { start: { x: 0, y: 0 }, end: { x: nbp.x - na.x, y: nbp.y - na.y } };
          if (snap.rec.props.route) {
            // Scale a hand-edited route's lanes with the selection.
            const abs = lanesToPage(snap.rec.props.route, { x: snap.rec.x, y: snap.rec.y });
            props.route = lanesFromPage(mapLanes(abs, X, Y), na);
          }
          patches.push([snap.rec.id, { x: na.x, y: na.y, props }]);
          continue;
        }
        const c = boxCenter(snap.box);
        const nc = { x: X(c.x), y: Y(c.y) };
        const w = snap.box.w * Math.abs(sx);
        const hh = snap.box.h * Math.abs(sy);
        patches.push([snap.rec.id, placePatch(snap, { x: nc.x - w / 2, y: nc.y - hh / 2, w, h: hh }, sx < 0, sy < 0)]);
      }
    }
    this.editor.store.updateMany(patches, { merge: this.step });
  }
  up() {}
  cancel() {
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
/** Snap distance (screen px) for sliding a contact back onto a side midpoint. */
const MIDPOINT_SNAP_PX = 10;
/** How far (screen px) outside the bound shape a sliding end stays attached. */
const SLIDE_KEEP_PX = 24;

/**
 * Shared logic for moving an arrow terminal with binding. A new target gets the
 * nearest side midpoint. Dragging on or near `slideOn` (the shape the end was
 * bound to when the drag began) slides the contact point along its outline.
 */
function setArrowTerminal(editor: Editor, arrowId: string, terminal: "start" | "end", p: Vec, allowBind: boolean, step: UndoStep, slideOn: string | null = null) {
  const { store } = editor;
  const arrow = store.getShape(arrowId);
  if (arrow?.type !== "arrow") return;
  let target = allowBind ? editor.bindableAt(p, arrowId) : null;
  if (allowBind && !target && slideOn) {
    // Keep hold of the shape while the pointer runs just outside its edge.
    const s = store.getShape(slideOn);
    if (s && distToPolyline(p, editor.geom(s).outline, true) <= SLIDE_KEEP_PX / editor.camera.z) target = s;
  }
  editor.bindHintId = target?.id ?? null;
  const existing = editor.bindingsOf(arrowId).find((b) => b.terminal === terminal);
  store.transact(() => {
    // Moving an end re-routes automatically (a hand-edited route no longer fits).
    store.update(arrowId, { props: { [terminal]: { x: p.x - arrow.x, y: p.y - arrow.y }, route: undefined } });
    if (existing && existing.toId !== target?.id) store.delete([existing.id]);
    if (target && existing?.toId !== target.id) {
      store.put([editor.makeBinding(arrowId, terminal, target.id, midpointAnchorNear(editor.geom(target), p))]);
    } else if (target && existing) {
      // The shape it was already on slides; any other shape follows the nearest side midpoint.
      const g = editor.geom(target);
      const anchor = target.id === slideOn ? slideAnchor(g, p, MIDPOINT_SNAP_PX / editor.camera.z) : midpointAnchorNear(g, p);
      const same = existing.isPrecise && existing.normalizedAnchor.x === anchor.x && existing.normalizedAnchor.y === anchor.y;
      if (!same) store.put([{ ...existing, normalizedAnchor: anchor, isPrecise: true }]);
    }
  }, { merge: step });
}

export class ArrowHandleInteraction implements Interaction {
  private step: UndoStep;
  /** Shape this end was bound to when the drag began: dragging over it slides the contact. */
  private boundTo: string | null;
  /** Tip minus grab point, when grabbed away from the tip (the "+"): the end keeps that offset. */
  private offset: Vec | null = null;
  constructor(private editor: Editor, private arrowId: string, private terminal: "start" | "end", grab?: Vec) {
    this.step = editor.store.beginStep();
    this.boundTo = editor.bindingsOf(arrowId).find((b) => b.terminal === terminal)?.toId ?? null;
    const arrow = editor.store.getShape(arrowId);
    if (grab && arrow?.type === "arrow") {
      const [a, b] = editor.geom(arrow).outline as [Vec, Vec];
      const tip = terminal === "end" ? b : a;
      this.offset = { x: tip.x - grab.x, y: tip.y - grab.y };
    }
  }
  move(e: PointerInfo) {
    const allowBind = !e[POINTER_MODS.noBind];
    let p = e.page;
    // Loose drag keeps the grab offset; over a shape the pointer decides where the end binds.
    if (this.offset && !(allowBind && this.editor.bindableAt(e.page, this.arrowId))) p = { x: p.x + this.offset.x, y: p.y + this.offset.y };
    setArrowTerminal(this.editor, this.arrowId, this.terminal, p, allowBind, this.step, this.boundTo);
  }
  up() {
    this.editor.bindHintId = null;
  }
  cancel() {
    this.editor.bindHintId = null;
    rollback(this.editor, this.step);
  }
}

/**
 * Drag one segment of an elbow arrow sideways. Its neighbours stretch to stay
 * connected and the ends stay attached; dragging the first or last segment
 * adds a short jog at that end. Stored as a manual route (`props.route`).
 */
export class ElbowSegmentInteraction implements Interaction {
  private step: UndoStep;
  private drag: { route: ManualRoute; lane: number } | null = null;
  constructor(private editor: Editor, private arrowId: string, seg: number) {
    this.step = editor.store.beginStep();
    const arrow = editor.store.getShape(arrowId);
    const path = arrow?.type === "arrow" ? editor.geom(arrow).path : undefined;
    const drag = path ? beginSegmentDrag(path, seg) : null;
    // Routes have a cap on inner segments (each end-segment drag adds a jog).
    this.drag = drag && drag.route.lanes.length <= MAX_ROUTE_LANES ? drag : null;
  }
  move(e: PointerInfo) {
    const { editor, drag } = this;
    const arrow = editor.store.getShape(this.arrowId);
    if (!drag || arrow?.type !== "arrow") return;
    const lanes = [...drag.route.lanes];
    lanes[drag.lane] = laneIsX(drag.route.axis, drag.lane) ? e.page.x : e.page.y;
    const route = lanesFromPage({ axis: drag.route.axis, lanes }, { x: arrow.x, y: arrow.y });
    editor.store.transact(() => editor.store.update(this.arrowId, { props: { route } }), { merge: this.step });
  }
  up() {}
  cancel() {
    rollback(this.editor, this.step);
  }
}

/** Drag an arrow's bend handle: curve it, or slide an elbow's middle segment. */
export class ArrowBendInteraction implements Interaction {
  private step: UndoStep;
  constructor(private editor: Editor, private arrowId: string) {
    this.step = editor.store.beginStep();
  }
  move(e: PointerInfo) {
    const { editor } = this;
    const arrow = editor.store.getShape(this.arrowId);
    if (arrow?.type !== "arrow") return;
    const g = editor.geom(arrow);
    const [a, b] = g.outline as [Vec, Vec];
    const props = bendFromDrag(arrow.props.kind, a, b, e.page, g.ends?.da, g.ends?.db, g.ends?.boxes);
    editor.store.transact(() => editor.store.update(this.arrowId, { props }), { merge: this.step });
  }
  up() {}
  cancel() {
    rollback(this.editor, this.step);
  }
}

export class ArrowCreateInteraction implements Interaction {
  private arrowId: string | null = null;
  private step: UndoStep;
  constructor(private editor: Editor, private start: PointerInfo) {
    this.step = editor.store.beginStep();
  }

  private create(endPage: Vec) {
    const { editor } = this;
    const p = this.start.page;
    const arrow = {
      ...editor.baseShape(p.x, p.y),
      type: "arrow",
      props: {
        ...editor.styleProps("arrow"),
        start: { x: 0, y: 0 }, end: { x: endPage.x - p.x, y: endPage.y - p.y }, bend: 0, text: "",
      },
    } as ShapeOf<"arrow">;
    const target = this.start[POINTER_MODS.noBind] ? null : editor.bindableAt(p);
    editor.store.transact(() => {
      editor.store.put([arrow]);
      if (target) editor.store.put([editor.makeBinding(arrow.id, "start", target.id, midpointAnchorNear(editor.geom(target), p))]);
    }, { merge: this.step });
    this.arrowId = arrow.id;
  }

  move(e: PointerInfo) {
    if (!this.arrowId) {
      if (dist(e.screen, this.start.screen) < dragThreshold(e)) return;
      this.create(e.page);
    }
    setArrowTerminal(this.editor, this.arrowId!, "end", e.page, !e[POINTER_MODS.noBind], this.step);
  }

  up() {
    const { editor } = this;
    editor.bindHintId = null;
    if (!this.arrowId) {
      const p = this.start.page;
      this.create({ x: p.x + 160 / Math.max(editor.camera.z, 0.5), y: p.y });
    }
    const id = this.arrowId!;
    editor.setTool("select");
    editor.setSelection([id]);
  }

  cancel() {
    this.editor.bindHintId = null;
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
export class DrawInteraction implements Interaction {
  private id: string;
  private origin: Vec;
  private points: Array<[number, number, number]>;
  private step: UndoStep;
  constructor(private editor: Editor, start: PointerInfo) {
    this.step = editor.store.beginStep();
    this.origin = start.page;
    this.points = [[0, 0, start.pressure]];
    const { color, size } = editor.typeStyles.draw;
    const shape: ShapeOf<"draw"> = {
      ...editor.baseShape(start.page.x, start.page.y),
      type: "draw",
      props: { points: [...this.points], color, size, isHighlighter: false, isComplete: false },
    };
    this.id = shape.id;
    editor.store.put([shape], { merge: this.step });
  }
  move(e: PointerInfo) {
    const pts = e.coalesced.length ? e.coalesced : [e.page];
    const minD = 0.75 / this.editor.camera.z;
    if (e[POINTER_MODS.straightLine]) {
      const first = this.points[0]!;
      this.points = [first, [round2(e.page.x - this.origin.x), round2(e.page.y - this.origin.y), e.pressure]];
    } else {
      for (const p of pts) {
        const last = this.points[this.points.length - 1]!;
        const x = round2(p.x - this.origin.x);
        const y = round2(p.y - this.origin.y);
        if (Math.hypot(x - last[0], y - last[1]) < minD) continue;
        if (this.points.length >= 19_999) break;
        this.points.push([x, y, e.pressure]);
      }
    }
    this.editor.store.update(this.id, { props: { points: [...this.points] } }, { merge: this.step });
  }
  up() {
    // Normalize so points start at the shape's top-left.
    let minX = Infinity, minY = Infinity;
    for (const [x, y] of this.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
    }
    const points = this.points.map(([x, y, p]) => [round2(x - minX), round2(y - minY), p] as [number, number, number]);
    this.editor.store.update(
      this.id,
      { x: this.origin.x + minX, y: this.origin.y + minY, props: { points, isComplete: true } },
      { merge: this.step },
    );
  }
  cancel() {
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
export class EraseInteraction implements Interaction {
  private last: Vec;
  constructor(private editor: Editor, start: PointerInfo) {
    this.last = start.page;
    this.hit(start.page);
  }
  private hit(p: Vec) {
    const s = this.editor.getShapeAt(p, { margin: 6 });
    if (s && !this.editor.faded.has(s.id)) {
      this.editor.faded.add(s.id);
      this.editor.requestRender();
    }
  }
  move(e: PointerInfo) {
    // Sample along the segment so fast swipes don't skip shapes.
    const step = 6 / this.editor.camera.z;
    const d = dist(this.last, e.page);
    const n = Math.max(1, Math.ceil(d / step));
    for (let i = 1; i <= n; i++) {
      this.hit({ x: this.last.x + ((e.page.x - this.last.x) * i) / n, y: this.last.y + ((e.page.y - this.last.y) * i) / n });
    }
    this.last = e.page;
  }
  up() {
    const ids = [...this.editor.faded];
    this.editor.faded.clear();
    this.editor.deleteShapes(ids);
  }
  cancel() {
    this.editor.faded.clear();
    this.editor.requestRender();
  }
}

// ---------------------------------------------------------------------
export type MarqueeMode = "replace" | "add" | "subtract";

/** Selection a marquee gives: `before` is the selection at pointer down, `hits` the boxed ids. */
export function marqueeResult(before: readonly string[], hits: readonly string[], mode: MarqueeMode): string[] {
  if (mode === "replace") return [...hits];
  if (mode === "add") return [...new Set([...before, ...hits])];
  const drop = new Set(hits);
  return before.filter((id) => !drop.has(id));
}

/** Alt subtracts (and wins); Shift or the platform toggle key adds. */
export const marqueeMode = (e: PointerInfo): MarqueeMode =>
  e[POINTER_MODS.marqueeSubtract] ? "subtract" : e[POINTER_MODS.addToSelection] || e[POINTER_MODS.toggleSelect] ? "add" : "replace";

export class MarqueeInteraction implements Interaction {
  /** Selection right after pointer down, restored on cancel. */
  private atDown: SelectionSnapshot;
  /**
   * @param before selection at pointer down, before a plain click cleared it.
   * The mode follows the keys on every move, so pressing or releasing one mid-drag applies.
   */
  constructor(private editor: Editor, private start: PointerInfo, private before: SelectionSnapshot = editor.selectionSnapshot()) {
    this.atDown = editor.selectionSnapshot();
  }
  move(e: PointerInfo) {
    const a = this.start.page;
    const b = e.page;
    const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    this.editor.marquee = box;
    const hits = expandGroupsSelectable(this.editor, this.editor.shapesInBox(box));
    const mode = marqueeMode(e);
    const result = marqueeResult(this.before.ids, hits, mode);
    // Add/subtract: ids kept from the pointer-down selection keep their click order and "picked"
    // status, even after a mid-drag mode switch took them out and put them back. Boxed ids and a
    // replace result are never picked.
    this.editor.restoreSelection({ ids: result, picked: mode === "replace" ? [] : this.before.picked });
  }
  up() {
    this.editor.marquee = null;
  }
  cancel() {
    this.editor.marquee = null;
    this.editor.restoreSelection(this.atDown);
  }
}

// ---------------------------------------------------------------------
export type BoxTool = "sticky" | "text" | "geo" | "frame";

export const isBoxTool = (t: string): t is BoxTool => t === "sticky" || t === "text" || t === "geo" || t === "frame";

/** Size and spot a click (no drag) places a new shape at, centred on `p`. */
export function defaultBox(editor: Editor, kind: BoxTool, p: Vec): Box {
  if (kind === "sticky") {
    const { w, h } = editor.typeStyles.sticky;
    return { x: p.x - w / 2, y: p.y - h / 2, w, h };
  }
  if (kind === "text") {
    const t = editor.typeStyles.text;
    const lh = (t.fontSize ?? FONT_SIZE[t.size]) * ACTIVE_THEME.typography.text.lineHeight;
    return { x: p.x, y: p.y - lh / 2 - 4, w: 20, h: lh };
  }
  if (kind === "frame") {
    const z = editor.camera.z;
    const w = 640 / Math.max(z, 0.5), h = 400 / Math.max(z, 0.5);
    return { x: p.x - w / 2, y: p.y - h / 2, w, h };
  }
  const [w, h] = editor.geoSize(editor.styles.geo);
  return { x: p.x - w / 2, y: p.y - h / 2, w, h };
}

type BaseFields = ReturnType<Editor["baseShape"]>;

/** The record a box tool creates in box `b`, with the current styles. */
export function buildBoxShape(editor: Editor, kind: BoxTool, b: Box, dragged: boolean, base: BaseFields): ShapeRecord {
  switch (kind) {
    case "sticky":
      return { ...base, type: "sticky", props: { ...editor.styleProps("sticky"), text: "" } } as ShapeRecord;
    case "text":
      return { ...base, type: "text", props: { ...editor.styleProps("text"), w: Math.max(b.w, 20), autoSize: !dragged, text: "" } } as ShapeRecord;
    case "geo":
      return { ...base, type: "geo", props: { ...editor.styleProps("geo"), w: b.w, h: b.h, geo: editor.styles.geo, text: "" } } as ShapeRecord;
    case "frame":
      return { ...base, index: editor.indexBelow(1)[0]!, type: "frame", props: { w: b.w, h: b.h, name: "Frame" } };
  }
}

/** Id of the hover preview record. Never written to the store. */
/** How solid the hover preview is drawn. */
export const PREVIEW_OPACITY = 0.45;

export const PLACE_PREVIEW_ID = "shape:place-preview";

/**
 * Ghost of what a click with a box tool would place at `p` (hover preview).
 * Text previews say "Text" so they're visible before typing.
 */
export function placePreview(editor: Editor, kind: BoxTool, p: Vec): ShapeRecord {
  const b = defaultBox(editor, kind, p);
  const base = { id: PLACE_PREVIEW_ID, parentId: DEFAULT_PAGE_ID, index: "a0", x: b.x, y: b.y, rotation: 0, opacity: PREVIEW_OPACITY, isLocked: false, meta: {} };
  const s = { ...buildBoxShape(editor, kind, b, false, base), index: "a0" } as ShapeRecord;
  return s.type === "text" ? { ...s, props: { ...s.props, text: "Text" } } : s;
}

export class CreateBoxInteraction implements Interaction {
  private id: string | null = null;
  private step: UndoStep;
  constructor(private editor: Editor, private start: PointerInfo, private kind: BoxTool) {
    this.step = editor.store.beginStep();
  }

  private boxFrom(e: PointerInfo): Box {
    const a = this.start.page;
    let w = Math.abs(e.page.x - a.x);
    let h = Math.abs(e.page.y - a.y);
    if (e[POINTER_MODS.square]) w = h = Math.max(w, h);
    const x = e.page.x < a.x ? a.x - w : a.x;
    const y = e.page.y < a.y ? a.y - h : a.y;
    return { x, y, w: Math.max(1, w), h: Math.max(1, h) };
  }

  private make(b: Box, dragged: boolean): ShapeRecord {
    return buildBoxShape(this.editor, this.kind, b, dragged, this.editor.baseShape(b.x, b.y));
  }

  move(e: PointerInfo) {
    if (this.kind === "sticky") return;
    if (!this.id) {
      if (dist(e.screen, this.start.screen) < dragThreshold(e)) return;
      const s = this.make(this.boxFrom(e), true);
      this.id = s.id;
      this.editor.store.put([s], { merge: this.step });
      return;
    }
    const b = this.boxFrom(e);
    const props: Record<string, unknown> = this.kind === "text" ? { w: Math.max(20, b.w) } : { w: b.w, h: b.h };
    this.editor.store.update(this.id, { x: b.x, y: b.y, props }, { merge: this.step });
  }

  up() {
    const { editor } = this;
    const p = this.start.page;
    let created = this.id ? editor.store.getShape(this.id) : null;
    if (!created) {
      const b = defaultBox(editor, this.kind, p);
      created = this.make(b, false);
      editor.store.put([created], { merge: this.step });
    }
    const id = created.id;
    editor.notifyPlaced();
    editor.setTool("select");
    if (this.kind === "frame") {
      const f = editor.store.getShape(id);
      if (f?.type === "frame") {
        const box = editor.geom(f).box;
        const patches: Array<[string, RecordPatch]> = [];
        for (const sid of editor.spatial.query(box)) {
          const s = editor.store.getShape(sid);
          if (!s || s.type === "frame" || s.id === id || s.parentId !== DEFAULT_PAGE_ID) continue;
          const b = editor.geom(s).bounds;
          if (b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h) patches.push([sid, { parentId: id }]);
        }
        if (patches.length) editor.store.updateMany(patches, { merge: this.step });
      }
    } else if (this.kind !== "geo") {
      const parent = editor.frameAt(p, new Set([id]));
      if (parent) editor.store.update(id, { parentId: parent.id }, { merge: this.step });
    }
    editor.setSelection([id]);
    if (this.kind === "sticky" || this.kind === "text") editor.textEditor.start(id, false, this.step);
  }

  cancel() {
    rollback(this.editor, this.step);
  }
}

// ---------------------------------------------------------------------
export function startInteraction(editor: Editor, e: PointerInfo): Interaction | null {
  switch (editor.tool) {
    case "select":
      return startSelect(editor, e);
    case "sticky":
    case "text":
    case "geo":
    case "frame":
      return new CreateBoxInteraction(editor, e, editor.tool);
    case "arrow":
      return new ArrowCreateInteraction(editor, e);
    case "draw":
      return new DrawInteraction(editor, e);
    case "eraser":
      return new EraseInteraction(editor, e);
    default:
      return null;
  }
}

function startSelect(editor: Editor, e: PointerInfo): Interaction | null {
  const dot = editor.quickDotAt(e.screen, e.pointerType === "touch");
  if (dot) {
    // Click: add a linked copy (Shift: branch from this shape). Drag: draw a connector from the shape's edge.
    const src = editor.store.getShape(dot.id);
    const edge = src ? editor.quickEdgePoint(src, dot.dir) : e.page;
    return new PointingInteraction(
      editor, e,
      (start) => new ArrowCreateInteraction(editor, { ...start, page: edge, mod: false }),
      () => editor.quickCreate(dot.id, dot.dir, { mode: editor.quickMode(dot.id, !!e[POINTER_MODS.branchFromDot]) }),
    );
  }
  const plus = editor.arrowAddAt(e.screen, e.pointerType === "touch");
  if (plus) {
    // Click: add a shape at this loose arrow end. Drag: move the end, as with its handle.
    return new PointingInteraction(
      editor, e,
      (start) => {
        editor.setSelection([plus.id]);
        return new ArrowHandleInteraction(editor, plus.id, plus.terminal, start.page);
      },
      () => { editor.arrowAddShape(plus.id, plus.terminal); },
    );
  }
  const handle = editor.handleAt(e.screen, e.pointerType === "touch");
  // Grabbing a selected elbow arrow's segment (its handle or the line) shifts just that segment.
  const segHandle = handle ? segmentOf(handle) : null;
  const seg = segHandle !== null
    ? { arrowId: [...editor.selection][0]!, seg: segHandle }
    : !handle && !e[POINTER_MODS.skipSegment] ? editor.elbowSegmentAt(e.page, e.pointerType === "touch" ? 14 : 8) : null;
  if (seg) return new PointingInteraction(editor, e, () => new ElbowSegmentInteraction(editor, seg.arrowId, seg.seg), () => {});
  if (handle) {
    const make = (): Interaction => {
      if (handle === "start" || handle === "end") return new ArrowHandleInteraction(editor, [...editor.selection][0]!, handle);
      if (handle === "mid") return new ArrowBendInteraction(editor, [...editor.selection][0]!);
      return new ResizeInteraction(editor, handle);
    };
    return new PointingInteraction(editor, e, make, () => {});
  }
  // Shift/toggle add or remove; Alt picks one shape inside its group.
  const add = e[POINTER_MODS.addToSelection] || e[POINTER_MODS.toggleSelect];
  const deep = e[POINTER_MODS.deepSelect];
  const before = editor.selectionSnapshot();
  // A modified click on a link badge is a click on the shape; the link stays closed.
  const badge = !add && !deep ? editor.badgeAt(e.page) : null;
  if (badge) {
    editor.pick([badge.shape.id], "replace");
    return new PointingInteraction(editor, e, (start) => new TranslateInteraction(editor, start), () => {
      editor.openLink(badge.shape);
    });
  }
  const hit = editor.getShapeAt(e.page);
  if (hit) {
    // Grouped shapes select together, unless Alt picks one member.
    const unit = deep ? [hit.id] : expandGroupsSelectable(editor, [hit.id]);
    const wasSelected = unit.every((id) => editor.selection.has(id));
    // The card alone was selected before this press (a tap then pins; narrowing a group only selects).
    const wasAlone = wasSelected && editor.selection.size === unit.length;
    if (add) {
      if (!wasSelected) editor.pick(unit, "add");
    } else if (deep) {
      // Alt picks the one shape on down, even inside a selected group, so a drag moves only it.
      if (editor.selection.size !== 1 || !wasSelected) editor.pick(unit, "replace");
    } else if (!wasSelected) editor.pick(unit, "replace");
    return new PointingInteraction(
      editor, e,
      (start) => new TranslateInteraction(editor, start),
      () => {
        if (add && wasSelected) editor.setSelection([...editor.selection].filter((id) => !unit.includes(id)));
        else if (!add) {
          editor.pick(unit, "replace");
          // A tap on an item of an already selected matrix card pins it (touch has no hover).
          if (wasAlone && !deep && unit.length === 1) editor.tapCardPin(hit.id, e.page);
        }
      },
    );
  }
  // Locked shapes: a click selects (to unlock or restyle), but never drags.
  const locked = editor.getShapeAt(e.page, { includeLocked: true });
  if (locked) {
    const wasSelected = editor.selection.has(locked.id);
    editor.pick([locked.id], add ? "add" : "replace");
    // The marquee starts from the selection after this pick, so an added locked shape stays.
    return new PointingInteraction(editor, e, (start) => new MarqueeInteraction(editor, start), () => {
      if (add && wasSelected) editor.setSelection([...editor.selection].filter((id) => id !== locked.id));
    });
  }
  if (!add && !deep) editor.setSelection([]);
  return new PointingInteraction(editor, e, (start) => new MarqueeInteraction(editor, start, before), () => {});
}
