/**
 * Board session features for the web app: timer, voting, presentation,
 * private mode, note, chat and reactions. Data lives in the shared Y.Doc
 * (see @open-board/schema/collab); this class adds the local user and
 * local-only state (presenter follow, unread chat, recording).
 */
import {
  CollabDoc, frameOrder, isHiddenPrivate, type Author, type ChatMessage, type CollabState, type Reaction,
} from "@open-board/schema/collab";
import type { ShapeOf } from "@open-board/schema";
import type { Editor } from "../app/engine/editor";
import type { LiveSync } from "./live";
import { loadUserKey } from "./presence";

export const COLLAB_ORIGIN = Symbol("open-board-collab");

export interface SessionView extends CollabState {
  me: Author;
  /** Am I the presenter? */
  presenting: boolean;
  /** Viewer stopped following the presenter (until the next presentation). */
  presentDetached: boolean;
  chat: ChatMessage[];
  unread: number;
  chatOpen: boolean;
}

export class BoardSession {
  readonly collab: CollabDoc;
  readonly key = loadUserKey();
  private view: SessionView;
  private listeners = new Set<() => void>();
  private off: Array<() => void> = [];
  private detachedFrom: string | null = null;
  /**
   * Ids of chat messages already seen. Unread counts what's not in here, so a
   * peer's message dated in the future can't hide later ones (no timestamp
   * comparison). Rebuilt from the (capped) chat on every mark.
   */
  private seenChat = new Set<string>();
  private chatOpen = false;
  private lastShown = "";

  constructor(readonly editor: Editor, readonly live: LiveSync) {
    this.collab = new CollabDoc(editor.store.doc, COLLAB_ORIGIN);
    this.markAllSeen();
    this.view = this.compute();
    this.off.push(this.collab.subscribe(this.update));
    this.off.push(live.subscribe(this.update));
    // A remote frame move or a late-loaded doc can change the slide's box.
    this.off.push(editor.store.subscribe(() => this.applyPresentation(false)));
    // Viewers who pan or zoom stop following the presenter.
    this.off.push(
      editor.subscribeUserCamera(() => {
        const p = this.view.presentation;
        if (p && !this.view.presenting && !this.view.presentDetached) {
          this.detachedFrom = p.id;
          this.update();
        }
      }),
    );
    void editor.store.whenLoaded.then(() => {
      this.markAllSeen();
      this.update();
    });
  }

  me(): Author {
    const u = this.live.getStatus().me;
    return { key: this.key, name: u.name, color: u.color };
  }

  getView = (): SessionView => this.view;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  onReaction(l: (r: Reaction) => void) {
    return this.collab.onReaction(l);
  }

  private compute(): SessionView {
    const st = this.collab.state();
    const me = this.me();
    const chat = this.collab.messages();
    const unread = this.chatOpen ? 0 : chat.filter((m) => !this.seenChat.has(m.id) && m.by.key !== this.key).length;
    const p = st.presentation;
    return {
      ...st,
      me,
      presenting: !!p && p.by.key === this.key,
      presentDetached: !!p && this.detachedFrom === p.id,
      chat,
      unread,
      chatOpen: this.chatOpen,
    };
  }

  private update = () => {
    const prevMode = this.view.privateMode?.id ?? null;
    this.view = this.compute();
    const mode = this.view.privateMode;
    if ((mode?.id ?? null) !== prevMode || !this.privateApplied) this.applyPrivate();
    this.applyPresentation(false);
    for (const l of this.listeners) l();
  };

  private privateApplied = false;
  private applyPrivate() {
    this.privateApplied = true;
    const mode = this.view.privateMode;
    const key = this.key;
    this.editor.store.privateTag = mode ? { session: mode.id, key } : null;
    this.editor.setHidden(mode ? (s) => isHiddenPrivate(s.meta, mode, key) : null);
  }

  // ---------------- presentation ----------------

  /** Frames in slide order. */
  slides(): Array<ShapeOf<"frame">> {
    const frames = this.editor.store.shapes().filter((s): s is ShapeOf<"frame"> => s.type === "frame");
    const byId = new Map(frames.map((f) => [f.id, f]));
    return frameOrder(frames.map((f) => ({ id: f.id, x: f.x, y: f.y, w: f.props.w, h: f.props.h }))).map((id) => byId.get(id)!);
  }

  slideIndex(): number {
    const p = this.view.presentation;
    if (!p?.frameId) return -1;
    return this.slides().findIndex((f) => f.id === p.frameId);
  }

  /** False when the presentation could not start (e.g. a frame id the schema refuses). */
  startPresenting(): boolean {
    const first = this.slides()[0];
    try {
      this.collab.startPresentation(this.me(), first?.id ?? null);
    } catch {
      try {
        // Fall back to the whole board rather than not presenting at all.
        this.collab.startPresentation(this.me(), null);
      } catch {
        return false;
      }
    }
    this.editor.setSelection([]);
    this.applyPresentation(true);
    return true;
  }
  stopPresenting() {
    this.collab.stopPresentation();
  }
  step(dir: 1 | -1) {
    const slides = this.slides();
    if (!slides.length) return;
    const i = this.slideIndex();
    const next = Math.max(0, Math.min(slides.length - 1, i < 0 ? 0 : i + dir));
    this.goto(slides[next]!.id);
  }
  goto(frameId: string) {
    try {
      this.collab.showSlide(frameId);
    } catch {
      return; // a frame id the schema refuses: stay on the current slide
    }
    this.applyPresentation(true);
  }

  /** Replace my ballot in the current vote. False when it was refused (vote closed, too many, bad ids). */
  setBallot(shapeIds: string[]): boolean {
    try {
      this.collab.setBallot(this.key, shapeIds);
      return true;
    } catch {
      return false;
    }
  }
  /** Viewer: follow the presenter again. */
  rejoin() {
    this.detachedFrom = null;
    this.lastShown = "";
    this.update();
  }

  /** Move the camera to the current slide when we present or follow the presenter. */
  private applyPresentation(force: boolean) {
    const v = this.view;
    const p = v.presentation;
    if (!p || (!v.presenting && v.presentDetached)) {
      if (!p) this.lastShown = "";
      return;
    }
    let box: { x: number; y: number; w: number; h: number } | null = null;
    if (p.frameId) {
      const f = this.editor.store.getShape(p.frameId);
      if (f?.type === "frame") box = { x: f.x, y: f.y, w: f.props.w, h: f.props.h };
    }
    box ??= this.editor.contentBounds();
    if (!box) return;
    const key = `${p.id}|${p.frameId}|${box.x}|${box.y}|${box.w}|${box.h}|${this.editor.width}x${this.editor.height}`;
    if (!force && key === this.lastShown) return;
    this.lastShown = key;
    const pad = Math.max(box.w, box.h) * 0.04;
    this.editor.showBox({ x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 });
  }

  // ---------------- chat ----------------

  setChatOpen(open: boolean) {
    this.chatOpen = open;
    if (open) this.markAllSeen();
    this.update();
  }
  markChatSeen() {
    if (this.chatOpen) this.markAllSeen();
  }
  private markAllSeen() {
    this.seenChat = new Set(this.collab.messages().map((m) => m.id));
  }

  // ---------------- reactions ----------------

  private sent: number[] = [];
  /** Send a reaction; at most 6 per 3 seconds from one person. */
  react(emoji: string): boolean {
    const now = Date.now();
    this.sent = this.sent.filter((t) => now - t < 3000);
    if (this.sent.length >= 6) return false;
    this.sent.push(now);
    this.collab.react(emoji, this.me());
    return true;
  }

  destroy() {
    for (const o of this.off) o();
    this.off = [];
    this.editor.store.privateTag = null;
    this.editor.setHidden(null);
    this.listeners.clear();
  }
}
