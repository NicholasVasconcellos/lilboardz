/**
 * Pin editor form (plan 11, 5.1): picture (frame, selection, upload), description, pins per
 * person, correct areas, result view and reveal. Writes the def through `onChange`; picture
 * bytes go to the board's media map (never into the def).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cleanText } from "@open-board/schema/collab";
import {
  MAX_PIN_ALT, MAX_PIN_AREAS, MAX_PINS_PER_PERSON, PinDef, type MediaRef, type PinArea,
} from "@open-board/schema/engage";
import type { KindEditorCtx, KindEditorUI } from "../types";
import { onPinImageLoaded, pinBoardDoc, pinHost, pinImage } from "./boardImages";
import { MSG, captureShapes, decodeUpload, storePicture } from "./image";
import { AreaEditor } from "./AreaEditor";
import "./pin.css";

export const EDITOR_COPY = {
  useFrame: "Use frame",
  useSelection: "Use selection",
  upload: "Upload",
  retake: "Retake",
  remove: "Remove picture",
  noFrame: "Put this card in a frame, or select shapes, first.",
  noSelection: "Select the shapes to use first.",
  changeClears: "Changing the picture clears the pins. Continue?",
  everyone: "Everyone with the join link receives this picture.",
  describe: "Describe the picture so everyone can answer.",
  working: "Preparing the picture…",
  noBoard: "The board isn't ready yet.",
} as const;

function usePictureSrc(def: PinDef): string | null {
  // Redraw when the picture decodes or arrives.
  useSyncExternalStore(onPinImageLoaded, () => {
    const p = pinImage(def.image);
    return p.state === "ready" ? p.img.src : p.state;
  });
  const p = pinImage(def.image);
  return p.state === "ready" ? p.img.src : null;
}

export function PinEditor({ def: raw, onChange, ctx }: { def: PinDef; onChange(def: PinDef): void; ctx?: KindEditorCtx }) {
  const parsed = PinDef.safeParse(raw);
  const def = parsed.success ? parsed.data : PinDef.parse({ kind: "pin", title: raw.title || "Where would you put your pin?" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alt, setAlt] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const src = usePictureSrc(def);
  const locked = ctx?.state === "open";

  /** Run a picture change, asking first when answers exist (pins are positions on that picture). */
  const guarded = (fn: () => void) => {
    if (ctx && ctx.respondents > 0 && ctx.state !== "draft") ctx.confirm(EDITOR_COPY.changeClears, "Clear pins", () => {
      ctx.reset();
      fn();
    });
    else fn();
  };

  /** The card's def now (a capture or upload is async; others may have edited the card meanwhile). */
  const currentDef = (): PinDef => {
    const shape = ctx ? pinHost()?.editor?.store.getShape(ctx.cardId) : undefined;
    const now = PinDef.safeParse((shape?.props as { def?: unknown } | undefined)?.def);
    return now.success ? now.data : def;
  };

  const setPicture = (ref: MediaRef, source: PinDef["source"], name: string) => {
    const cur = currentDef();
    onChange({ ...cur, image: { ...ref, alt: cur.image?.alt || cleanText(name, MAX_PIN_ALT) }, source });
  };

  const run = async (work: () => Promise<{ ref: MediaRef | string; source: PinDef["source"]; name: string } | string>, failed: string = MSG.capture) => {
    setError(null);
    setBusy(true);
    try {
      const r = await work();
      if (!alive.current) return;
      if (typeof r === "string") setError(r);
      else if (typeof r.ref === "string") setError(r.ref);
      else setPicture(r.ref, r.source, r.name);
    } catch {
      if (alive.current) setError(failed);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const capture = (ids: string[], name: string) => run(async () => {
    const h = pinHost();
    if (!h?.editor) return EDITOR_COPY.noBoard;
    const canvas = await captureShapes(h.editor, ids);
    if (!canvas) return "There is nothing to capture here.";
    return { ref: await storePicture(h.doc, canvas), source: { type: "shapes", ids: ids.slice(0, 50) }, name };
  });

  const useFrame = () => {
    const ed = pinHost()?.editor;
    const card = ctx && ed?.store.getShape(ctx.cardId);
    const sel = ed ? [...ed.selection].map((id) => ed.store.getShape(id)).filter((s) => s?.type === "frame") : [];
    const parent = card ? ed!.store.getShape(card.parentId) : undefined;
    const frame = sel[0] ?? (parent?.type === "frame" ? parent : undefined);
    if (!frame) return setError(EDITOR_COPY.noFrame);
    guarded(() => void capture([frame.id], String((frame.props as { name?: unknown }).name ?? "")));
  };
  const useSelection = () => {
    const ed = pinHost()?.editor;
    const ids = ed ? [...ed.selection].filter((id) => ed.store.getShape(id)?.type !== "activity") : [];
    if (!ids.length) return setError(EDITOR_COPY.noSelection);
    guarded(() => void capture(ids, ""));
  };
  const retake = () => {
    if (def.source?.type === "shapes") {
      const ids = def.source.ids;
      guarded(() => void capture(ids, ""));
    }
  };
  const upload = (f: File) =>
    guarded(() =>
      void run(async () => {
        const doc = pinBoardDoc();
        if (!doc) return EDITOR_COPY.noBoard;
        const d = await decodeUpload(f);
        if (!d.ok) return d.error;
        const ref = await storePicture(doc, d.src);
        (d.src as { close?: () => void }).close?.();
        return { ref, source: { type: "upload" }, name: f.name.replace(/\.[a-z0-9]+$/i, "") };
      }, MSG.upload),
    );
  const remove = () => guarded(() => onChange({ ...def, image: null, source: null }));

  const areas = def.correct;
  const setAreas = (next: PinArea[]) => onChange({ ...def, correct: next });
  const altValue = alt ?? def.image?.alt ?? "";

  return (
    <div className="ob-col ob-pin-editor">
      <span className="ob-pop-label">Picture</span>
      {def.image ? (
        <AreaEditor src={src} alt={def.image.alt} aspect={def.image.w / def.image.h} areas={areas} onChange={setAreas} />
      ) : (
        <p className="ob-pop-help">{def.source?.type === "shapes" ? "Capturing the picture…" : "No picture yet. Start needs one."}</p>
      )}
      <div className="ob-row ob-pin-picture-btns">
        <button type="button" className="ob-pill ob-pill-sm" disabled={busy || locked} onClick={useFrame}>{EDITOR_COPY.useFrame}</button>
        <button type="button" className="ob-pill ob-pill-sm" disabled={busy || locked} onClick={useSelection}>{EDITOR_COPY.useSelection}</button>
        <button type="button" className="ob-pill ob-pill-sm" disabled={busy || locked} onClick={() => file.current?.click()}>{EDITOR_COPY.upload}</button>
        {def.source?.type === "shapes" && def.image && (
          <button type="button" className="ob-pill ob-pill-sm" disabled={busy || locked} onClick={retake}>{EDITOR_COPY.retake}</button>
        )}
        {def.image && <button type="button" className="ob-pill ob-pill-sm" disabled={busy || locked} onClick={remove}>{EDITOR_COPY.remove}</button>}
        <input
          ref={file}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label="Upload a picture"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f);
          }}
        />
      </div>
      {busy && <p className="ob-pop-help" role="status">{EDITOR_COPY.working}</p>}
      {error && <p className="ob-engage-error" role="alert">{error}</p>}
      <p className="ob-pop-help">{EDITOR_COPY.everyone}</p>
      {def.image && (
        <>
          <label className="ob-pop-label" htmlFor="ob-pin-alt">Picture description</label>
          <textarea
            id="ob-pin-alt"
            className="ob-input"
            rows={2}
            maxLength={MAX_PIN_ALT}
            value={altValue}
            onFocus={() => setAlt(def.image?.alt ?? "")}
            onBlur={() => setAlt(null)}
            onChange={(e) => {
              setAlt(e.target.value);
              if (def.image) onChange({ ...def, image: { ...def.image, alt: cleanText(e.target.value, MAX_PIN_ALT) } });
            }}
          />
          <p className="ob-pop-help">{EDITOR_COPY.describe}</p>
        </>
      )}
      <label className="ob-pop-label" htmlFor="ob-pin-max">Pins per person</label>
      <div className="ob-row">
        <button type="button" className="ob-pill ob-pill-sm" aria-label="Fewer pins" disabled={locked || def.maxPins <= 1} onClick={() => onChange({ ...def, maxPins: def.maxPins - 1 })}>−</button>
        <output id="ob-pin-max" className="ob-pin-count" aria-live="polite">{def.maxPins}</output>
        <button type="button" className="ob-pill ob-pill-sm" aria-label="More pins" disabled={locked || def.maxPins >= MAX_PINS_PER_PERSON} onClick={() => onChange({ ...def, maxPins: def.maxPins + 1 })}>+</button>
      </div>
      <span className="ob-pop-label">Correct area (optional)</span>
      {areas.map((a, i) => (
        <div className="ob-row" key={i}>
          <span>Area {i + 1}</span>
          <button
            type="button"
            className="ob-pill ob-pill-sm"
            aria-label={`Area ${i + 1} shape: ${a.shape === "rect" ? "rectangle" : "ellipse"}`}
            onClick={() => setAreas(areas.map((x, j) => (j === i ? { ...x, shape: x.shape === "rect" ? "ellipse" : "rect" } : x)))}
          >
            {a.shape === "rect" ? "Rectangle" : "Ellipse"}
          </button>
          <button type="button" className="ob-pill ob-pill-sm" aria-label={`Remove area ${i + 1}`} onClick={() => setAreas(areas.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button
        type="button"
        className="ob-pill ob-pill-sm"
        disabled={!def.image || areas.length >= MAX_PIN_AREAS}
        onClick={() => setAreas([...areas, { shape: "rect", x: 0.4, y: 0.4, w: 0.2, h: 0.2 }])}
      >
        Add area
      </button>
      {areas.length > 0 && (
        <label className="ob-check">
          <input type="checkbox" checked={def.revealCorrect} onChange={(e) => onChange({ ...def, revealCorrect: e.target.checked })} /> Show the correct area
          {ctx?.state === "open" ? " (participants will see it)" : ""}
        </label>
      )}
      <span className="ob-pop-label" id="ob-pin-display">Show results as</span>
      <div className="ob-row" role="radiogroup" aria-labelledby="ob-pin-display">
        {(["dots", "heatmap"] as const).map((d) => (
          <button key={d} type="button" role="radio" aria-checked={def.display === d} className="ob-pill ob-pill-sm" onClick={() => onChange({ ...def, display: d })}>
            {d === "dots" ? "Dots" : "Heatmap"}
          </button>
        ))}
      </div>
      <p className="ob-pop-help">People who can't see the picture can still answer with the grid of squares (A1 to F6), using the description above.</p>
    </div>
  );
}

export const pinEditor: KindEditorUI<PinDef> = {
  kind: "pin",
  icon: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="12" cy="10" r="2.2" fill="currentColor" />
    </svg>
  ),
  description: "People tap a picture to drop pins.",
  Editor: PinEditor,
};
