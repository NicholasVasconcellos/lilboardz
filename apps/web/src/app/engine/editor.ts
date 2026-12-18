import { getShapeDef, hasShape } from "@open-board/shapes";
/**
 * Editor: framework-free canvas engine. Owns the camera, selection, tools,
 * spatial index and rendering. React chrome talks to it through
 * `getUi()/subscribeUi()` (discrete state) and never re-renders per frame.
 */
import { onCardFrame } from "../../engage/kinds/frame";
import {
  createBindingId, createShapeId, DEFAULT_PAGE_ID, isShape, parseRecord, sanitizeSvg,
  BUILTIN_STYLE_DEFAULTS, STYLE_DEFAULT_KEYS, STYLE_TYPES, defaultGeoSize, mergeStyleDefaults, parseStyleDefaults, resolveStyleDefaults,
  type ResolvedStyleDefaults, type StyleDefaults, type StyleType,
  type AnyRecord, type ArrowKind, type Arrowhead, type BindingRecord, type PackShape, type ShapeOf, type ShapeRecord,
} from "@open-board/schema";
import { attachPinMedia } from "../../engage/kinds/pin/boardImages";
import { onIconLoaded } from "./iconImages";
import type { BoardStore, RecordPatch, StoreChange, UndoStep } from "../store";
import {
  clampZoom, fitBounds, nextZoomStep, pageToScreen, panBy, screenToPage, viewportBounds,
  wheelZoomFactor, zoomAt, type Box, type Camera, type Vec,
} from "./camera";
import { EDGE_MIDPOINTS, bendHandlePoint, nearestOnOutline, resolveArrowEnds, segmentOf, sidePoint, snapPoints } from "./arrows";
import { compareIndex, isValidIndex, keysBetween } from "./fractional";
import { boundsOfPoints, boxCenter, boxCorners, dist, distToSegment, expandBox, rotateAround, unionBoxes } from "./geom";
import { drawShape, fitsText, geoLayout, shapeBadges, stickyLayout, surfaceOutline, type RenderEnv } from "./render";
import { beginMediaFrame, endMediaFrame, onMediaReady } from "./media";
import { onRankAnimTick } from "../../engage/kinds/ranking/rankAnim";
import { computeGeom, hitShape, keepsAspect, shapeTouchesBox, type ShapeGeom } from "./shapes";
import { SpatialIndex } from "./spatial";
import { canTurn, flipPatches, pivotOf, rotatePatches, setRotationPatches, toDegrees, type FlipAxis, type Turnable } from "./transform";
import type { Guide } from "./snapping";
import { prefs as defaultPrefs, type PrefsStore } from "../prefs/prefs";
import { styleDefaults as defaultStyleDefaults, type StyleDefaultsStore } from "../prefs/styleDefaults";
import { WheelDetector, wheelAction } from "../prefs/wheel";
import { ACCENT, ACTIVE_THEME, FONT_FAMILY, HANDLE_FILL, PALETTE, setActiveTheme, SNAP_GUIDE, STROKE_WIDTH, type ColorName, type SizeName } from "./theme";
import { ensureThemeFonts, onFontsChanged } from "./fonts";
import { invalidateTextMetrics } from "./text";
import { beginGlassFrame, drawGrid, paintBackgroundCached, withAlpha } from "./effects";
import { getTheme, themePatch, type BoardTheme, type ThemePatchOptions } from "@open-board/schema";
import { TextEditor } from "./textEditor";
import * as tools from "./tools";
import { readClipboardEvent, writeClipboardEvent } from "./clipboard";
import { expandGroups, handleCommandKey } from "./commands";
import type { Peer } from "../../sync/presence";
import { safeLinkHref } from "../../security/links";
import { cardState } from "@open-board/schema/engage";
import { drawActivityHover, NO_ENGAGE, type EngageCardContext } from "./activityCard";
import { canvasKinds } from "../../engage/kinds/canvas";

/** A record without the activity `results` field (copies, pastes, duplicates). */
export function withoutResults<T extends AnyRecord>(r: T): T {
  if (!("results" in r)) return r;
  const { results: _drop, ...rest } = r as T & { results?: unknown };
  return rest as T;
}

/** DataTransfer type for dragging a shape from the shapes panel onto the board. */
export const SHAPE_DRAG_TYPE = "application/x-lilboardz-shape";

/** What the emoji / sticker / GIF picker hands to the board. */
export type MediaItem =
  | { kind: "emoji" | "sticker"; emoji: string }
  | { kind: "gif"; id: string; title: string; w: number; h: number };

export type ToolId = "select" | "hand" | "sticky" | "text" | "geo" | "arrow" | "draw" | "eraser" | "frame" | "comment" | "icon";
/** Shape kind id from the shape registry (@open-board/shapes). */
export type GeoKind = string;
export type FillKind = "none" | "semi" | "solid" | "white";
export type DashKind = "solid" | "dashed" | "dotted" | "dashdot";
export type { ArrowKind, Arrowhead } from "@open-board/schema";
const ARROW_STYLE_KEYS = new Set<string>(["kind", "arrowheadStart", "arrowheadEnd"]);
/** Which object type each creation tool makes (its styles come from that type's defaults). */
const TOOL_STYLE: Partial<Record<ToolId, StyleType>> = { sticky: "sticky", text: "text", geo: "geo", arrow: "arrow", draw: "draw" };
const STYLE_TYPE_SET: ReadonlySet<string> = new Set(STYLE_TYPES);
/** Keys context-bar edits don't carry over to new objects (geometry, kind, and font size so new text keeps auto-fitting). */
const NOT_REMEMBERED = new Set(["w", "h", "fontSize", "geo"]);
/** Plural names for "Set as default" toasts. */
const TYPE_NAMES: Record<StyleType, string> = { sticky: "sticky notes", geo: "shapes", text: "text", arrow: "arrows", draw: "pen strokes" };

export interface EditorOptions {
  /** Per-device default styles (default: the localStorage-backed store). */
  styleDefaults?: StyleDefaultsStore;
  /** Pan and zoom only (version preview). Never writes. */
  readOnly?: boolean;
}

export interface Styles {
  color: ColorName;
  stickyColor: ColorName;
  fill: FillKind;
  dash: DashKind;
  size: SizeName;
  geo: GeoKind;
  /** Arrow line route ("kind" prop). */
  kind: ArrowKind;
  arrowheadStart: Arrowhead;
  arrowheadEnd: Arrowhead;
}

export interface SelectionStyle {
  types: string[];
  color: ColorName | null;
  fill: FillKind | null;
  dash: DashKind | null;
  size: SizeName | null;
  geo: GeoKind | null;
  kind: ArrowKind | null;
  arrowheadStart: Arrowhead | null;
  arrowheadEnd: Arrowhead | null;
  /** Props shared by every selected shape (same value), by key. Text and geometry are left out. */
  props: Record<string, unknown>;
  /** Every selected shape is locked. */
  locked: boolean;
  /** Props some selected shapes set and others don't, or set differently (left out of `props`). */
  mixed: string[];
  /** Auto-fit font size (page px) of the first selected sticky/shape; null unless every selected text shape auto-fits. */
  autoFontSize: number | null;
}

/** Panel the context toolbar should open (bumped `seq` = open again). */
export interface PanelRequest {
  name: "link";
  seq: number;
}

export interface UiState {
  tool: ToolId;
  styles: Styles;
  /** The active creation tool's styles differ from the default styles (offer Reset). */
  stylesChanged: boolean;
  selectionCount: number;
  selectionStyle: SelectionStyle | null;
  editingId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  isEmpty: boolean;
  loaded: boolean;
  toast: string | null;
  panelRequest: PanelRequest | null;
  /** Active board theme id. */
  themeId: string;
  /** Updates (comments) sidebar is open. */
  updatesOpen: boolean;
}

export interface PointerInfo {
  screen: Vec;
  page: Vec;
  shift: boolean;
  alt: boolean;
  mod: boolean;
  button: number;
  pointerType: string;
  pressure: number;
  coalesced: Vec[];
}

/** `seg:<k>`: an elbow arrow's segment k (drag to shift it sideways). */
export type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "start" | "end" | "mid" | `seg:${number}`;

/** Side of a shape for quick-create dots. */
export type QuickDir = "top" | "right" | "bottom" | "left";
/** Screen px from a shape edge to its quick-create dot. */
const QUICK_DOT_OFFSET = 22;
/** Page units between a shape and the one quick-create makes. */
export const QUICK_GAP = 80;

/** Right-click on the board: where, and what it hit (null = empty canvas). */
export interface ContextMenuRequest {
  client: Vec;
  page: Vec;
  targetId: string | null;
}

export interface Interaction {
  move(e: PointerInfo): void;
  up(e: PointerInfo): void;
  cancel(): void;
}

const HANDLE_CURSOR: Record<string, string> = {
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", start: "pointer", end: "pointer", mid: "move",
};

/** Rebalance z-order keys before they reach this length (schema cap: 64). */
export const INDEX_SOFT_MAX = 40;

/** Text styling props carried over when converting shapes. */
const TEXT_STYLE_KEYS = ["font", "fontSize", "bold", "italic", "underline", "strike", "textColor", "highlight", "link"] as const;

/** Props too big or too geometric to compare for the toolbar. */
const SELECTION_SKIP = new Set(["text", "points", "w", "h", "start", "end", "name"]);

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export class Editor {
  camera: Camera = { x: 0, y: 0, z: 1 };
  width = 0;
  height = 0;
  dpr = 1;

  readonly spatial = new SpatialIndex();
  selection = new Set<string>();
  hoverId: string | null = null;
  bindHintId: string | null = null;
  marquee: Box | null = null;
  guides: Guide[] = [];
  faded = new Set<string>();
  /** Shapes not drawn or hit-tested (private mode: other people's hidden items). */
  hidden: ((s: ShapeRecord) => boolean) | null = null;
  /** True for a shape hidden from this user (private mode). */
  isHidden(s: ShapeRecord): boolean {
    return !!this.hidden?.(s);
  }
  private hiddenListeners = new Set<() => void>();
  /** Called after setHidden (private mode turned on, off or changed). */
  subscribeHidden(l: () => void) {
    this.hiddenListeners.add(l);
    return () => {
      this.hiddenListeners.delete(l);
    };
  }
  setHidden(fn: ((s: ShapeRecord) => boolean) | null) {
    this.hidden = fn;
    for (const l of this.hiddenListeners) l();
    if (fn) {
      const keep = [...this.selection].filter((id) => {
        const s = this.store.getShape(id);
        return !s || !fn(s);
      });
      if (keep.length !== this.selection.size) this.setSelection(keep);
    }
    this.requestRender();
  }
  /** Shapes drawn with a temporary offset (large drags commit on release). */
  transient: { ids: Set<string>; dx: number; dy: number } | null = null;
  interaction: Interaction | null = null;
  spaceHeld = false;
  private mediaFan: { center: Vec | null; n: number } = { center: null, n: 0 };
  private gifTimer: ReturnType<typeof setTimeout> | 0 = 0;

  /** Boards open with the Shape tool on; it returns to Select after one shape. */
  tool: ToolId = "geo";
  /** Styles new objects get, per type: the merged defaults plus this session's last-used choices. */
  typeStyles!: ResolvedStyleDefaults;
  /** Merged defaults (built-in < theme < board < device) that typeStyles was seeded from. */
  private seeded!: ResolvedStyleDefaults;
  private seedKey = "";
  /** The Shape tool's current kind. */
  private geoKind: GeoKind = "rectangle";
  /** Per-device default styles. */
  readonly styleDefaults: StyleDefaultsStore;

  /** Flat view of the styles the active tool uses (style bar, toolbar). */
  get styles(): Styles {
    const t = this.toolStyleType();
    const ts = this.typeStyles;
    return {
      color: t === "sticky" ? ts.geo.color : ts[t].color,
      stickyColor: ts.sticky.color,
      fill: ts.geo.fill,
      dash: t === "arrow" ? ts.arrow.dash : ts.geo.dash,
      size: ts[t].size,
      geo: this.geoKind,
      kind: ts.arrow.kind,
      arrowheadStart: ts.arrow.arrowheadStart,
      arrowheadEnd: ts.arrow.arrowheadEnd,
    };
  }

  private geomCache = new Map<string, { rec: ShapeRecord; geom: ShapeGeom }>();
  private bindingsByArrow = new Map<string, BindingRecord[]>();
  private arrowsByTarget = new Map<string, Set<string>>();
  private children = new Map<string, Set<string>>();
  private childrenDirty = true;
  private order: string[] = [];
  private rank = new Map<string, number>();
  private orderDirty = true;
  private maxIndex: string | null = null;
  private minIndex: string | null = null;

  readonly sceneCanvas: HTMLCanvasElement;
  readonly overlayCanvas: HTMLCanvasElement;
  private sceneCtx: CanvasRenderingContext2D;
  private overlayCtx: CanvasRenderingContext2D;
  readonly textEditor: TextEditor;
  private dirtyScene = true;
  private dirtyOverlay = true;
  private frame = 0;
  private disposers: Array<() => void> = [];
  private uiListeners = new Set<() => void>();
  private cameraListeners = new Set<(c: Camera) => void>();
  private commentPlaceListeners = new Set<(p: Vec) => void>();
  private commentShapeListeners = new Set<(id: string) => void>();
  private contextMenuListeners = new Set<(r: ContextMenuRequest) => void>();
  private userCameraListeners = new Set<() => void>();
  /** Other people on the board: cursors and selections drawn on the overlay. */
  peers: readonly Peer[] = [];
  private ui: UiState;
  private uiQueued = false;
  private loaded = false;
  private destroyed = false;
  private toastMsg: string | null = null;
  private toastTimer = 0;
  private pointers = new Map<number, Vec>();
  private lastDown = { t: 0, p: { x: 0, y: 0 } };
  private pinch: { d0: number; z0: number; page: Vec } | null = null;
  lastPointer: Vec = { x: 0, y: 0 };
  /** Per-device settings (wheel behavior, snapping, grid). */
  readonly prefs: PrefsStore = defaultPrefs;

  /** Pan and zoom only: no tools, keys, clipboard or drops (version preview). Never writes. */
  readonly readOnly: boolean;
  /** Suspended: no keys, clipboard, rendering or theme changes (another editor is on screen). */
  private suspended = false;

  constructor(readonly store: BoardStore, readonly container: HTMLElement, opts: EditorOptions = {}) {
    this.styleDefaults = opts.styleDefaults ?? defaultStyleDefaults;
    this.readOnly = !!opts.readOnly;
    if (this.readOnly) this.tool = "hand";
    this.sceneCanvas = document.createElement("canvas");
    this.overlayCanvas = document.createElement("canvas");
    for (const c of [this.sceneCanvas, this.overlayCanvas]) {
      c.className = "ob-canvas";
      container.appendChild(c);
    }
    this.overlayCanvas.setAttribute("role", "application");
    this.overlayCanvas.setAttribute("aria-label", this.readOnly ? "Version preview (read-only)" : "Whiteboard canvas");
    this.overlayCanvas.tabIndex = 0;
    this.sceneCtx = this.sceneCanvas.getContext("2d")!;
    this.overlayCtx = this.overlayCanvas.getContext("2d")!;
    this.textEditor = new TextEditor(this, container);
    this.syncTheme(false);
    this.ui = this.computeUi();

    this.rebuildAll();
    this.disposers.push(store.subscribe(this.onStoreChange));
    this.disposers.push(store.subscribeMeta(() => {
      this.syncTheme();
      this.seedStyles();
      this.emitUi();
    }));
    this.disposers.push(this.styleDefaults.subscribe(() => {
      this.seedStyles();
      this.emitUi();
    }));
    this.disposers.push(onMediaReady(() => this.requestRender()));
    this.disposers.push(onCardFrame(() => this.requestRender()));
    this.disposers.push(onRankAnimTick(() => this.requestRender()));
    // Theme webfonts (Paper) change text metrics once loaded: re-measure and redraw.
    this.disposers.push(onFontsChanged(() => {
      invalidateTextMetrics();
      this.rebuildAll();
      this.textEditor?.sync();
    }));
    this.disposers.push(store.subscribeRejected((n) => {
      this.toast(n === 1 ? "One item couldn't be saved." : `${n} items couldn't be saved.`);
    }));
    this.disposers.push(store.subscribeLimit((n) => {
      this.toast(`This board is full. ${n === 1 ? "One item was" : `${n} items were`} left out.`);
    }));
    const um = store.undoManager;
    const onStack = () => this.emitUi();
    um.on("stack-item-added", onStack);
    um.on("stack-item-popped", onStack);
    this.disposers.push(() => {
      um.off("stack-item-added", onStack);
      um.off("stack-item-popped", onStack);
    });
    this.disposers.push(onIconLoaded(() => this.requestRender()));
    this.disposers.push(attachPinMedia({ doc: store.doc, render: () => this.requestRender(), editor: this }));
    this.attachInput();
    if (!this.readOnly) this.attachShapeDrop();
    let grid = this.prefs.get().grid;
    this.disposers.push(this.prefs.subscribe(() => {
      if (this.prefs.get().grid !== grid) {
        grid = this.prefs.get().grid;
        this.requestRender();
      }
    }));
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.disposers.push(() => ro.disconnect());
    this.resize();
    this.centerOn({ x: 0, y: 0 });
    void store.whenLoaded.then(() => {
      if (this.destroyed) return;
      this.loaded = true;
      this.zoomToFit();
      this.emitUi();
    });
  }

  // ===================================================================
  // UI state (React)
  // ===================================================================
  getUi = (): UiState => this.ui;
  subscribeUi = (l: () => void) => {
    this.uiListeners.add(l);
    return () => {
      this.uiListeners.delete(l);
    };
  };
  subscribeCamera(l: (c: Camera) => void) {
    this.cameraListeners.add(l);
    return () => {
      this.cameraListeners.delete(l);
    };
  }
  /** Clicks on the board with the comment tool (page coordinates). */
  subscribeCommentPlace(l: (p: Vec) => void) {
    this.commentPlaceListeners.add(l);
    return () => {
      this.commentPlaceListeners.delete(l);
    };
  }
  /** "Comment on this shape" requests (context toolbar button). */
  subscribeCommentShape(l: (id: string) => void) {
    this.commentShapeListeners.add(l);
    return () => {
      this.commentShapeListeners.delete(l);
    };
  }
  /** Open the comment composer pinned to a shape. */
  commentOn(id: string) {
    if (!this.store.getShape(id)) return;
    for (const l of this.commentShapeListeners) l(id);
  }

  /** Where a comment dropped at `p` sits: on the top shape there (as a 0..1 spot in its box), or free. */
  commentAnchorAt(p: Vec): { x: number; y: number; anchor: { id: string; nx: number; ny: number } | null } {
    const s = this.getShapeAt(p, { margin: 0 });
    if (!s) return { x: p.x, y: p.y, anchor: null };
    const g = this.geom(s);
    const local = rotateAround(p, boxCenter(g.box), -g.rotation);
    const nx = g.box.w ? (local.x - g.box.x) / g.box.w : 0.5;
    const ny = g.box.h ? (local.y - g.box.y) / g.box.h : 0.5;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: p.x, y: p.y, anchor: { id: s.id, nx: clamp(nx), ny: clamp(ny) } };
  }

  /** Page point of a comment anchor (follows moves, resizes, rotation and live drags); null if the shape is gone. */
  commentAnchorPoint(a: { id: string; nx: number; ny: number }): Vec | null {
    const s = this.store.getShape(a.id);
    if (!s) return null;
    const g = this.geom(s);
    let p = rotateAround({ x: g.box.x + a.nx * g.box.w, y: g.box.y + a.ny * g.box.h }, boxCenter(g.box), g.rotation);
    const t = this.transient;
    if (t?.ids.has(a.id)) p = { x: p.x + t.dx, y: p.y + t.dy };
    return p;
  }

  subscribeContextMenu(l: (r: ContextMenuRequest) => void) {
    this.contextMenuListeners.add(l);
    return () => {
      this.contextMenuListeners.delete(l);
    };
  }

  /** Camera moves not made by follow mode (pan, zoom, fit...). */
  subscribeUserCamera(l: () => void) {
    this.userCameraListeners.add(l);
    return () => {
      this.userCameraListeners.delete(l);
    };
  }

  setPeers(peers: readonly Peer[]) {
    this.peers = peers;
    this.requestRender(false);
  }

  emitUi() {
    if (this.uiQueued || this.destroyed) return;
    this.uiQueued = true;
    queueMicrotask(() => {
      this.uiQueued = false;
      const next = this.computeUi();
      const prev = this.ui;
      if (JSON.stringify(next) !== JSON.stringify(prev)) {
        this.ui = next;
        for (const l of this.uiListeners) l();
      }
    });
  }

  private computeUi(): UiState {
    return {
      tool: this.tool,
      styles: this.styles,
      stylesChanged: this.tool in TOOL_STYLE && this.stylesChanged(this.toolStyleType()),
      selectionCount: this.selection.size,
      selectionStyle: this.selectionStyle(),
      editingId: this.textEditor?.editingId ?? null,
      canUndo: this.store.canUndo(),
      canRedo: this.store.canRedo(),
      isEmpty: this.spatial.size === 0,
      loaded: this.loaded,
      toast: this.toastMsg,
      panelRequest: this.panelReq,
      themeId: ACTIVE_THEME.id,
      updatesOpen: this.updatesOpen,
    };
  }

  private selectionStyle(): SelectionStyle | null {
    if (!this.selection.size) return null;
    const types = new Set<string>();
    const common = <T>(vals: T[]): T | null => (vals.length && vals.every((v) => v === vals[0]) ? vals[0]! : null);
    const colors: ColorName[] = [], fills: FillKind[] = [], dashes: DashKind[] = [], sizes: SizeName[] = [], geos: GeoKind[] = [];
    const kinds: ArrowKind[] = [], startHeads: Arrowhead[] = [], endHeads: Arrowhead[] = [];
    const shared = new Map<string, string>();
    const sharedKeys = new Set<string>();
    let first = true;
    let locked = true;
    let autoFontSize: number | null = null;
    let allFit = true;
    let count = 0;
    const seen = new Map<string, number>();
    for (const id of this.selection) {
      const s = this.store.getShape(id);
      if (!s) continue;
      types.add(s.type);
      if (!s.isLocked) locked = false;
      if ((s.type === "sticky" || s.type === "geo" || s.type === "text") && !fitsText(s)) allFit = false;
      if (autoFontSize === null && fitsText(s)) {
        // Floor: freezing the auto size must still fit (a rounded-up size would shrink a step).
        autoFontSize = Math.floor((s.type === "sticky" ? stickyLayout(s) : geoLayout(s as ShapeOf<"geo">)).fontSize);
      }
      const entries = Object.entries(s.props).filter(([k]) => !SELECTION_SKIP.has(k));
      count++;
      for (const [k] of entries) seen.set(k, (seen.get(k) ?? 0) + 1);
      if (first) for (const [k, v] of entries) shared.set(k, JSON.stringify(v));
      else {
        const mine = new Map(entries.map(([k, v]) => [k, JSON.stringify(v)]));
        for (const [k, v] of shared) if (mine.get(k) !== v) sharedKeys.add(k);
        // Keys some shapes lack stay out (unless all lack them).
        for (const k of shared.keys()) if (!mine.has(k)) sharedKeys.add(k);
      }
      first = false;
      const p = s.props as Record<string, unknown>;
      if (typeof p.color === "string") colors.push(p.color as ColorName);
      if (typeof p.fill === "string") fills.push(p.fill as FillKind);
      if (typeof p.dash === "string") dashes.push(p.dash as DashKind);
      if (typeof p.size === "string") sizes.push(p.size as SizeName);
      if (typeof p.geo === "string") geos.push(p.geo as GeoKind);
      if (s.type === "arrow") {
        kinds.push(s.props.kind ?? "straight");
        startHeads.push(s.props.arrowheadStart);
        endHeads.push(s.props.arrowheadEnd);
      }
    }
    const props: Record<string, unknown> = {};
    for (const [k, v] of shared) if (!sharedKeys.has(k)) props[k] = JSON.parse(v);
    for (const [k, n] of seen) if (n < count) sharedKeys.add(k);
    return {
      types: [...types].sort(),
      color: common(colors), fill: common(fills), dash: common(dashes), size: common(sizes), geo: common(geos),
      kind: common(kinds), arrowheadStart: common(startHeads), arrowheadEnd: common(endHeads),
      props, locked: types.size > 0 && locked, autoFontSize: allFit ? autoFontSize : null, mixed: [...sharedKeys],
    };
  }

  toast(msg: string) {
    this.toastMsg = msg;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastMsg = null;
      this.emitUi();
    }, 2400);
    this.emitUi();
  }

  // ===================================================================
  // Themes
  // ===================================================================
  /** Make the board's stored theme the active one (fonts, colors, effects). */
  private syncTheme(rebuild = true) {
    if (this.suspended) return;
    const t = getTheme(this.store.getThemeId());
    if (t === ACTIVE_THEME && rebuild) return;
    const changed = t !== ACTIVE_THEME;
    setActiveTheme(t);
    void ensureThemeFonts(t);
    if (changed || !rebuild) this.seedStyles();
    if (changed && rebuild) this.rebuildAll();
    // An open text editor takes the new typography and fitted size now, not on the next key.
    if (changed) this.textEditor?.sync();
  }

  // ===================================================================
  // Default styles
  // ===================================================================
  /** Style type the active tool creates (Select and others: shapes). */
  toolStyleType(): StyleType {
    return TOOL_STYLE[this.tool] ?? "geo";
  }

  /**
   * Seed new-object styles from built-in < theme < board < device defaults. Runs when any
   * layer changes (a theme switch, even a peer's, keeps device defaults); other meta changes
   * (rename, icon) keep this session's last-used styles.
   */
  private seedStyles(force = false) {
    const board = this.store.getStyleDefaults();
    const user = this.styleDefaults.get();
    const key = `${ACTIVE_THEME.id}|${JSON.stringify(board)}|${JSON.stringify(user)}`;
    if (!force && key === this.seedKey) return;
    const prevKind = this.seedKey ? this.seeded.geo.geo : undefined;
    this.seedKey = key;
    this.seeded = resolveStyleDefaults(ACTIVE_THEME, board, user);
    this.typeStyles = structuredClone(this.seeded);
    // A pack kind may not be loaded here: fall back to a rectangle.
    if (force || prevKind === undefined || prevKind !== this.seeded.geo.geo) {
      this.geoKind = hasShape(this.seeded.geo.geo) ? this.seeded.geo.geo : "rectangle";
    }
  }

  /** Go back to the default styles for one type, or all. */
  resetStyles(type?: StyleType) {
    if (!type) {
      this.seedStyles(true);
    } else {
      (this.typeStyles as Record<StyleType, unknown>)[type] = structuredClone(this.seeded[type]);
      if (type === "geo") this.geoKind = hasShape(this.seeded.geo.geo) ? this.seeded.geo.geo : "rectangle";
    }
    this.emitUi();
  }

  /** This session's styles for `type` differ from the defaults. */
  stylesChanged(type: StyleType): boolean {
    if (type === "geo" && this.geoKind !== (hasShape(this.seeded.geo.geo) ? this.seeded.geo.geo : "rectangle")) return true;
    return JSON.stringify(this.typeStyles[type]) !== JSON.stringify(this.seeded[type]);
  }

  /** Style props for a new object of `type` (no text; geo leaves out kind and size; sticky includes its size). */
  styleProps<T extends StyleType>(type: T): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this.typeStyles[type])) {
      if (v === undefined) continue;
      if (type === "geo" && (k === "geo" || k === "w" || k === "h")) continue;
      out[k] = v;
    }
    return out;
  }

  /** Click size for a new geo shape: the default size for the default kind, else the kind's own size. */
  geoSize(kind: GeoKind): [number, number] {
    return defaultGeoSize(this.typeStyles, kind) ?? getShapeDef(kind).size ?? [160, 110];
  }

  /**
   * Remember a context-bar style edit for new objects of that type. undefined removes an optional
   * key, as it does on the object (e.g. strokeWidth back to the size's width, even where the
   * theme's default is no border); always-present keys go back to the default.
   */
  private remember(type: StyleType, patch: Record<string, unknown>) {
    const cur = this.typeStyles[type] as Record<string, unknown>;
    const def = this.seeded[type] as Record<string, unknown>;
    const required = BUILTIN_STYLE_DEFAULTS[type] as Record<string, unknown>;
    for (const k of STYLE_DEFAULT_KEYS[type]) {
      if (NOT_REMEMBERED.has(k) || !(k in patch)) continue;
      const v = patch[k];
      if (v === undefined) {
        if (k in required) cur[k] = def[k];
        else delete cur[k];
      } else {
        const ok = parseStyleDefaults({ [type]: { [k]: v } })[type] as Record<string, unknown> | undefined;
        if (ok && k in ok) cur[k] = ok[k];
      }
    }
  }

  /** Selected objects with styles, grouped by type. */
  private selectedByType(): Map<StyleType, ShapeRecord[]> {
    const out = new Map<StyleType, ShapeRecord[]>();
    for (const s of this.selectedShapes()) {
      if (!STYLE_TYPE_SET.has(s.type)) continue;
      const t = s.type as StyleType;
      const list = out.get(t);
      if (list) list.push(s);
      else out.set(t, [s]);
    }
    return out;
  }

  /** The selection has an object whose style can become the default. */
  canSetDefault(): boolean {
    return this.selectedByType().size > 0;
  }

  /**
   * Default styles taken from the selection, per type present: the style props every selected
   * object of that type shares. Size only from a single sticky or shape. Never text or position.
   */
  captureDefaults(): StyleDefaults {
    const raw: Record<string, Record<string, unknown>> = {};
    for (const [type, shapes] of this.selectedByType()) {
      const t: Record<string, unknown> = {};
      for (const k of STYLE_DEFAULT_KEYS[type]) {
        if ((k === "w" || k === "h") && shapes.length !== 1) continue;
        const vals = shapes.map((s) => {
          const v = (s.props as Record<string, unknown>)[k];
          return v === undefined && type === "arrow" && k === "kind" ? "straight" : v;
        });
        if (vals[0] === undefined || !vals.every((v) => v === vals[0])) continue;
        t[k] = vals[0];
      }
      if (type === "geo") this.captureGeoImplied(shapes as ShapeOf<"geo">[], t);
      raw[type] = t;
    }
    return parseStyleDefaults(raw);
  }

  /**
   * A shape without its own fill color or border width shows its border color as fill and its
   * size's width. Where a default below would fill those in (3d: light-blue fill, no border),
   * save what the shape shows instead, so new shapes really look like it.
   */
  private captureGeoImplied(shapes: ShapeOf<"geo">[], t: Record<string, unknown>) {
    const below = this.seeded.geo;
    if (!("strokeWidth" in t) && below.strokeWidth !== undefined && shapes.every((s) => s.props.strokeWidth === undefined)) {
      const ws = shapes.map((s) => STROKE_WIDTH[s.props.size]);
      if (ws.every((w) => w === ws[0])) t.strokeWidth = ws[0];
    }
    if (!("fillColor" in t) && below.fillColor !== undefined && t.color !== undefined && shapes.every((s) => s.props.fillColor === undefined)) {
      t.fillColor = t.color;
    }
  }

  /**
   * Save the selection's styles as the default for new objects, on this device or for
   * everyone on this board. Merges into what is saved already. False when nothing to save.
   */
  setSelectionAsDefault(scope: "device" | "board"): boolean {
    const captured = this.captureDefaults();
    const types = STYLE_TYPES.filter((t) => captured[t]);
    if (!types.length) {
      this.toast("These objects have different styles, so there is nothing to save.");
      return false;
    }
    // A new default shape kind without a size drops the saved size (it was for the old kind).
    const g = captured.geo;
    const dropSize = (stored: StyleDefaults) => !!g?.geo && g.w === undefined && (stored.geo?.geo ?? "rectangle") !== g.geo;
    const names = types.map((t) => TYPE_NAMES[t]);
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]!;
    if (scope === "device") {
      this.styleDefaults.set(dropSize(this.styleDefaults.get()) ? { ...captured, geo: { ...g, w: null, h: null } } : captured);
      this.toast(`New ${list} will look like this.`);
    } else {
      const stored = this.store.getStyleDefaults();
      const merged = mergeStyleDefaults(stored, captured);
      if (dropSize(stored) && merged.geo) {
        delete merged.geo.w;
        delete merged.geo.h;
      }
      this.store.setStyleDefaults(merged);
      const user = this.styleDefaults.get();
      const shadowed = types.some((t) => Object.keys(captured[t]!).some((k) => (user[t] as Record<string, unknown> | undefined)?.[k] !== undefined));
      this.toast(shadowed
        ? "Saved for this board. Your own default style still applies on this device."
        : `New ${list} on this board will look like this, for everyone.`);
    }
    return true;
  }

  /**
   * Switch this board's theme (one undo step). `toAll` also restyles existing
   * objects to the theme defaults; `colors` resets their colors too.
   * Returns the number of restyled objects.
   */
  applyTheme(id: string, opts: { toAll?: boolean } & ThemePatchOptions = {}): number {
    const t = getTheme(id);
    let n = 0;
    this.store.transact(() => {
      this.store.setThemeId(t.id);
      if (opts.toAll) n = this.restyleAll(t, opts);
    });
    this.syncTheme();
    this.emitUi();
    return n;
  }

  /** Restyle shapes (all, or the given ids) to a theme's defaults. */
  restyleAll(t: BoardTheme = ACTIVE_THEME, opts: ThemePatchOptions & { ids?: Iterable<string> } = {}): number {
    const patches: Array<[string, { props: Record<string, unknown> }]> = [];
    const shapes = opts.ids ? [...opts.ids].map((id) => this.store.getShape(id)).filter((s): s is ShapeRecord => !!s) : this.store.shapes();
    for (const s of shapes) {
      if (s.isLocked || this.isHidden(s)) continue;
      const p = themePatch(s as { type: string; props: Record<string, unknown> }, t, opts);
      if (p) patches.push([s.id, { props: p }]);
    }
    if (patches.length) this.store.updateMany(patches);
    return patches.length;
  }

  // ===================================================================
  // Indexes and geometry
  // ===================================================================
  private rebuildAll() {
    this.geomCache.clear();
    this.rebuildBindings();
    const entries: Array<[string, Box]> = [];
    for (const s of this.store.shapes()) entries.push([s.id, this.geom(s).bounds]);
    this.spatial.load(entries);
    this.orderDirty = true;
    this.childrenDirty = true;
    this.requestRender();
  }

  private rebuildBindings() {
    this.bindingsByArrow.clear();
    this.arrowsByTarget.clear();
    for (const b of this.store.bindings()) {
      const list = this.bindingsByArrow.get(b.fromId) ?? [];
      list.push(b);
      this.bindingsByArrow.set(b.fromId, list);
      const set = this.arrowsByTarget.get(b.toId) ?? new Set();
      set.add(b.fromId);
      this.arrowsByTarget.set(b.toId, set);
    }
  }

  bindingsOf(arrowId: string): BindingRecord[] {
    return this.bindingsByArrow.get(arrowId) ?? [];
  }
  arrowsBoundTo(id: string): Set<string> {
    return this.arrowsByTarget.get(id) ?? new Set();
  }

  geom = (s: ShapeRecord): ShapeGeom => {
    const hit = this.geomCache.get(s.id);
    if (hit && hit.rec === s) return hit.geom;
    const geom = computeGeom(s, this.resolveArrow);
    this.geomCache.set(s.id, { rec: s, geom });
    return geom;
  };

  private resolveArrow = (a: ShapeOf<"arrow">) =>
    resolveArrowEnds(a, this.bindingsOf(a.id), (id) => {
      const t = this.store.getShape(id);
      if (!t || t.type === "arrow") return null;
      return this.contactGeom(t);
    });

  private contactCache = new Map<string, { rec: ShapeRecord; theme: BoardTheme; geom: ShapeGeom }>();
  /**
   * Geometry arrows attach to: the shape's geometry with the outline the theme
   * actually draws (rounded corners, wobble), so arrow tips touch the visible edge.
   */
  contactGeom(s: ShapeRecord): ShapeGeom {
    const hit = this.contactCache.get(s.id);
    if (hit && hit.rec === s && hit.theme === ACTIVE_THEME) return hit.geom;
    const g = this.geom(s);
    const ring = surfaceOutline(s);
    const c = boxCenter(g.box);
    const geom = ring ? { ...g, outline: g.rotation ? ring.map((p) => rotateAround(p, c, g.rotation)) : ring, baseOutline: g.outline } : g;
    if (this.contactCache.size > 5000) this.contactCache.clear();
    this.contactCache.set(s.id, { rec: s, theme: ACTIVE_THEME, geom });
    return geom;
  }

  private onStoreChange = (c: StoreChange) => {
    let bindingsChanged = false;
    const touched = new Set<string>();
    for (const id of [...c.added, ...c.updated, ...c.removed]) {
      if (id.startsWith("binding:")) {
        bindingsChanged = true;
        const rec = (this.store.get(id) ?? c.prev.get(id)) as BindingRecord | undefined;
        if (rec) touched.add(rec.fromId);
        const prev = c.prev.get(id) as BindingRecord | undefined;
        if (prev) touched.add(prev.fromId);
      } else touched.add(id);
    }
    if (bindingsChanged) this.rebuildBindings();
    // Arrows bound to changed shapes move with them.
    for (const id of [...touched]) for (const a of this.arrowsBoundTo(id)) touched.add(a);
    for (const id of touched) {
      this.geomCache.delete(id);
      const s = this.store.getShape(id);
      if (s) this.spatial.set(id, this.geom(s).bounds);
      else {
        this.spatial.remove(id);
        if (this.selection.delete(id)) this.emitUi();
        this.faded.delete(id);
      }
    }
    if (c.added.size || c.removed.size) {
      this.orderDirty = true;
      this.childrenDirty = true;
    } else {
      for (const id of c.updated) {
        const p = c.prev.get(id);
        const n = this.store.get(id);
        if (p && n && isShape(p) && isShape(n)) {
          if (p.index !== n.index) this.orderDirty = true;
          if (p.parentId !== n.parentId) this.childrenDirty = true;
        } else {
          this.orderDirty = true;
          this.childrenDirty = true;
        }
      }
    }
    if (this.textEditor.editingId && touched.has(this.textEditor.editingId)) {
      // Someone else changed the text being edited: merge it into the textarea.
      if (!c.local) this.textEditor.remoteChanged();
      this.textEditor.sync();
    }
    this.requestRender();
    this.emitUi();
  };

  private rebuildOrder() {
    if (!this.orderDirty) return;
    const shapes = this.store.shapes();
    shapes.sort((a, b) => {
      const fa = a.type === "frame" ? 0 : 1;
      const fb = b.type === "frame" ? 0 : 1;
      return fa - fb || compareIndex(a.index, b.index) || (a.id < b.id ? -1 : 1);
    });
    this.order = shapes.map((s) => s.id);
    this.rank.clear();
    this.order.forEach((id, i) => this.rank.set(id, i));
    let max: string | null = null;
    let min: string | null = null;
    for (const s of shapes) {
      // Over-long keys never seed new keys: anything above them would exceed the cap.
      if (s.index.length > INDEX_SOFT_MAX || !isValidIndex(s.index)) continue;
      if (max === null || s.index > max) max = s.index;
      if (min === null || s.index < min) min = s.index;
    }
    this.maxIndex = max;
    this.minIndex = min;
    this.orderDirty = false;
  }

  /** Shape ids sorted back-to-front. */
  sortByZ(ids: Iterable<string>): string[] {
    this.rebuildOrder();
    return [...ids].filter((id) => this.rank.has(id)).sort((a, b) => this.rank.get(a)! - this.rank.get(b)!);
  }

  zOrder(): readonly string[] {
    this.rebuildOrder();
    return this.order;
  }

  indexAbove(n = 1): string[] {
    return this.newIndexes(() => keysBetween(this.maxIndex, null, n));
  }
  indexBelow(n = 1): string[] {
    return this.newIndexes(() => keysBetween(null, this.minIndex, n));
  }

  /**
   * Make new z-order keys. If they would get long (or any existing key is
   * long), first rewrite every shape's index to short, evenly spaced keys in
   * the current order. Keeps all keys well under the schema's 64-char cap.
   */
  private newIndexes(make: () => string[]): string[] {
    this.rebuildOrder();
    const tooLong = (keys: string[]) => keys.some((k) => k.length > INDEX_SOFT_MAX);
    let keys: string[] | null = null;
    if (!this.hasLongIndex()) {
      try {
        keys = make();
      } catch {
        keys = null;
      }
    }
    if (keys && !tooLong(keys)) return keys;
    this.rebalanceIndexes();
    this.rebuildOrder();
    return make();
  }

  private hasLongIndex(): boolean {
    for (const s of this.store.shapes()) if (s.index.length > INDEX_SOFT_MAX) return true;
    return false;
  }

  /** Rewrite all shape indexes to short keys, keeping the current z-order. */
  rebalanceIndexes() {
    this.rebuildOrder();
    // Frames render first regardless of key; give them the lowest keys so the
    // stored order matches the drawn order.
    const keys = keysBetween(null, null, this.order.length);
    const patches = this.order.map((id, i) => [id, { index: keys[i]! }] as const);
    this.store.rewrite(patches);
    this.orderDirty = true;
  }

  childrenOf(frameId: string): string[] {
    if (this.childrenDirty) {
      this.children.clear();
      for (const s of this.store.shapes()) {
        if (s.parentId.startsWith("shape:")) {
          const set = this.children.get(s.parentId) ?? new Set();
          set.add(s.id);
          this.children.set(s.parentId, set);
        }
      }
      this.childrenDirty = false;
    }
    return [...(this.children.get(frameId) ?? [])];
  }

  /** ids plus children of any frames among them. */
  withDescendants(ids: Iterable<string>): Set<string> {
    const out = new Set<string>();
    for (const id of ids) {
      out.add(id);
      const s = this.store.getShape(id);
      if (s?.type === "frame") for (const c of this.childrenOf(id)) out.add(c);
    }
    return out;
  }

  // ===================================================================
  // Queries
  // ===================================================================
  get viewport(): Box {
    return viewportBounds(this.camera, this.width, this.height);
  }

  screenToPage(p: Vec) {
    return screenToPage(this.camera, p);
  }
  pageToScreen(p: Vec) {
    return pageToScreen(this.camera, p);
  }

  /** Topmost shape at a page point. */
  getShapeAt(
    p: Vec, opts: { margin?: number; filter?: (s: ShapeRecord) => boolean; includeLocked?: boolean } = {},
  ): ShapeRecord | null {
    const margin = (opts.margin ?? 8) / this.camera.z;
    const frameLabelPad = 30 / this.camera.z;
    // Frame titles sit above the frame, so look a little further down for frames.
    const ids = this.spatial.query({ x: p.x - margin, y: p.y - margin, w: margin * 2, h: margin * 2 + frameLabelPad });
    const sorted = this.sortByZ(ids).reverse();
    for (const id of sorted) {
      const s = this.store.getShape(id);
      if (!s || (s.isLocked && !opts.includeLocked)) continue;
      if (this.hidden?.(s)) continue;
      if (opts.filter && !opts.filter(s)) continue;
      if (hitShape(s, this.geom(s), p, margin, this.camera.z)) return s;
    }
    return null;
  }

  /** Link or comment badge under a page point (topmost shape first). */
  badgeAt(p: Vec): { shape: ShapeRecord; kind: "link" | "comment" } | null {
    const r = 30 / this.camera.z;
    const ids = this.sortByZ(this.spatial.query({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 })).reverse();
    for (const id of ids) {
      const s = this.store.getShape(id);
      if (!s || this.isHidden(s) || (s.type !== "sticky" && s.type !== "text" && s.type !== "geo")) continue;
      const g = this.geom(s);
      const q = g.rotation ? rotateAround(p, boxCenter(g.box), -g.rotation) : p;
      for (const b of shapeBadges(s, g.box, this.camera.z)) {
        if (q.x >= b.box.x && q.y >= b.box.y && q.x <= b.box.x + b.box.w && q.y <= b.box.y + b.box.h) return { shape: s, kind: b.kind };
      }
    }
    return null;
  }

  shapesInBox(b: Box): string[] {
    const out: string[] = [];
    for (const id of this.spatial.query(b)) {
      const s = this.store.getShape(id);
      if (s && !s.isLocked && !this.hidden?.(s) && shapeTouchesBox(s, this.geom(s), b)) out.push(id);
    }
    return out;
  }

  /** Topmost frame containing a page point, excluding some ids. */
  frameAt(p: Vec, exclude: Set<string>): ShapeOf<"frame"> | null {
    const ids = this.sortByZ(this.spatial.query({ x: p.x, y: p.y, w: 0, h: 0 })).reverse();
    for (const id of ids) {
      if (exclude.has(id)) continue;
      const s = this.store.getShape(id);
      if (s?.type !== "frame") continue;
      const b = this.geom(s).box;
      if (p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h) return s;
    }
    return null;
  }

  selectedShapes(): ShapeRecord[] {
    return this.sortByZ(this.selection).map((id) => this.store.getShape(id)!).filter(Boolean);
  }

  /** Box + rotation of the selection handles frame. */
  selectionFrame(): { box: Box; rotation: number; single: ShapeRecord | null } | null {
    const shapes = this.selectedShapes();
    if (!shapes.length) return null;
    if (shapes.length === 1) {
      const s = shapes[0]!;
      const g = this.geom(s);
      return { box: g.box, rotation: g.rotation, single: s };
    }
    const pts: Vec[] = [];
    for (const s of shapes) { const g = this.geom(s); pts.push(...(g.path ?? g.outline)); }
    return { box: boundsOfPoints(pts), rotation: 0, single: null };
  }

  /** Handles in page space for the current selection. */
  handles(): Array<{ id: HandleId; p: Vec }> {
    const f = this.selectionFrame();
    if (!f) return [];
    if (this.textEditor.editingId) return [];
    // Locked shapes can be selected (to unlock them) but not resized.
    if (this.selectedShapes().every((x) => x.isLocked)) return [];
    const s = f.single;
    if (s?.type === "arrow") {
      const g = this.geom(s);
      const [a, b] = g.outline as [Vec, Vec];
      const hs: Array<{ id: HandleId; p: Vec }> = [{ id: "start", p: a }, { id: "end", p: b }];
      if (s.isLocked) return hs;
      if (s.props.kind === "elbow" && g.path) {
        // One handle per segment long enough on screen to grab apart from its neighbours.
        g.path.forEach((p, k) => {
          const q = g.path![k + 1];
          if (q && dist(p, q) * this.camera.z > 28) hs.push({ id: `seg:${k}`, p: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } });
        });
        return hs;
      }
      // Bend handle only when the arrow is long enough on screen to grab it apart from the ends.
      if (dist(a, b) * this.camera.z > 40) hs.push({ id: "mid", p: bendHandlePoint(g.path ?? g.outline, g.bendSeg) });
      return hs;
    }
    const { box, rotation } = f;
    const c = boxCenter(box);
    const local: Array<[HandleId, number, number]> = [
      ["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5], ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5],
    ];
    let allowed: HandleId[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
    if (s?.type === "sticky" || (s && keepsAspect(s))) allowed = ["nw", "ne", "se", "sw"];
    if (s?.type === "text") allowed = ["e", "w"];
    const screenW = box.w * this.camera.z;
    const screenH = box.h * this.camera.z;
    if (screenW < 40) allowed = allowed.filter((h) => h !== "n" && h !== "s");
    if (screenH < 40) allowed = allowed.filter((h) => h !== "e" && h !== "w");
    const out = local
      .filter(([id]) => allowed.includes(id))
      .map(([id, u, v]) => ({ id, p: rotateAround({ x: box.x + box.w * u, y: box.y + box.h * v }, c, rotation) }));
    return out;
  }

  // ===================================================================
  // Quick-create: 4 dots around a shape; click one to add a linked copy.
  // ===================================================================
  /** Shape under the pointer whose dots are showing (set on hover). */
  quickId: string | null = null;
  /** Dot under the pointer: its ghost shape is previewed. */
  quickHover: QuickDir | null = null;

  /** Page point under a hovering mouse/pen while a box tool is on: a ghost of the shape is drawn there. */
  placeAt: Vec | null = null;

  /** Ghost of the shape a click would place now, or null. */
  placePreview(): ShapeRecord | null {
    if (!this.placeAt || this.interaction || this.spaceHeld || !this.placing()) return null;
    if (this.tool === "icon") {
      const { shape, pack } = this.pendingIcon!;
      const base = (x: number, y: number) => ({
        id: tools.PLACE_PREVIEW_ID, parentId: DEFAULT_PAGE_ID, index: "a0", x, y, rotation: 0, opacity: tools.PREVIEW_OPACITY, isLocked: false, meta: {},
      });
      return this.iconRecord(shape, pack, this.placeAt, base);
    }
    return tools.isBoxTool(this.tool) ? tools.placePreview(this, this.tool, this.placeAt) : null;
  }

  /** True while a tool that places one shape per click is on (hover shows its ghost). */
  private placing(): boolean {
    return tools.isBoxTool(this.tool) || (this.tool === "icon" && !!this.pendingIcon);
  }

  private setPlaceAt(p: Vec | null) {
    if (!p && !this.placeAt) return;
    this.placeAt = p;
    this.requestRender(false);
  }

  private quickEligible(s: ShapeRecord | null | undefined): s is ShapeOf<"geo"> | ShapeOf<"sticky"> {
    return !!s && !s.isLocked && (s.type === "geo" || s.type === "sticky");
  }

  /** Shape whose dots are showing now, if any. */
  quickTarget(): ShapeOf<"geo"> | ShapeOf<"sticky"> | null {
    if (this.tool !== "select" || this.textEditor.editingId) return null;
    if (this.interaction && !(this.interaction instanceof tools.PointingInteraction && !this.interaction.inner)) return null;
    let s = this.quickId ? this.store.getShape(this.quickId) : null;
    if (!this.quickEligible(s)) {
      s = null;
      if (this.selection.size === 1) {
        const only = this.store.getShape([...this.selection][0]!);
        if (this.quickEligible(only)) s = only;
      }
    }
    if (!s) return null;
    const box = this.geom(s).box;
    // Too small on screen to tell the dots apart.
    if (Math.min(box.w, box.h) * this.camera.z < 24) return null;
    return s as ShapeOf<"geo"> | ShapeOf<"sticky">;
  }

  /** Dot positions in page space. */
  quickDots(s: ShapeRecord): Array<{ dir: QuickDir; p: Vec }> {
    const g = this.geom(s);
    const b = g.bounds;
    const off = QUICK_DOT_OFFSET / this.camera.z;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const dots: Array<{ dir: QuickDir; p: Vec }> = [
      { dir: "top", p: { x: cx, y: b.y - off } },
      { dir: "right", p: { x: b.x + b.w + off, y: cy } },
      { dir: "bottom", p: { x: cx, y: b.y + b.h + off } },
      { dir: "left", p: { x: b.x - off, y: cy } },
    ];
    if (g.rotation || !g.closed) return dots;
    // Upright shapes: each dot sits just off that side's real connection point (a chevron's notch, not its box).
    const step = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const;
    return dots.map(({ dir }) => {
      const p = sidePoint(this.contactGeom(s), dir);
      return { dir, p: { x: p.x + step[dir][0] * off, y: p.y + step[dir][1] * off } };
    });
  }

  /** Point just inside a shape's side, so an arrow started there binds to it. */
  quickEdgePoint(s: ShapeRecord, dir: QuickDir): Vec {
    const g = this.geom(s);
    const b = g.box;
    const i = 2;
    if (!g.rotation && g.closed) {
      const p = sidePoint(g, dir);
      const step = { top: [0, 1], right: [-1, 0], bottom: [0, -1], left: [1, 0] } as const;
      return { x: p.x + step[dir][0] * i, y: p.y + step[dir][1] * i };
    }
    return {
      top: { x: b.x + b.w / 2, y: b.y + i }, right: { x: b.x + b.w - i, y: b.y + b.h / 2 },
      bottom: { x: b.x + b.w / 2, y: b.y + b.h - i }, left: { x: b.x + i, y: b.y + b.h / 2 },
    }[dir];
  }

  quickDotAt(screen: Vec, touch = false): { id: string; dir: QuickDir } | null {
    const s = this.quickTarget();
    if (!s) return null;
    const r = touch ? 18 : 11;
    for (const d of this.quickDots(s)) if (dist(this.pageToScreen(d.p), screen) <= r) return { id: s.id, dir: d.dir };
    return null;
  }

  /** Where quick-create would put the new shape (skips over occupied spots). */
  quickBox(s: ShapeRecord, dir: QuickDir): Box {
    const b = this.geom(s).box;
    const step = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] }[dir] as [number, number];
    const dx = step[0] * (b.w + QUICK_GAP), dy = step[1] * (b.h + QUICK_GAP);
    let box = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
    for (let i = 0; i < 10; i++) {
      const blocked = this.spatial.query(box).some((id) => {
        const o = this.store.getShape(id);
        return !!o && o.id !== s.id && o.type !== "arrow" && o.type !== "frame";
      });
      if (!blocked) break;
      box = { ...box, x: box.x + dx, y: box.y + dy };
    }
    return box;
  }

  /** Add a copy of `id` (no text) beside it, joined by an arrow. Returns the new id. */
  quickCreate(id: string, dir: QuickDir): string | null {
    const src = this.store.getShape(id);
    if (!this.quickEligible(src)) return null;
    const box = this.quickBox(src, dir);
    const [shapeIndex, arrowIndex] = this.indexAbove(2) as [string, string];
    const shape = {
      ...this.baseShape(box.x, box.y, shapeIndex),
      type: src.type,
      props: { ...src.props, text: "" },
    } as ShapeRecord;
    const frame = this.frameAt(boxCenter(box), new Set());
    if (frame) shape.parentId = frame.id;
    const a = boxCenter(this.geom(src).box);
    const b = boxCenter(box);
    const arrow: ShapeOf<"arrow"> = {
      ...this.baseShape(a.x, a.y, arrowIndex),
      type: "arrow",
      props: {
        start: { x: 0, y: 0 }, end: { x: b.x - a.x, y: b.y - a.y }, bend: 0,
        text: "", ...this.styleProps("arrow"),
      } as ShapeOf<"arrow">["props"],
    };
    const step = this.store.beginStep();
    this.store.transact(() => {
      this.store.put([shape, arrow]);
      const opposite = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;
      this.store.put([
        this.makeBinding(arrow.id, "start", src.id, EDGE_MIDPOINTS[dir]),
        this.makeBinding(arrow.id, "end", shape.id, EDGE_MIDPOINTS[opposite[dir]]),
      ]);
    }, { merge: step });
    this.quickId = shape.id;
    this.quickHover = null;
    this.setSelection([shape.id]);
    this.textEditor.start(shape.id, false, step);
    return shape.id;
  }

  /** Update hover state for dots; true if the pointer is on a dot. */
  private updateQuickHover(info: PointerInfo, hoverShape: string | null): boolean {
    const dot = this.quickDotAt(info.screen);
    const prevId = this.quickId, prevDir = this.quickHover;
    if (dot) {
      this.quickId = dot.id;
      this.quickHover = dot.dir;
    } else {
      this.quickHover = null;
      const hs = hoverShape ? this.store.getShape(hoverShape) : null;
      if (this.quickEligible(hs)) this.quickId = hs.id;
      else if (this.quickId) {
        // Keep the dots while the pointer travels from the shape out to them.
        const cur = this.store.getShape(this.quickId);
        const near = cur && expandBox(this.geom(cur).bounds, (QUICK_DOT_OFFSET + 14) / this.camera.z);
        const p = info.page;
        if (!near || p.x < near.x || p.y < near.y || p.x > near.x + near.w || p.y > near.y + near.h) this.quickId = null;
      }
    }
    if (prevId !== this.quickId || prevDir !== this.quickHover) this.requestRender(false);
    return !!dot;
  }

  /** Segment of the single selected (unlocked) elbow arrow under `page`, within `tol` screen px. */
  elbowSegmentAt(page: Vec, tol = 8): { arrowId: string; seg: number } | null {
    if (this.selection.size !== 1) return null;
    const s = this.store.getShape([...this.selection][0]!);
    if (s?.type !== "arrow" || s.props.kind !== "elbow" || s.isLocked) return null;
    const path = this.geom(s).path;
    if (!path) return null;
    let best: { arrowId: string; seg: number } | null = null;
    let bestD = tol / this.camera.z;
    for (let k = 0; k + 1 < path.length; k++) {
      const d = distToSegment(page, path[k]!, path[k + 1]!);
      if (d <= bestD) {
        bestD = d;
        best = { arrowId: s.id, seg: k };
      }
    }
    return best;
  }

  handleAt(screen: Vec, touch = false): HandleId | null {
    const r = touch ? 20 : 10;
    for (const h of this.handles()) {
      if (dist(this.pageToScreen(h.p), screen) <= r) return h.id;
    }
    return null;
  }

  contentBounds(ids?: Iterable<string>): Box | null {
    const boxes: Box[] = [];
    const list = ids ? [...ids] : this.zOrder();
    for (const id of list) {
      const s = this.store.getShape(id);
      if (s) boxes.push(this.geom(s).bounds);
    }
    return unionBoxes(boxes);
  }

  // ===================================================================
  // Camera
  // ===================================================================
  setCamera(c: Camera, opts: { follow?: boolean } = {}) {
    const z = clampZoom(c.z);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
    this.camera = { x: c.x, y: c.y, z };
    this.dirtyScene = true;
    this.dirtyOverlay = true;
    this.schedule();
    this.textEditor.sync();
    for (const l of this.cameraListeners) l(this.camera);
    if (!opts.follow) for (const l of this.userCameraListeners) l();
  }

  /** Show a page-space box (someone else's viewport) as large as fits. */
  showBox(b: Box) {
    const z = clampZoom(Math.min(this.width / b.w, this.height / b.h));
    const c = boxCenter(b);
    this.setCamera({ x: this.width / 2 / z - c.x, y: this.height / 2 / z - c.y, z }, { follow: true });
  }

  centerOn(p: Vec, z = this.camera.z) {
    this.setCamera({ x: this.width / 2 / z - p.x, y: this.height / 2 / z - p.y, z });
  }

  zoomBy(factor: number, at?: Vec) {
    const s = at ?? { x: this.width / 2, y: this.height / 2 };
    this.setCamera(zoomAt(this.camera, s, this.camera.z * factor));
  }

  zoomTo(z: number) {
    this.setCamera(zoomAt(this.camera, { x: this.width / 2, y: this.height / 2 }, z));
  }

  zoomStep(dir: 1 | -1) {
    this.zoomTo(nextZoomStep(this.camera.z, dir));
  }

  zoomToFit() {
    const b = this.contentBounds();
    if (!b) return this.centerOn({ x: 0, y: 0 }, 1);
    this.setCamera(fitBounds(b, this.width, this.height, 96, 1));
  }

  resetZoom() {
    this.zoomTo(1);
  }

  private resize() {
    const r = this.container.getBoundingClientRect();
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of [this.sceneCanvas, this.overlayCanvas]) {
      c.width = Math.round(this.width * this.dpr);
      c.height = Math.round(this.height * this.dpr);
      c.style.width = `${this.width}px`;
      c.style.height = `${this.height}px`;
    }
    this.requestRender();
  }

  // ===================================================================
  // Rendering
  // ===================================================================
  requestRender(scene = true) {
    if (scene) this.dirtyScene = true;
    this.dirtyOverlay = true;
    this.schedule();
  }

  private schedule() {
    if (this.frame || this.destroyed || this.suspended) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.dirtyScene) this.renderScene();
      if (this.dirtyOverlay) this.renderOverlay();
      this.dirtyScene = false;
      this.dirtyOverlay = false;
      for (const l of this.frameListeners) l();
    });
  }

  private frameListeners = new Set<() => void>();
  /** Called after every rendered frame (camera moves, drags). Keep listeners cheap: no React state. */
  subscribeFrame = (fn: () => void) => {
    this.frameListeners.add(fn);
    return () => {
      this.frameListeners.delete(fn);
    };
  };

  /** Screen-space bounds of the selection, or null if nothing is selected. */
  selectionScreenBounds(): Box | null {
    const boxes: Box[] = [];
    for (const s of this.selectedShapes()) boxes.push(this.geom(s).bounds);
    if (!boxes.length) return null;
    const b = unionBoxes(boxes);
    if (!b) return null;
    const t = this.transient;
    const dx = t ? t.dx : 0;
    const dy = t ? t.dy : 0;
    const a = this.pageToScreen({ x: b.x + dx, y: b.y + dy });
    const z = this.camera.z;
    return { x: a.x, y: a.y, w: b.w * z, h: b.h * z };
  }

  /** True while a drag, resize or other pointer interaction is running. */
  get isInteracting(): boolean {
    return !!this.interaction && !(this.interaction instanceof tools.PanInteraction);
  }

  renderEnv(zoom = this.camera.z): RenderEnv {
    return { zoom, geom: this.geom, editingId: this.textEditor.editingId, faded: this.faded, animate: true, engage: this.engageCard };
  }

  // ===================================================================
  // Engage cards (activity, join card)
  // ===================================================================
  /** Live engage session info the cards draw with. Set by EngageHost; never stored on cards. */
  engageCard: EngageCardContext = NO_ENGAGE;
  /** Screen point under the mouse while it is over an activity card with hover detail (page point is derived at draw time, so pan and zoom stay right). */
  cardPointer: Vec | null = null;
  setEngageCard(c: EngageCardContext) {
    const cur = this.engageCard;
    if (cur.liveSessionId === c.liveSessionId && cur.joinUrl === c.joinUrl && cur.participants === c.participants) return;
    this.engageCard = c;
    if (this.store.shapes().some((s) => s.type === "activity" || s.type === "joincard")) this.requestRender();
  }
  private activityEditListeners = new Set<(id: string) => void>();
  /** Double click on a draft or closed activity card asks the app to open its editor. */
  subscribeActivityEdit(l: (id: string) => void) {
    this.activityEditListeners.add(l);
    return () => {
      this.activityEditListeners.delete(l);
    };
  }
  /** Open the editor for an activity card, or toast when it is live. */
  editActivity(id: string): boolean {
    const s = this.store.getShape(id);
    if (s?.type !== "activity") return false;
    if (cardState(s.results ?? null, this.engageCard.liveSessionId) === "open") {
      this.toast("Stop the activity to edit it.");
      return false;
    }
    for (const l of this.activityEditListeners) l(id);
    return true;
  }

  private renderScene() {
    const ctx = this.sceneCtx;
    const { dpr, camera: c } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBackgroundCached(ctx, this.width, this.height, ACTIVE_THEME.canvas.background, dpr);
    if (this.prefs.get().grid) drawGrid(ctx, c, this.width, this.height, ACTIVE_THEME.canvas.grid, dpr);
    ctx.setTransform(dpr * c.z, 0, 0, dpr * c.z, dpr * c.z * c.x, dpr * c.z * c.y);
    const vp = expandBox(this.viewport, 64 / c.z);
    const visible = new Set(this.spatial.query(vp));
    const t = this.transient;
    if (t) for (const id of t.ids) visible.add(id);
    for (const id of this.selection) visible.add(id);
    // Frosted glass re-reads the canvas per surface: skip it while dragging on a crowded view.
    const env = { ...this.renderEnv(), frost: !(this.isInteracting && visible.size > 150) };
    beginMediaFrame();
    beginGlassFrame(60);
    for (const id of this.sortByZ(visible)) {
      const s = this.store.getShape(id);
      if (!s || this.hidden?.(s)) continue;
      if (t && t.ids.has(id)) {
        ctx.save();
        ctx.translate(t.dx, t.dy);
        drawShape(ctx, s, env);
        ctx.restore();
      } else drawShape(ctx, s, env);
    }
    // Keep visible GIFs moving (~15 fps) without redrawing every display frame.
    if (endMediaFrame() && !this.gifTimer) {
      this.gifTimer = setTimeout(() => {
        this.gifTimer = 0;
        this.requestRender();
      }, 66);
    }
  }

  /** Hover detail of the activity card under the mouse, drawn in page space on the overlay. */
  private renderCardHover(ctx: CanvasRenderingContext2D) {
    const pt = this.cardPointer;
    const s = this.hoverId && pt && !this.interaction && this.tool === "select" ? this.store.getShape(this.hoverId) : null;
    if (!s || s.type !== "activity") return;
    // Pan or zoom may have moved the card away from a resting mouse.
    const page = this.screenToPage(pt!);
    if (this.getShapeAt(page)?.id !== s.id) return;
    const z = this.camera.z;
    const o = this.pageToScreen({ x: 0, y: 0 });
    ctx.save();
    try {
      ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * o.x, this.dpr * o.y);
      drawActivityHover(ctx, s, { zoom: z, engage: this.engageCard }, page);
    } finally {
      ctx.restore();
    }
  }

  private renderOverlay() {
    const ctx = this.overlayCtx;
    const { dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const toS = (p: Vec) => {
      const t = this.transient;
      return this.pageToScreen(t ? { x: p.x + t.dx, y: p.y + t.dy } : p);
    };
    const poly = (pts: Vec[], closed: boolean) => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const s = toS(p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      if (closed) ctx.closePath();
    };
    this.renderPlacePreview(ctx);
    this.renderCardHover(ctx);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ACCENT;
    // Hover and binding hints
    for (const id of [this.hoverId, this.bindHintId]) {
      if (!id || this.selection.has(id)) continue;
      const s = this.store.getShape(id);
      if (!s) continue;
      const g = this.geom(s);
      ctx.lineWidth = id === this.bindHintId ? 3 : 1.5;
      ctx.globalAlpha = id === this.bindHintId ? 0.6 : 0.5;
      poly(g.closed ? boxCorners(g.box, g.rotation) : g.path ?? g.outline, g.closed);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (id === this.bindHintId && g.closed) {
        // Side midpoints: where a new connection attaches by default.
        ctx.fillStyle = ACCENT;
        const cg = this.contactGeom(s);
        // Every point a connection snaps to (vertices and edge midpoints of polygon shapes).
        for (const sp of snapPoints(cg)) {
          const m = toS(nearestOnOutline(sp, cg.outline).point);
          ctx.beginPath();
          ctx.arc(m.x, m.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.lineWidth = 1.5;
    // Selection
    const many = this.selection.size > 300;
    if (!many) {
      for (const id of this.selection) {
        const s = this.store.getShape(id);
        if (!s) continue;
        const g = this.geom(s);
        poly(g.closed ? boxCorners(g.box, g.rotation) : g.path ?? g.outline, g.closed);
        ctx.stroke();
      }
    }
    const f = this.selectionFrame();
    if (f && !this.textEditor.editingId && !(f.single?.type === "arrow")) {
      if (this.selection.size > 1) {
        poly(boxCorners(f.box, f.rotation), true);
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (!this.interaction || (this.interaction instanceof tools.PointingInteraction && !this.interaction.inner)) {
      for (const h of this.handles()) {
        const s = toS(h.p);
        ctx.beginPath();
        if (h.id === "mid" || segmentOf(h.id) !== null) {
          ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = ACCENT;
          ctx.fill();
          continue;
        }
        if (h.id === "start" || h.id === "end") ctx.arc(s.x, s.y, 5.5, 0, Math.PI * 2);
        else ctx.rect(s.x - 4.5, s.y - 4.5, 9, 9);
        ctx.fillStyle = HANDLE_FILL;
        ctx.fill();
        ctx.stroke();
      }
    }
    this.renderQuick(ctx);
    if (this.interaction instanceof tools.FreeRotateInteraction) this.renderFreeRotate(ctx, this.interaction);
    // Marquee
    if (this.marquee) {
      const a = this.pageToScreen({ x: this.marquee.x, y: this.marquee.y });
      const w = this.marquee.w * this.camera.z;
      const h = this.marquee.h * this.camera.z;
      ctx.fillStyle = withAlpha(ACCENT, 0.08);
      ctx.fillRect(a.x, a.y, w, h);
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, w, h);
    }
    // Snap guides
    if (this.guides.length) {
      ctx.strokeStyle = SNAP_GUIDE;
      ctx.lineWidth = 1;
      for (const g of this.guides) {
        const a = this.pageToScreen({ x: g.x1, y: g.y1 });
        const b = this.pageToScreen({ x: g.x2, y: g.y2 });
        ctx.beginPath();
        ctx.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5);
        ctx.lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5);
        ctx.stroke();
      }
    }
    if (this.peers.length) this.renderPeers(ctx, poly);
  }

  /** Translucent ghost of the shape a click would place, under the cursor. */
  private renderPlacePreview(ctx: CanvasRenderingContext2D) {
    const s = this.placePreview();
    if (!s) return;
    const { dpr, camera: c } = this;
    const resolve = this.resolveArrow;
    ctx.save();
    ctx.setTransform(dpr * c.z, 0, 0, dpr * c.z, dpr * c.z * c.x, dpr * c.z * c.y);
    // Own geometry: the preview never enters the shared geom cache.
    drawShape(ctx, s, { zoom: c.z, geom: (r) => computeGeom(r, resolve), frost: false, badges: false });
    ctx.restore();
  }

  /** Free rotate: a spoke from the pivot to the pointer and the angle turned. */
  private renderFreeRotate(ctx: CanvasRenderingContext2D, it: tools.FreeRotateInteraction) {
    const c = this.pageToScreen(it.pivot);
    const p = this.pageToScreen(it.pointer);
    ctx.save();
    ctx.strokeStyle = ACCENT;
    ctx.fillStyle = ACCENT;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const label = `${toDegrees(it.angle)}°`;
    ctx.font = `600 12px ${FONT_FAMILY}`;
    const w = ctx.measureText(label).width + 12;
    const x = p.x + 14, y = p.y + 14;
    ctx.fillRect(x, y, w, 20);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + 6, y + 10);
    ctx.restore();
  }

  private renderQuick(ctx: CanvasRenderingContext2D) {
    const s = this.quickTarget();
    if (!s) return;
    ctx.save();
    if (this.quickHover) {
      // Ghost of the shape a click would add, with its arrow.
      const box = this.quickBox(s, this.quickHover);
      const a = this.pageToScreen(boxCenter(this.geom(s).box));
      const tl = this.pageToScreen({ x: box.x, y: box.y });
      const w = box.w * this.camera.z, h = box.h * this.camera.z;
      const b = { x: tl.x + w / 2, y: tl.y + h / 2 };
      const src = this.geom(s).bounds;
      const sw = (src.w * this.camera.z) / 2, sh = (src.h * this.camera.z) / 2;
      const horiz = this.quickHover === "left" || this.quickHover === "right";
      const sign = this.quickHover === "right" || this.quickHover === "bottom" ? 1 : -1;
      const from = horiz ? { x: a.x + sign * sw, y: a.y } : { x: a.x, y: a.y + sign * sh };
      const to = horiz ? { x: b.x - sign * (w / 2 + 4), y: b.y } : { x: b.x, y: b.y - sign * (h / 2 + 4) };
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = HANDLE_FILL;
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.roundRect(tl.x, tl.y, w, h, Math.min(8, w / 4, h / 4));
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const ang = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - 9 * Math.cos(ang - 0.45), to.y - 9 * Math.sin(ang - 0.45));
      ctx.lineTo(to.x - 9 * Math.cos(ang + 0.45), to.y - 9 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fillStyle = ACCENT;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ACCENT;
    for (const d of this.quickDots(s)) {
      const p = this.pageToScreen(d.p);
      const on = d.dir === this.quickHover;
      ctx.beginPath();
      ctx.arc(p.x, p.y, on ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = on ? ACCENT : HANDLE_FILL;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Remote selections (outlines in each peer's color) and cursors with name labels. */
  private renderPeers(ctx: CanvasRenderingContext2D, poly: (pts: Vec[], closed: boolean) => void) {
    ctx.save();
    ctx.lineWidth = 2;
    for (const peer of this.peers) {
      ctx.strokeStyle = peer.user.color;
      let n = 0;
      for (const id of peer.selection) {
        if (++n > 300) break;
        const s = this.store.getShape(id);
        if (!s) continue;
        const g = this.geom(s);
        poly(g.closed ? boxCorners(expandBox(g.box, 3 / this.camera.z), g.rotation) : g.path ?? g.outline, g.closed);
        ctx.stroke();
      }
    }
    ctx.font = `600 12px ${FONT_FAMILY}`;
    ctx.textBaseline = "middle";
    for (const peer of this.peers) {
      if (!peer.cursor) continue;
      const p = this.pageToScreen(peer.cursor);
      if (p.x < -40 || p.y < -40 || p.x > this.width + 40 || p.y > this.height + 40) continue;
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 17);
      ctx.lineTo(x + 4.5, y + 13);
      ctx.lineTo(x + 8, y + 20);
      ctx.lineTo(x + 10.5, y + 19);
      ctx.lineTo(x + 7.2, y + 12);
      ctx.lineTo(x + 12.5, y + 12);
      ctx.closePath();
      ctx.fillStyle = peer.user.color;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      const label = peer.user.isAgent ? `${peer.user.name} · AI` : peer.user.name;
      const w = Math.ceil(ctx.measureText(label).width) + 12;
      const lx = x + 12;
      const ly = y + 20;
      ctx.beginPath();
      ctx.roundRect(lx, ly, w, 20, 6);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, lx + 6, ly + 10.5);
    }
    ctx.restore();
  }

  // ===================================================================
  // Selection and tools
  // ===================================================================
  setSelection(ids: Iterable<string>) {
    const next = new Set([...ids].filter((id) => {
      const s = this.store.getShape(id);
      return !!s && !this.isHidden(s);
    }));
    if (next.size === this.selection.size && [...next].every((id) => this.selection.has(id))) return;
    this.selection = next;
    this.requestRender(false);
    this.emitUi();
  }

  selectAll() {
    this.setTool("select");
    this.setSelection(this.store.shapes().filter((s) => !s.isLocked).map((s) => s.id));
  }

  setTool(tool: ToolId, geo?: GeoKind) {
    if (this.readOnly) return;
    if (this.interaction) this.cancelInteraction();
    this.textEditor.stop();
    this.tool = tool;
    this.panelPick = null;
    this.quickId = null;
    this.quickHover = null;
    if (!tools.isBoxTool(tool) && tool !== "icon") this.placeAt = null;
    this.pendingIcon = null;
    if (geo) this.geoKind = geo;
    if (tool !== "select" && tool !== "hand") this.setSelection([]);
    this.updateCursor();
    this.emitUi();
  }

  /** Resize cursor across segment `k` of the selected elbow arrow. */
  private segmentCursor(k: number): string {
    const s = this.selection.size === 1 ? this.store.getShape([...this.selection][0]!) : null;
    const path = s?.type === "arrow" ? this.geom(s).path : undefined;
    const p = path?.[k], q = path?.[k + 1];
    if (!p || !q) return "move";
    return Math.abs(q.y - p.y) < 1e-6 ? "ns-resize" : "ew-resize";
  }

  updateCursor(hoverHandle?: HandleId | null) {
    let c = "default";
    if (this.tool === "hand" || this.spaceHeld) c = this.interaction instanceof tools.PanInteraction ? "grabbing" : "grab";
    else if (this.tool === "eraser") c = "cell";
    else if (this.tool !== "select") c = "crosshair";
    else if (hoverHandle && segmentOf(hoverHandle) !== null) c = this.segmentCursor(segmentOf(hoverHandle)!);
    else if (hoverHandle) c = HANDLE_CURSOR[hoverHandle] ?? "default";
    else if (this.hoverId) c = "move";
    this.overlayCanvas.style.cursor = c;
  }

  /** Open live edit (a color drag): style writes until endLiveEdit fold into one undo step. */
  private liveStep: UndoStep | null = null;
  beginLiveEdit() {
    this.liveStep = this.store.beginStep();
  }
  endLiveEdit() {
    this.liveStep = null;
  }
  private get liveOpts() {
    return this.liveStep ? { merge: this.liveStep } : undefined;
  }

  /** Change style of selected shapes, and the default for new shapes. */
  setStyle<K extends keyof Styles>(key: K, value: Styles[K]) {
    // Remember it for new objects of the selected types, or of the active tool's type.
    const prop = key === "stickyColor" ? "color" : key;
    if (key === "geo") this.geoKind = value as GeoKind;
    else {
      // Locked objects don't change, so they don't change the defaults either.
      const styled = this.selectedShapes().filter((s) => STYLE_TYPE_SET.has(s.type));
      const fromTool = key !== "stickyColor" && !styled.length;
      const targets = key === "stickyColor" ? new Set<StyleType>(["sticky"])
        : fromTool ? new Set([this.toolStyleType()]) : new Set(styled.filter((s) => !s.isLocked).map((s) => s.type as StyleType));
      for (const t of targets) if (STYLE_DEFAULT_KEYS[t].includes(prop)) (this.typeStyles[t] as Record<string, unknown>)[prop] = value;
      // A color picked for the Shape tool colors the whole shape (as createGeo does), not just its border.
      if (fromTool && prop === "color" && targets.has("geo")) delete this.typeStyles.geo.fillColor;
    }
    const patches: Array<[string, RecordPatch]> = [];
    for (const s of this.selectedShapes()) {
      if (s.isLocked) continue;
      const p = s.props as Record<string, unknown>;
      // `kind` is optional on arrows, so `key in p` can miss it.
      if (s.type === "arrow" && key === "kind") patches.push([s.id, { props: { kind: value, bend: 0 } }]);
      else if (key in p || (s.type === "arrow" && ARROW_STYLE_KEYS.has(key))) patches.push([s.id, { props: { [key]: value } }]);
    }
    if (patches.length) this.store.updateMany(patches, this.liveOpts);
    this.emitUi();
  }

  /** Flip selected arrows' direction by swapping their arrowheads. */
  reverseArrows() {
    const patches: Array<[string, RecordPatch]> = [];
    for (const s of this.selectedShapes()) {
      if (s.type !== "arrow" || s.isLocked) continue;
      patches.push([s.id, { props: { arrowheadStart: s.props.arrowheadEnd, arrowheadEnd: s.props.arrowheadStart } }]);
    }
    if (patches.length) this.store.updateMany(patches);
    this.emitUi();
  }

  /** Selected shapes that rotate / flip can change (no frames, no locked shapes). */
  turnable(): Turnable[] {
    return this.selectedShapes().filter(canTurn).map((rec) => ({ rec, geom: this.geom(rec) }));
  }

  /** Rotate the selection by `degrees` (clockwise on screen) around its center. */
  rotateSelection(degrees: number) {
    const items = this.turnable();
    if (!items.length || !Number.isFinite(degrees)) return;
    this.store.updateMany(rotatePatches(items, (degrees * Math.PI) / 180, pivotOf(items)));
    this.emitUi();
  }

  /** Set each selected shape's rotation to `degrees` (0 = upright). */
  setRotation(degrees: number) {
    const items = this.turnable();
    if (!items.length || !Number.isFinite(degrees)) return;
    this.store.updateMany(setRotationPatches(items, (degrees * Math.PI) / 180));
    this.emitUi();
  }

  /** Mirror the selection left-right or top-bottom across its center. */
  flipSelection(axis: FlipAxis) {
    const items = this.turnable();
    if (!items.length) return;
    this.store.updateMany(flipPatches(items, axis, pivotOf(items), this.store.bindings()));
    this.emitUi();
  }

  /**
   * Free rotate: the selection follows the pointer around its center until a click
   * (commit) or Esc (cancel). Snaps to every 45°; Shift snaps to 15°.
   */
  startFreeRotate() {
    if (!this.turnable().length) return;
    if (this.interaction) this.cancelInteraction();
    this.textEditor.stop();
    this.interaction = new tools.FreeRotateInteraction(this, this.screenToPage(this.lastPointer));
    this.overlayCanvas.style.cursor = "grabbing";
    this.requestRender();
  }

  /**
   * Patch props on selected shapes whose type is in `types` (all if omitted).
   * Only keys the shape type supports are written; `undefined` clears a key.
   */
  setProps(patch: Record<string, unknown>, types?: readonly string[]) {
    const patches: Array<[string, RecordPatch]> = [];
    const touched = new Set<StyleType>();
    for (const s of this.selectedShapes()) {
      if (types && !types.includes(s.type)) continue;
      if (s.isLocked) continue;
      patches.push([s.id, { props: patch }]);
      if (STYLE_TYPE_SET.has(s.type)) touched.add(s.type as StyleType);
    }
    for (const t of touched) this.remember(t, patch);
    if (patches.length) this.store.updateMany(patches, this.liveOpts);
    this.emitUi();
  }

  /** Lock or unlock the selection (locked shapes can be selected by click, not moved or edited). */
  setLocked(locked: boolean) {
    const patches: Array<[string, RecordPatch]> = [];
    for (const s of this.selectedShapes()) if (s.isLocked !== locked) patches.push([s.id, { isLocked: locked }]);
    if (patches.length) this.store.updateMany(patches);
    if (locked) this.textEditor.stop();
    this.requestRender();
    this.emitUi();
  }

  /**
   * Turn selected sticky notes, text and shapes into another kind, keeping
   * id, position, size, text and text styling (arrows stay attached).
   */
  convertSelection(target: "sticky" | "sticky-wide" | "text" | GeoKind) {
    const out: ShapeRecord[] = [];
    for (const s of this.selectedShapes()) {
      if (s.isLocked || (s.type !== "sticky" && s.type !== "text" && s.type !== "geo")) continue;
      const box = this.geom(s).box;
      const p = s.props as Record<string, unknown>;
      const keep: Record<string, unknown> = {};
      for (const k of TEXT_STYLE_KEYS) if (p[k] !== undefined) keep[k] = p[k];
      const common = { ...keep, text: s.props.text, align: s.props.align, size: s.props.size };
      const base = { ...s, meta: s.meta };
      if (target === "sticky" || target === "sticky-wide") {
        const h = s.type === "sticky" ? s.props.h : Math.max(Math.min(box.w, box.h), 80);
        const w = target === "sticky" ? h : h * 2;
        if (s.type === "sticky" && s.props.w === w) continue;
        const color = s.type === "sticky" ? s.props.color : this.typeStyles.sticky.color;
        out.push({ ...base, type: "sticky", props: { ...common, w, h, color } } as ShapeRecord);
      } else if (target === "text") {
        if (s.type === "text") continue;
        const color = s.type === "geo" ? s.props.color : "black";
        out.push({ ...base, type: "text", props: { ...common, w: Math.max(box.w, 40), color, autoSize: false } } as ShapeRecord);
      } else {
        if (s.type === "geo") {
          if (s.props.geo !== target) out.push({ ...s, props: { ...s.props, geo: target } });
          continue;
        }
        const color = s.type === "sticky" ? s.props.color : s.props.color;
        const fill: FillKind = s.type === "sticky" ? "solid" : "none";
        out.push({
          ...base, type: "geo",
          props: { ...common, w: Math.max(box.w, 40), h: Math.max(box.h, 40), geo: target, color, fill, dash: "solid" },
        } as ShapeRecord);
      }
    }
    if (out.length) this.store.put(out);
    this.requestRender();
    this.emitUi();
  }

  /** Open a shape's link in a new tab (only safe protocols). */
  openLink(s: ShapeRecord) {
    const href = safeLinkHref((s.props as Record<string, unknown>).link);
    if (!href) return this.toast("This link can't be opened.");
    window.open(href, "_blank", "noopener,noreferrer");
  }

  /** Ask the context toolbar to open a panel for the selection. */
  requestPanel(name: PanelRequest["name"]) {
    this.panelReq = { name, seq: (this.panelReq?.seq ?? 0) + 1 };
    this.emitUi();
  }
  private panelReq: PanelRequest | null = null;

  /** Updates (comments) sidebar, opened from the top bar. */
  updatesOpen = false;
  /** Set by a top bar that renders its own Updates button; hides the fallback floating button. */
  hasUpdatesButton = false;
  /** Open comment threads on this board (kept current by the comments layer). */
  private openComments = 0;
  openCommentCount() {
    return this.openComments;
  }
  setOpenCommentCount(n: number) {
    if (n === this.openComments) return;
    this.openComments = n;
    this.emitUi();
  }
  setUpdatesOpen(open: boolean) {
    this.updatesOpen = open;
    this.emitUi();
  }
  toggleUpdates() {
    this.setUpdatesOpen(!this.updatesOpen);
  }

  // ===================================================================
  // Commands
  // ===================================================================
  baseShape(x: number, y: number, index?: string) {
    return {
      id: createShapeId(),
      parentId: DEFAULT_PAGE_ID,
      index: index ?? this.indexAbove(1)[0]!,
      x, y, rotation: 0, opacity: 1, isLocked: false, meta: {},
    };
  }

  /** Pasted SVG markup becomes an icon shape. False if it isn't a usable SVG. */
  pasteSvg(text: string): boolean {
    try {
      const c = sanitizeSvg(text);
      this.insertIcon({ id: "pasted", name: "SVG", svg: c.svg, w: c.width, h: c.height, recolor: c.recolorable });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Add a shape-pack shape (SVG icon). Small icons are scaled up to a usable size;
   * notation shapes (tasks, pools) keep their drawn size. Returns the new shape.
   */
  private lastIcon: { at: Vec; n: number } | null = null;
  insertIcon(shape: PackShape, packId?: string, center?: Vec): ShapeOf<"icon"> | null {
    let c = center;
    if (!c) {
      // Repeated clicks in the panel cascade instead of stacking on one spot.
      const mid = boxCenter(this.viewport);
      const same = this.lastIcon && dist(this.lastIcon.at, mid) < 1;
      const n = same ? this.lastIcon!.n + 1 : 0;
      this.lastIcon = { at: mid, n };
      const step = 24 / this.camera.z;
      c = { x: mid.x + (n % 10) * step, y: mid.y + (n % 10) * step };
    }
    const s = this.iconRecord(shape, packId, c, (x, y) => this.baseShape(x, y));
    const frame = this.frameAt(c, new Set());
    if (frame) s.parentId = frame.id;
    let failed = 0;
    this.store.transact(() => { failed = this.store.put([s]); });
    // Rejected (unsafe SVG or over a board cap): don't select a shape that doesn't exist.
    if (failed || !this.store.getShape(s.id)) return null;
    this.setTool("select");
    this.setSelection([s.id]);
    return s;
  }

  /** Icon record for a pack shape centred on `c`. Small icons scale up; big ones down. */
  iconRecord(shape: PackShape, packId: string | undefined, c: Vec, base: (x: number, y: number) => ReturnType<Editor["baseShape"]>): ShapeOf<"icon"> {
    const long = Math.max(shape.w, shape.h);
    const scale = long < 64 ? 64 / long : long > 400 ? 400 / long : 1;
    const w = Math.max(1, Math.round(shape.w * scale));
    const h = Math.max(1, Math.round(shape.h * scale));
    return {
      ...base(Math.round(c.x - w / 2), Math.round(c.y - h / 2)),
      type: "icon",
      props: {
        w, h, svg: shape.svg, name: shape.name.slice(0, 200),
        color: shape.recolor ? this.typeStyles.geo.color : "black",
        ...(packId ? { pack: packId.slice(0, 100) } : {}), shape: shape.id.slice(0, 100),
      },
    };
  }

  /**
   * Shapes panel tile that armed the current tool (e.g. "geo:ellipse", "pack:uml/class").
   * The panel highlights it; any tool change clears it.
   */
  panelPick: string | null = null;

  /** Mark the tool just armed as picked from the shapes panel tile `key`. */
  setPanelPick(key: string) {
    this.panelPick = key;
    this.emitUi();
  }

  private placedListeners = new Set<() => void>();
  /** Called when a click with a placing tool adds a shape, before the tool returns to Select. */
  onPlaced = (fn: () => void) => {
    this.placedListeners.add(fn);
    return () => {
      this.placedListeners.delete(fn);
    };
  };
  notifyPlaced() {
    for (const l of this.placedListeners) l();
  }

  /** Pack shape waiting to be placed by the "icon" tool (shapes panel click). */
  pendingIcon: { shape: PackShape; pack?: string } | null = null;

  /** Arm placement of a pack shape: it follows the cursor as a ghost; a board click places it. */
  armIcon(shape: PackShape, pack?: string) {
    this.setTool("icon");
    this.pendingIcon = { shape, pack };
    this.emitUi();
  }

  /** Place a geo shape centered on a page point (shapes panel click/drop). Selects it. */
  createGeo(geo: GeoKind, center: Vec, opts: { color?: ColorName; fill?: FillKind } = {}): ShapeOf<"geo"> {
    const [w, h] = this.geoSize(geo);
    const style = this.styleProps("geo");
    // A chosen border color also colors the fill (as the theme's fill color would not match it).
    if (opts.color) delete style.fillColor;
    const s: ShapeOf<"geo"> = {
      ...this.baseShape(center.x - w / 2, center.y - h / 2),
      type: "geo",
      props: {
        ...(style as Omit<ShapeOf<"geo">["props"], "w" | "h" | "geo" | "text">),
        w, h, geo, text: "",
        ...(opts.color ? { color: opts.color } : {}), ...(opts.fill ? { fill: opts.fill } : {}),
      },
    };
    const frame = this.frameAt(center, new Set());
    if (frame) s.parentId = frame.id;
    this.store.put([s]);
    this.setTool("select");
    this.setSelection([s.id]);
    return s;
  }

  /** Center of the visible board area, in page space. */
  viewCenter(): Vec {
    return this.screenToPage({ x: this.width / 2, y: this.height / 2 });
  }

  /** Shapes dragged in from the shapes panel (see SHAPE_DRAG_TYPE). */
  private attachShapeDrop() {
    const el = this.container;
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes(SHAPE_DRAG_TYPE)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }
    };
    const drop = (e: DragEvent) => {
      const raw = e.dataTransfer?.getData(SHAPE_DRAG_TYPE);
      if (!raw) return;
      e.preventDefault();
      let d: { geo?: unknown; color?: unknown; fill?: unknown };
      try {
        d = JSON.parse(raw) as typeof d;
      } catch {
        return;
      }
      if (typeof d.geo !== "string" || !hasShape(d.geo)) return;
      const r = el.getBoundingClientRect();
      const p = this.screenToPage({ x: e.clientX - r.left, y: e.clientY - r.top });
      const color = typeof d.color === "string" && d.color in PALETTE ? (d.color as ColorName) : undefined;
      const fill = d.fill === "none" || d.fill === "semi" || d.fill === "solid" || d.fill === "white" ? d.fill : undefined;
      this.createGeo(d.geo, p, { color, fill });
      this.overlayCanvas.focus();
    };
    el.addEventListener("dragover", over);
    el.addEventListener("drop", drop);
    this.disposers.push(() => {
      el.removeEventListener("dragover", over);
      el.removeEventListener("drop", drop);
    });
  }

  createSticky(center: Vec, color = this.typeStyles.sticky.color): ShapeOf<"sticky"> {
    const { w, h } = this.typeStyles.sticky;
    const s: ShapeOf<"sticky"> = {
      ...this.baseShape(center.x - w / 2, center.y - h / 2),
      type: "sticky",
      props: { ...(this.styleProps("sticky") as Omit<ShapeOf<"sticky">["props"], "text">), color, text: "" },
    };
    const frame = this.frameAt(center, new Set());
    if (frame) s.parentId = frame.id;
    this.store.put([s]);
    return s;
  }

  /**
   * Place an emoji, sticker or GIF from the picker at the viewport center (or `at`),
   * select it and switch to Select. Repeated picks fan out so they don't stack.
   */
  insertMedia(item: MediaItem, at?: Vec): ShapeRecord | null {
    let w: number, h: number;
    let s: ShapeRecord;
    const c = at ?? boxCenter(this.viewport);
    if (!at) {
      const n = this.mediaFan.center && dist(this.mediaFan.center, c) < 1 ? this.mediaFan.n + 1 : 0;
      this.mediaFan = { center: { ...c }, n };
      c.x += (n % 6) * 36;
      c.y += (n % 6) * 24;
    }
    if (item.kind === "gif") {
      // Show GIFs ~240 px wide on screen, whatever the zoom.
      const aspect = item.w > 0 && item.h > 0 ? item.h / item.w : 0.75;
      w = Math.round(Math.min(2000, Math.max(40, 240 / this.camera.z)));
      h = Math.max(1, Math.round(w * aspect));
      s = {
        ...this.baseShape(c.x - w / 2, c.y - h / 2), type: "gif",
        props: { w, h, provider: "giphy", gifId: item.id, alt: item.title.slice(0, 200) },
      };
    } else {
      w = h = Math.round(Math.min(2000, Math.max(16, (item.kind === "sticker" ? 160 : 96) / this.camera.z)));
      s = {
        ...this.baseShape(c.x - w / 2, c.y - h / 2), type: "emoji",
        props: { w, h, emoji: item.emoji, sticker: item.kind === "sticker" },
      };
    }
    const parsed = parseRecord(s);
    if (!parsed || !isShape(parsed)) return null;
    const frame = this.frameAt(c, new Set());
    if (frame) parsed.parentId = frame.id;
    this.store.put([parsed]);
    this.setTool("select");
    this.setSelection([parsed.id]);
    return parsed;
  }

  deleteShapes(ids: Iterable<string>) {
    const del = new Set<string>();
    for (const id of ids) if (this.store.getShape(id)) del.add(id);
    if (!del.size) return;
    this.textEditor.stop();
    this.store.transact(() => {
      // Freeze arrows whose targets disappear; drop their bindings.
      const removeBindings: string[] = [];
      const freeze: Array<[string, RecordPatch]> = [];
      for (const id of del) {
        for (const arrowId of this.arrowsBoundTo(id)) {
          const arrow = this.store.getShape(arrowId);
          if (!arrow || arrow.type !== "arrow" || del.has(arrowId)) continue;
          const [a, b] = this.geom(arrow).outline as [Vec, Vec];
          const bs = this.bindingsOf(arrowId).filter((x) => x.toId === id);
          const props: Record<string, unknown> = {};
          for (const bnd of bs) {
            const p = bnd.terminal === "start" ? a : b;
            props[bnd.terminal] = { x: p.x - arrow.x, y: p.y - arrow.y };
            removeBindings.push(bnd.id);
          }
          freeze.push([arrowId, { props }]);
        }
        for (const bnd of this.bindingsOf(id)) removeBindings.push(bnd.id);
      }
      if (freeze.length) this.store.updateMany(freeze);
      // Children of deleted frames go back to the page.
      const reparent: Array<[string, RecordPatch]> = [];
      for (const id of del) {
        const s = this.store.getShape(id);
        if (s?.type === "frame") for (const c of this.childrenOf(id)) if (!del.has(c)) reparent.push([c, { parentId: DEFAULT_PAGE_ID }]);
      }
      if (reparent.length) this.store.updateMany(reparent);
      this.store.delete([...removeBindings, ...del]);
    });
    this.setSelection([...this.selection].filter((id) => !del.has(id)));
  }

  deleteSelection() {
    this.deleteShapes([...this.selection].filter((id) => !this.store.getShape(id)?.isLocked));
  }

  nudge(dx: number, dy: number) {
    const ids = this.withDescendants(this.selection);
    const patches: Array<[string, RecordPatch]> = [];
    for (const id of ids) {
      const s = this.store.getShape(id);
      if (s && !s.isLocked) patches.push([id, { x: s.x + dx, y: s.y + dy }]);
    }
    this.store.updateMany(patches);
  }

  bringToFront() {
    const shapes = this.selectedShapes();
    if (!shapes.length) return;
    const keys = this.indexAbove(shapes.length);
    this.store.updateMany(shapes.map((s, i) => [s.id, { index: keys[i]! }] as const));
  }

  sendToBack() {
    const shapes = this.selectedShapes();
    if (!shapes.length) return;
    const keys = this.indexBelow(shapes.length);
    this.store.updateMany(shapes.map((s, i) => [s.id, { index: keys[i]! }] as const));
  }

  undo() {
    // Cancelling a drag (or an empty new text box) already rolls back its
    // writes; that counts as the undo. Don't also undo the step before it.
    const before = this.store.undoManager.undoStack.length;
    this.cancelInteraction();
    this.textEditor.stop();
    if (this.store.undoManager.undoStack.length < before) {
      this.setSelection([...this.selection]);
      return;
    }
    this.store.undo();
    this.setSelection([...this.selection]);
  }

  redo() {
    const before = this.store.undoManager.undoStack.length;
    this.cancelInteraction();
    this.textEditor.stop();
    if (this.store.undoManager.undoStack.length < before) {
      this.setSelection([...this.selection]);
      return;
    }
    this.store.redo();
    this.setSelection([...this.selection]);
  }

  /** Records for a set of shapes: descendants plus bindings fully inside the set. */
  collectRecords(ids: Iterable<string>): AnyRecord[] {
    const set = this.withDescendants(ids);
    const out: AnyRecord[] = this.sortByZ(set).map((id) => this.store.getShape(id)!).filter(Boolean);
    for (const id of set) for (const b of this.bindingsOf(id)) if (set.has(b.toId)) out.push(b);
    return out;
  }

  /**
   * Insert copies of records with fresh ids, offset by (dx, dy), on top.
   * Records are validated; unknown references are dropped.
   */
  insertRecords(records: readonly AnyRecord[], dx: number, dy: number): string[] {
    const shapes = records.filter(isShape);
    const bindings = records.filter((r): r is BindingRecord => !isShape(r));
    if (!shapes.length) return [];
    const idMap = new Map<string, string>();
    for (const s of shapes) idMap.set(s.id, createShapeId());
    // Copies form their own groups, never joining the originals'.
    const groupMap = new Map<string, string>();
    const regroup = (meta: Record<string, unknown>) => {
      const g = meta.groupId;
      if (typeof g !== "string" || !g) return meta;
      if (!groupMap.has(g)) groupMap.set(g, createShapeId().slice("shape:".length));
      return { ...meta, groupId: groupMap.get(g)! };
    };
    const sorted = [...shapes].sort((a, b) => compareIndex(a.index, b.index));
    const keys = this.indexAbove(sorted.length);
    const out: AnyRecord[] = sorted.map((s, i) => {
      const parent = idMap.get(s.parentId);
      // Copies of activity cards start as drafts: their results stay with the original.
      return withoutResults({
        ...s, id: idMap.get(s.id)!, parentId: parent ?? DEFAULT_PAGE_ID, index: keys[i]!, x: s.x + dx, y: s.y + dy, meta: regroup(s.meta),
      } as ShapeRecord);
    });
    for (const b of bindings) {
      const from = idMap.get(b.fromId);
      const to = idMap.get(b.toId);
      if (from && to) out.push({ ...b, id: createBindingId(), fromId: from, toId: to });
    }
    this.store.put(out);
    const top = out.filter((r): r is ShapeRecord => isShape(r) && !idMap.has(r.parentId) && !r.parentId.startsWith("shape:"));
    const ids = top.map((s) => s.id);
    this.setTool("select");
    this.setSelection(ids);
    return ids;
  }

  duplicate() {
    const recs = this.collectRecords(this.selection);
    if (!recs.length) return;
    const b = this.contentBounds(this.selection);
    this.insertRecords(recs, (b?.w ?? 0) + 20, 0);
  }

  /** One sticky per non-empty line, in a grid at the viewport center. */
  pasteLines(text: string) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 2000);
    if (!lines.length) return;
    const cols = Math.ceil(Math.sqrt(lines.length));
    const gap = 20;
    const style = this.styleProps("sticky") as Omit<ShapeOf<"sticky">["props"], "text">;
    const cellW = style.w + gap, cellH = style.h + gap;
    const rows = Math.ceil(lines.length / cols);
    const c = boxCenter(this.viewport);
    const x0 = c.x - (cols * cellW - gap) / 2;
    const y0 = c.y - (rows * cellH - gap) / 2;
    const keys = this.indexAbove(lines.length);
    const recs: ShapeOf<"sticky">[] = lines.map((line, i) => ({
      ...this.baseShape(x0 + (i % cols) * cellW, y0 + Math.floor(i / cols) * cellH, keys[i]!),
      type: "sticky",
      props: { ...style, text: line.slice(0, 20_000) },
    }));
    this.store.put(recs);
    this.setTool("select");
    this.setSelection(recs.map((r) => r.id));
    this.toast(`Added ${recs.length} notes`);
  }

  pasteRecords(records: AnyRecord[]) {
    const b = this.contentBounds(records.filter(isShape).map((r) => r.id));
    // Records may not exist on this board; compute bounds directly.
    const shapes = records.filter(isShape);
    const boxes = shapes.map((s) => computeGeom(s, () => ({ a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } })).bounds);
    const bounds = unionBoxes(boxes) ?? b;
    if (!bounds) return;
    const vp = this.viewport;
    const visible = bounds.x < vp.x + vp.w && bounds.x + bounds.w > vp.x && bounds.y < vp.y + vp.h && bounds.y + bounds.h > vp.y;
    let dx = 24, dy = 24;
    if (!visible) {
      const c = boxCenter(vp);
      dx = c.x - (bounds.x + bounds.w / 2);
      dy = c.y - (bounds.y + bounds.h / 2);
    }
    this.insertRecords(records, dx, dy);
  }

  // ===================================================================
  // Input
  // ===================================================================
  private pointerInfo(e: PointerEvent | MouseEvent): PointerInfo {
    const r = this.overlayCanvas.getBoundingClientRect();
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top };
    const pe = e as PointerEvent;
    const coalesced: Vec[] = [];
    if (typeof pe.getCoalescedEvents === "function") {
      for (const ce of pe.getCoalescedEvents()) coalesced.push(this.screenToPage({ x: ce.clientX - r.left, y: ce.clientY - r.top }));
    }
    return {
      screen,
      page: this.screenToPage(screen),
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.ctrlKey || e.metaKey,
      button: e.button,
      pointerType: pe.pointerType ?? "mouse",
      pressure: pe.pointerType === "pen" ? pe.pressure || 0.5 : 0.5,
      coalesced,
    };
  }

  private attachInput() {
    const el = this.overlayCanvas;
    const on = <K extends keyof HTMLElementEventMap>(
      t: EventTarget, type: K | string, fn: (e: any) => void, opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn, opts);
      this.disposers.push(() => t.removeEventListener(type, fn, opts));
    };
    on(el, "pointerdown", this.onPointerDown);
    on(el, "pointermove", this.onPointerMove);
    on(el, "pointerup", this.onPointerUp);
    on(el, "pointercancel", this.onPointerCancel);
    on(el, "pointerleave", () => {
      this.setPlaceAt(null);
      if (this.cardPointer) {
        this.cardPointer = null;
        this.requestRender(false);
      }
    });
    on(el, "contextmenu", this.readOnly ? (e: MouseEvent) => e.preventDefault() : this.onContextMenu);
    on(this.container, "wheel", this.onWheel, { passive: false });
    on(this.container, "gesturestart", this.onGesture, { passive: false } as AddEventListenerOptions);
    on(this.container, "gesturechange", this.onGesture, { passive: false } as AddEventListenerOptions);
    if (this.readOnly) return;
    // Stop browser zoom from pinch/Ctrl+wheel over the UI chrome too.
    on(window, "wheel", (e: WheelEvent) => e.ctrlKey && e.preventDefault(), { passive: false });
    on(window, "keydown", this.onKeyDown);
    on(window, "keyup", this.onKeyUp);
    on(window, "blur", () => {
      this.spaceHeld = false;
      this.updateCursor();
    });
    on(document, "copy", (e: ClipboardEvent) => this.onCopy(e, false));
    on(document, "cut", (e: ClipboardEvent) => this.onCopy(e, true));
    on(document, "paste", this.onPaste);
  }

  private onPointerDown = (e: PointerEvent) => {
    // We manage focus ourselves; the default would steal it from the text editor.
    e.preventDefault();
    this.overlayCanvas.focus({ preventScroll: true });
    if (this.textEditor.editingId) this.textEditor.stop();
    const info = this.pointerInfo(e);
    this.pointers.set(e.pointerId, info.screen);
    this.lastPointer = info.screen;
    try {
      this.overlayCanvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.pointers.size === 2 && e.pointerType === "touch") {
      // Two fingers: pan and pinch zoom.
      this.cancelInteraction();
      const [a, b] = [...this.pointers.values()] as [Vec, Vec];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.pinch = { d0: Math.max(1, dist(a, b)), z0: this.camera.z, page: this.screenToPage(mid) };
      return;
    }
    if (this.pointers.size > 1) return;
    if (this.interaction instanceof tools.FreeRotateInteraction) {
      // Free rotate: any click places the shape where it is now.
      const it = this.interaction;
      this.interaction = null;
      it.up();
      this.pointers.delete(e.pointerId);
      this.updateCursor();
      this.requestRender();
      this.emitUi();
      return;
    }
    if (this.interaction) this.cancelInteraction();

    const now = performance.now();
    const isDouble = now - this.lastDown.t < 450 && dist(this.lastDown.p, info.screen) < 8;
    this.lastDown = { t: isDouble ? 0 : now, p: info.screen };

    if (e.button === 1 || (e.button === 0 && this.spaceHeld) || this.tool === "hand") {
      this.interaction = new tools.PanInteraction(this, info);
      this.updateCursor();
      return;
    }
    if (e.button !== 0) return;
    if (this.tool === "comment") {
      for (const l of this.commentPlaceListeners) l(info.page);
      return;
    }
    if (this.tool === "icon") {
      const p = this.pendingIcon;
      if (p) {
        this.notifyPlaced();
        this.insertIcon(p.shape, p.pack, info.page);
      }
      else this.setTool("select");
      return;
    }
    if (isDouble && this.tool === "select") {
      this.onDoubleClick(info);
      return;
    }
    this.interaction = tools.startInteraction(this, info);
    this.requestRender(false);
  };

  private onPointerMove = (e: PointerEvent) => {
    const info = this.pointerInfo(e);
    this.lastPointer = info.screen;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, info.screen);
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [Vec, Vec];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = clampZoom((this.pinch.z0 * dist(a, b)) / this.pinch.d0);
      this.setCamera({ x: mid.x / z - this.pinch.page.x, y: mid.y / z - this.pinch.page.y, z });
      return;
    }
    if (this.interaction) {
      this.interaction.move(info);
      this.requestRender(false);
      return;
    }
    // Touch has no hover: a ghost would stick where the finger lifted.
    this.setPlaceAt(e.pointerType !== "touch" && this.placing() ? info.page : null);
    if (e.pointerType === "mouse" && this.tool === "select") {
      const handle = this.handleAt(info.screen);
      const hover = handle ? null : this.getShapeAt(info.page)?.id ?? null;
      const onDot = this.updateQuickHover(info, hover);
      const shown = onDot ? null : hover;
      if (shown !== this.hoverId) {
        this.hoverId = shown;
        this.requestRender(false);
      }
      // Activity cards may show detail under the pointer (overlay only).
      const hs = shown ? this.store.getShape(shown) : undefined;
      const onCard = hs?.type === "activity" && canvasKinds.get((hs.props.def as { kind?: unknown }).kind)?.drawHover ? info.screen : null;
      if (onCard || this.cardPointer) {
        this.cardPointer = onCard;
        this.requestRender(false);
      }
      // On a selected elbow's segment: the cursor shows it can be shifted.
      const seg = handle ? null : this.elbowSegmentAt(info.page);
      this.updateCursor(handle ?? (seg ? `seg:${seg.seg}` : null));
      if (onDot) this.overlayCanvas.style.cursor = "pointer";
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pinch) {
      if (this.pointers.size < 2) this.pinch = null;
      return;
    }
    const info = this.pointerInfo(e);
    const it = this.interaction;
    this.interaction = null;
    it?.up(info);
    this.guides = [];
    this.marquee = null;
    this.updateCursor();
    this.requestRender(false);
    this.emitUi();
  };

  private onPointerCancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    this.cancelInteraction();
  };

  cancelInteraction() {
    const it = this.interaction;
    this.interaction = null;
    it?.cancel();
    this.guides = [];
    this.marquee = null;
    this.bindHintId = null;
    this.transient = null;
    this.requestRender();
  }

  private onDoubleClick(info: PointerInfo) {
    const hit = this.getShapeAt(info.page);
    if (hit) {
      if (hit.type === "sticky" || hit.type === "text" || hit.type === "geo" || hit.type === "frame" || hit.type === "arrow") {
        this.setSelection([hit.id]);
        this.textEditor.start(hit.id, true);
      } else if (hit.type === "activity") {
        this.setSelection([hit.id]);
        this.editActivity(hit.id);
      }
      return;
    }
    const step = this.store.beginStep();
    const s = this.createSticky(info.page);
    this.setSelection([s.id]);
    this.textEditor.start(s.id, false, step);
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (this.interaction || this.pinch) return;
    if (this.textEditor.editingId) this.textEditor.stop();
    const info = this.pointerInfo(e);
    const hit = this.tool === "select" || this.tool === "hand"
      ? this.getShapeAt(info.page, { includeLocked: true })
      : null;
    if (this.tool !== "select") this.setTool("select");
    if (hit) {
      if (!this.selection.has(hit.id)) this.setSelection(expandGroups(this, [hit.id]));
    } else {
      this.setSelection([]);
    }
    const req = { client: { x: e.clientX, y: e.clientY }, page: info.page, targetId: hit?.id ?? null };
    for (const l of this.contextMenuListeners) l(req);
  };

  private wheelDetector = new WheelDetector();
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.overlayCanvas.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : 1;
    this.prefs.setDetected(this.wheelDetector.feed(e, e.timeStamp || performance.now()));
    const act = wheelAction(e, this.prefs.device(), k);
    if (act.kind === "zoom") {
      this.setCamera(zoomAt(this.camera, at, this.camera.z * wheelZoomFactor(act.deltaY)));
    } else {
      this.setCamera(panBy(this.camera, -act.dx, -act.dy));
    }
  };

  private gestureZ = 1;
  private onGesture = (e: Event & { scale?: number; clientX?: number; clientY?: number }) => {
    e.preventDefault();
    if (e.type === "gesturestart") {
      this.gestureZ = this.camera.z;
      return;
    }
    const r = this.overlayCanvas.getBoundingClientRect();
    const at = { x: (e.clientX ?? r.width / 2) - r.left, y: (e.clientY ?? r.height / 2) - r.top };
    this.setCamera(zoomAt(this.camera, at, this.gestureZ * (e.scale ?? 1)));
  };

  private isTypingTarget(t: EventTarget | null) {
    const el = t as HTMLElement | null;
    if (!el || !el.tagName) return false;
    return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable || el.tagName === "SELECT";
  }

  /** True when a key press is aimed at the board, not at a focused control. */
  /** Give keyboard focus back to the board (e.g. after closing a popover). */
  focus() {
    this.overlayCanvas.focus({ preventScroll: true });
  }

  isCanvasTarget(t: EventTarget | null) {
    if (!t || t === window || t === document) return true;
    const el = t as HTMLElement;
    return (
      el === document.body || el === document.documentElement ||
      el === this.overlayCanvas || el === this.sceneCanvas || el === this.container
    );
  }

  /**
   * Suspend while another editor (the version preview) is on screen: the live one keeps
   * tracking the store but ignores keys and clipboard, and neither renders nor changes the theme.
   */
  setSuspended(on: boolean) {
    if (on === this.suspended || this.destroyed) return;
    if (on) {
      if (this.interaction) this.cancelInteraction();
      this.textEditor.stop();
      this.spaceHeld = false;
      this.pointers.clear();
      this.pinch = null;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.suspended = true;
      return;
    }
    this.suspended = false;
    this.syncTheme();
    this.rebuildAll();
    this.requestRender();
    this.emitUi();
  }

  get isSuspended() {
    return this.suspended;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.suspended || this.isTypingTarget(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // Plain keys on a focused button, link or menu belong to that control.
    if (!mod && !this.isCanvasTarget(e.target)) return;
    // Modifier shortcuts work from toolbar buttons too, but never inside menus or links.
    if (mod && !this.isCanvasTarget(e.target)) {
      const el = e.target as HTMLElement;
      if (el.tagName === "A" || el.closest?.("[role=menu], [role=dialog], a")) return;
    }
    if (e.code === "Space") {
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        this.updateCursor();
      }
      e.preventDefault();
      return;
    }
    if (handleCommandKey(this, e)) return;
    if (mod) {
      switch (key) {
        case "z":
          e.preventDefault();
          if (e.shiftKey) this.redo();
          else this.undo();
          return;
        case "y":
          e.preventDefault();
          this.redo();
          return;
        case "d":
          e.preventDefault();
          this.duplicate();
          return;
        case "a":
          e.preventDefault();
          this.selectAll();
          return;
        case "0":
          e.preventDefault();
          this.resetZoom();
          return;
        case "=":
        case "+":
          e.preventDefault();
          this.zoomStep(1);
          return;
        case "-":
          e.preventDefault();
          this.zoomStep(-1);
          return;
      }
      return; // let copy/cut/paste and browser shortcuts through
    }
    if (e.altKey) return;
    if (e.shiftKey && e.code === "Digit1") {
      e.preventDefault();
      this.zoomToFit();
      return;
    }
    if (e.shiftKey && e.code === "Digit0") {
      e.preventDefault();
      this.resetZoom();
      return;
    }
    switch (e.key) {
      case "Escape":
        if (this.interaction) this.cancelInteraction();
        else if (this.selection.size) this.setSelection([]);
        else if (this.tool !== "select") this.setTool("select");
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        this.deleteSelection();
        return;
      case "Enter": {
        const [only] = this.selection;
        if (this.selection.size === 1 && only) {
          e.preventDefault();
          this.textEditor.start(only, true);
        }
        return;
      }
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown": {
        if (!this.selection.size) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]!;
        this.nudge(d[0]!, d[1]!);
        return;
      }
      case "]":
        this.bringToFront();
        return;
      case "[":
        this.sendToBack();
        return;
    }
    if (e.shiftKey) return;
    const toolKeys: Record<string, [ToolId, GeoKind?]> = {
      v: ["select"], h: ["hand"], n: ["sticky"], t: ["text"], r: ["geo", "rectangle"], o: ["geo", "ellipse"],
      d: ["geo", "diamond"], a: ["arrow"], p: ["draw"], e: ["eraser"], f: ["frame"], c: ["comment"],
    };
    const tk = toolKeys[key];
    if (tk) {
      e.preventDefault();
      this.setTool(tk[0], tk[1]);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.suspended) return;
    if (e.code === "Space") {
      this.spaceHeld = false;
      this.updateCursor();
    }
  };

  private onCopy(e: ClipboardEvent, cut: boolean) {
    if (this.suspended) return;
    if (this.isTypingTarget(document.activeElement) || this.textEditor.editingId) return;
    if (!this.selection.size || !e.clipboardData) return;
    const recs = this.collectRecords(this.selection);
    writeClipboardEvent(e.clipboardData, recs);
    e.preventDefault();
    if (cut) this.deleteSelection();
  }

  private onPaste = (e: ClipboardEvent) => {
    if (this.suspended) return;
    if (this.isTypingTarget(document.activeElement) || this.textEditor.editingId) return;
    if (!e.clipboardData) return;
    const res = readClipboardEvent(e.clipboardData);
    if (!res) return;
    e.preventDefault();
    if (res.kind === "records") this.pasteRecords(res.records);
    else if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(res.text) && this.pasteSvg(res.text)) return;
    else this.pasteLines(res.text);
  };

  destroy() {
    this.destroyed = true;
    this.interaction = null;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.toastTimer);
    if (this.gifTimer) clearTimeout(this.gifTimer);
    this.textEditor.destroy();
    for (const d of this.disposers) d();
    this.sceneCanvas.remove();
    this.overlayCanvas.remove();
    this.uiListeners.clear();
    this.cameraListeners.clear();
    this.userCameraListeners.clear();
    this.contextMenuListeners.clear();
  }

  // Helpers for interactions
  bindableAt(p: Vec, exclude?: string): ShapeRecord | null {
    return this.getShapeAt(p, { filter: (s) => s.type !== "arrow" && s.type !== "draw" && s.id !== exclude });
  }

  /** A binding with a fixed contact point at `anchor` (box-normalized, projected onto the outline). */
  makeBinding(arrowId: string, terminal: "start" | "end", toId: string, anchor: { x: number; y: number }): BindingRecord {
    return { id: createBindingId(), type: "arrow", fromId: arrowId, toId, terminal, normalizedAnchor: { ...anchor }, isPrecise: true };
  }

}
