/**
 * The coach card and ring (plan 11 §3.3). Non-modal: no scrim, no focus trap, and the
 * ring never takes clicks. Position follows pan, zoom and drags through direct style
 * writes (no React state per frame).
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Box } from "../engine/camera";
import type { Editor } from "../engine/editor";
import { keepCanvasFocus } from "../ui/Toolbar";
import { Icon } from "../ui/icons";
import { offscreenShapeBox, resolveAnchor } from "./anchors";
import { Illustration } from "./Illustration";
import { stepKeyLabels } from "./keys";
import { placeCard, type Side } from "./place";
import type { TutorialRunner } from "./runner";

export interface CoachProps {
  editor: Editor;
  runner: TutorialRunner;
  /** Physical keyboard likely: show key caps. */
  keyboard: boolean;
  /** Touch-only device: use touch wording. */
  touch: boolean;
  /** Reduced motion: no pulse, still pictures. */
  still: boolean;
  /** Title of the next lesson to suggest at the end, if any. */
  nextTitle: string | null;
  onExit(): void;
  onNext(): void;
  onMenu(): void;
  onPractice(): void;
}

export interface CoachHandle {
  focus(): void;
}

const CARD_W = 320;

export const Coach = forwardRef<CoachHandle, CoachProps>(function Coach(props, handle) {
  const { editor, runner, keyboard, touch, still, nextTitle } = props;
  const st = useSyncExternalStore(runner.subscribe, runner.getState);
  const cardRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  const [said, say] = useState("");
  const done = st.phase === "finished";
  const ack = st.def.done === "ack";
  const last = st.index === st.total - 1;
  const body = touch && st.step.bodyTouch ? st.step.bodyTouch : st.step.body;
  const keys = keyboard ? stepKeyLabels(st.step.keys) : [];

  useImperativeHandle(handle, () => ({
    focus: () => cardRef.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus(),
  }), []);

  // Place the ring and card. Runs on every frame the editor draws, on resize and on step change.
  const place = useCallback(() => {
    const card = cardRef.current, ring = ringRef.current;
    if (!card || !ring) return;
    const ctx = runner.ctx();
    const def = runner.getState().def;
    const finished = runner.getState().phase === "finished";
    let box = finished ? null : resolveAnchor(def.anchor, editor, ctx);
    let anchor = def.anchor;
    if (!box && def.fallbackAnchor && !finished) {
      box = resolveAnchor(def.fallbackAnchor, editor, ctx);
      anchor = def.fallbackAnchor;
    }
    const off = !box && !finished && !!offscreenShapeBox(def.anchor, editor, ctx);
    setOffscreen((was) => (was === off ? was : off));
    if (box) {
      const pad = 6;
      ring.style.display = "block";
      ring.style.transform = `translate(${box.x - pad}px, ${box.y - pad}px)`;
      ring.style.width = `${box.w + pad * 2}px`;
      ring.style.height = `${box.h + pad * 2}px`;
    } else ring.style.display = "none";
    const vw = window.innerWidth, vh = window.innerHeight;
    const prefer: Side[] | undefined = anchor.kind === "tool" || (anchor.kind === "ui" && anchor.id === "geo-subbar") ? ["top"] : undefined;
    const r = card.getBoundingClientRect();
    // Keep clear of the selection (what the step is about) and of open side panels.
    const avoid: Box[] = [];
    const sel = editor.selectionScreenBounds();
    if (sel) {
      const c = editor.container.getBoundingClientRect();
      avoid.push({ x: sel.x + c.left, y: sel.y + c.top, w: sel.w, h: sel.h });
    }
    for (const el of document.querySelectorAll(".ob-kb-panel, .ob-shapes")) {
      const b = el.getBoundingClientRect();
      if (b.width && b.height) avoid.push({ x: b.left, y: b.top, w: b.width, h: b.height });
    }
    const p = placeCard(box, { w: r.width || CARD_W, h: r.height || 200 }, { w: vw, h: vh }, { prefer, avoid });
    card.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    card.dataset.side = p.side;
  }, [editor, runner]);

  useLayoutEffect(() => {
    place();
  });
  useEffect(() => {
    const offFrame = editor.subscribeFrame(place);
    const offState = runner.subscribe(place);
    window.addEventListener("resize", place);
    return () => {
      offFrame();
      offState();
      window.removeEventListener("resize", place);
    };
  }, [editor, runner, place]);

  // Screen reader: announce each step, success and re-seeds. Focus never moves.
  useEffect(() => {
    if (done) say("Lesson done.");
    else if (st.phase === "success") say("Done.");
    else {
      const k = keys.length ? ` Shortcut: ${keys.join(", ")}.` : "";
      say(`Step ${st.index + 1} of ${st.total}. ${st.step.title}. ${body}${k}`);
    }
    // keys/body derive from the step
  }, [st.index, st.phase, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const reseeded = useRef(st.reseeded);
  useEffect(() => {
    if (st.reseeded !== reseeded.current) {
      reseeded.current = st.reseeded;
      say("We put the shapes back.");
    }
  }, [st.reseeded]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      props.onExit();
    } else if (editor.keymap.resolve(e.nativeEvent).includes("tutorial.focusCoach")) {
      e.preventDefault();
      editor.focus();
    }
  };

  const showIt = () => {
    const b = offscreenShapeBox(st.def.anchor, editor, runner.ctx());
    if (b) editor.showBox({ x: b.x - b.w, y: b.y - b.h, w: b.w * 3, h: b.h * 3 });
  };

  const titleId = "ob-coach-title", bodyId = "ob-coach-body";
  return (
    <>
      <div ref={ringRef} className={`ob-coach-ring${still ? "" : " is-pulsing"}`} aria-hidden="true" />
      <div
        ref={cardRef}
        className={`ob-island ob-coach${st.phase === "success" ? " is-success" : ""}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={onKeyDown}
        onMouseDown={keepCanvasFocus}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="ob-coach-head">
          <span className="ob-coach-lesson">{runner.lesson.text.title}</span>
          <button className="ob-btn ob-btn-sm" aria-label="Exit tutorial" title="Exit tutorial" onClick={props.onExit}>
            <Icon name="close" size={14} />
          </button>
        </div>
        {done ? (
          <>
            <h2 id={titleId} className="ob-coach-title">Lesson done</h2>
            <p id={bodyId} className="ob-coach-body">
              {nextTitle ? `Next up: ${nextTitle}.` : "You finished every lesson. Nice work."}
            </p>
            <div className="ob-coach-actions">
              {nextTitle && <button className="ob-pill ob-pill-primary" onClick={props.onNext}>Next lesson</button>}
              <button className="ob-pill" onClick={props.onMenu}>All lessons</button>
              <button className="ob-pill" onClick={props.onExit}>Back to my board</button>
            </div>
            <button className="ob-btn ob-text-btn ob-coach-practice" onClick={props.onPractice}>Keep practicing</button>
          </>
        ) : (
          <>
            <div className="ob-coach-progress">
              <span>Step {st.index + 1} of {st.total}</span>
              <span className="ob-coach-dots" aria-hidden="true">
                {Array.from({ length: st.total }, (_, i) => (
                  <span key={i} className={i < st.index || (i === st.index && st.phase === "success") ? "is-done" : i === st.index ? "is-now" : ""} />
                ))}
              </span>
            </div>
            <h2 id={titleId} className="ob-coach-title">
              {st.phase === "success" ? <><Icon name="check" size={14} /> Nice</> : st.step.title}
            </h2>
            <p id={bodyId} className="ob-coach-body">{body}</p>
            {keys.length > 0 && (
              <p className="ob-coach-keys">
                {keys.map((k, i) => (
                  <span key={i}>
                    {i > 0 && <span className="ob-coach-or"> or </span>}
                    <kbd className="ob-coach-kbd">{k}</kbd>
                  </span>
                ))}
              </p>
            )}
            {st.def.demo && <Illustration kind={st.def.demo} still={still} />}
            {offscreen && <button className="ob-btn ob-text-btn" onClick={showIt}>Show it</button>}
            <div className="ob-coach-actions">
              <button className="ob-pill" disabled={st.index === 0} onClick={() => runner.back()}>Back</button>
              {ack ? (
                <button className="ob-pill ob-pill-primary" disabled={st.phase !== "active"} onClick={() => runner.ack()}>{last ? "Finish" : "Got it"}</button>
              ) : (
                <>
                  <button className="ob-pill ob-pill-primary" disabled={st.phase !== "active"} onClick={() => runner.doItForMe()}>Do it for me</button>
                  <button className="ob-pill" disabled={st.phase !== "active"} onClick={() => runner.skip()}>Skip step</button>
                </>
              )}
            </div>
          </>
        )}
        <span className="ob-sr-only" aria-live="polite">{said}</span>
      </div>
    </>
  );
});
