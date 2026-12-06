/**
 * The one live web embed: a DOM layer with an <iframe> placed over the active
 * embed card in screen pixels, plus a small bar (site name, Open in new tab, Done).
 *
 * The iframe `src` comes only from `embedSrc()` and its attributes only from
 * `embedFrameAttrs()`; board text goes in via `textContent`. Never `srcdoc`.
 * Open/closed state is per viewer and in memory only.
 */
import { embedFrameAttrs, embedSiteName, embedSrc, type ShapeOf } from "@open-board/schema";
import { EMBED_ANY_URL, EMBED_HOST_ID } from "../../config";
import type { Editor } from "./editor";

const BAR_H = 36;
const BAR_GAP = 4;

export class EmbedLayer {
  activeId: string | null = null;
  /** Set when the last stop() came from sync() because the embed changed or vanished. */
  stoppedByChange = false;
  readonly root: HTMLDivElement;
  private bar: HTMLDivElement;
  private host: HTMLSpanElement;
  private hint: HTMLSpanElement;
  private frameBox: HTMLDivElement;
  private done: HTMLButtonElement;
  private iframe: HTMLIFrameElement | null = null;
  private activeSource = "";

  constructor(private editor: Editor, container: HTMLElement) {
    const root = document.createElement("div");
    root.className = "ob-embed";
    root.style.display = "none";
    const bar = document.createElement("div");
    bar.className = "ob-embed-bar ob-island";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Embed");
    const host = document.createElement("span");
    host.className = "ob-embed-host";
    const hint = document.createElement("span");
    hint.className = "ob-embed-hint";
    hint.textContent = "Blank? This site may not allow embedding.";
    const newTab = document.createElement("button");
    newTab.type = "button";
    newTab.className = "ob-embed-btn";
    newTab.textContent = "Open in new tab";
    newTab.addEventListener("click", () => {
      if (this.activeId) this.editor.openEmbedInTab(this.activeId);
    });
    const done = document.createElement("button");
    done.type = "button";
    done.className = "ob-embed-btn ob-embed-done";
    done.textContent = "Done";
    done.addEventListener("click", () => this.stop());
    bar.append(host, hint, newTab, done);
    const frameBox = document.createElement("div");
    frameBox.className = "ob-embed-frame";
    root.append(bar, frameBox);
    root.addEventListener("keydown", this.onKeyDown);
    // Pointer events on the layer belong to the embed, not the board.
    root.addEventListener("pointerdown", (e) => e.stopPropagation());
    root.addEventListener("wheel", (e) => e.stopPropagation());
    container.appendChild(root);
    this.root = root;
    this.bar = bar;
    this.host = host;
    this.hint = hint;
    this.frameBox = frameBox;
    this.done = done;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Keys typed on the bar must not reach board shortcuts.
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      this.stop();
    }
  };

  private shape(id: string): ShapeOf<"embed"> | null {
    const s = this.editor.store.getShape(id);
    return s && s.type === "embed" ? s : null;
  }

  /** True when this embed may be shown live here (not our own origin, generic sites allowed). */
  canEmbed(id: string): boolean {
    const s = this.shape(id);
    if (!s) return false;
    if (s.props.source.provider === "web" && !EMBED_ANY_URL) return false;
    try {
      return new URL(embedSrc(s.props.source, { embedHost: EMBED_HOST_ID })).origin !== location.origin;
    } catch {
      return false;
    }
  }

  /** Mount the iframe for this embed. Returns false if it can't be embedded here. */
  start(id: string): boolean {
    const s = this.shape(id);
    if (!s || !this.canEmbed(id)) return false;
    let src: string;
    try {
      src = embedSrc(s.props.source, { embedHost: EMBED_HOST_ID });
    } catch {
      return false;
    }
    if (this.activeId) this.stop({ focus: false });
    const a = embedFrameAttrs(s.props.source.provider);
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", a.sandbox);
    f.setAttribute("allow", a.allow);
    f.referrerPolicy = a.referrerPolicy;
    f.allowFullscreen = a.fullscreen;
    f.loading = "eager";
    f.title = s.props.title || "Embedded page";
    f.src = src;
    this.frameBox.appendChild(f);
    this.iframe = f;
    this.activeId = id;
    this.stoppedByChange = false;
    this.activeSource = JSON.stringify(s.props.source);
    // A generic site can navigate inside the frame, so name where it started, not where it is.
    const site = embedSiteName(s.props.source);
    this.host.textContent = s.props.source.provider === "web" ? `Started at ${site}` : site;
    this.host.title = this.host.textContent;
    this.hint.style.display = s.props.source.provider === "web" ? "" : "none";
    this.root.style.display = "block";
    this.sync();
    if (this.activeId === id) this.done.focus({ preventScroll: true });
    this.editor.requestRender();
    this.editor.emitUi();
    return true;
  }

  /** Remove the iframe (ends playback) and hide the bar. Focuses the canvas unless `focus` is false. */
  stop(opts: { focus?: boolean } = {}) {
    if (!this.activeId) return;
    const a = document.activeElement;
    const focusWasHere = !a || a === document.body || this.root.contains(a);
    this.iframe?.remove();
    this.iframe = null;
    this.activeId = null;
    this.activeSource = "";
    this.host.textContent = "";
    this.host.title = "";
    this.root.style.display = "none";
    // Return focus to the board, unless the user has moved on to another control.
    if (opts.focus !== false && focusWasHere) this.editor.overlayCanvas.focus({ preventScroll: true });
    this.editor.requestRender();
    this.editor.emitUi();
  }

  /** Reposition; closes when the shape is gone, its source changed, or it left the screen. */
  sync() {
    if (!this.activeId) return;
    const s = this.shape(this.activeId);
    // Hidden counts as gone: a peer made it private, so this viewer must not keep showing it.
    const visible = s && !this.editor.isHidden(s) ? s : null;
    if (!visible || JSON.stringify(visible.props.source) !== this.activeSource) {
      this.stop();
      this.stoppedByChange = !!visible;
      return;
    }
    const z = this.editor.camera.z;
    const p = this.editor.pageToScreen({ x: visible.x, y: visible.y });
    const w = visible.props.w * z;
    const h = visible.props.h * z;
    const W = this.editor.width;
    const H = this.editor.height;
    if (p.x + w <= 0 || p.y + h <= 0 || p.x >= W || p.y >= H) {
      this.stop();
      return;
    }
    this.root.style.transform = `translate(${p.x}px, ${p.y}px)`;
    this.frameBox.style.width = `${w}px`;
    this.frameBox.style.height = `${h}px`;
    // Bar above the card, pushed down to stay inside the stage.
    const barH = this.bar.offsetHeight || BAR_H;
    const top = Math.max(-(barH + BAR_GAP), -p.y + BAR_GAP);
    this.bar.style.top = `${top}px`;
  }

  destroy() {
    this.iframe?.remove();
    this.root.remove();
  }
}
