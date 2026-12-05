/**
 * One row's key cell in Customize mode: click, press a combo, done (plan 01b §3.4).
 * Recording uses the dispatcher's intercept, so no keydown listener is added and the
 * pressed keys never run an action.
 */
import { useEffect, useRef, useState } from "react";
import {
  chordParts,
  checkOverrideChord,
  conflictsFor,
  eventChord,
  formatChord,
  getBinding,
  isLoneModifier,
  type ActionId,
  type ChordClash,
  type ChordRefusal,
} from "@open-board/schema/keymap";
import type { Editor } from "../engine/editor";
import { effectiveBinding, isRebound, keyOverrides } from "../engine/keymap";
import { platform } from "../engine/platform";
import { keyOverridesStore } from "../prefs/keyOverrides";

type State =
  | { s: "idle" }
  | { s: "recording"; refused?: { chord: string; why: ChordRefusal | "no-key" } }
  | { s: "conflict"; chord: string; clashes: ChordClash[]; reset?: boolean };

/** The Ctrl/Cmd key name for this platform, from the registry formatter. */
const modName = () => chordParts("mod+k", platform())[0];

function refusalText(why: ChordRefusal | "no-key", chord: string): string {
  const p = platform();
  switch (why) {
    case "no-key":
    case "bad-chord":
      return "That key can't be used.";
    case "kept-key":
      return "Esc, Tab, Enter and Space are kept for moving around.";
    case "reserved":
      return `The browser uses ${formatChord(chord, p)}.`;
    case "needs-mod":
      return `This shortcut works while you type, so it needs ${modName()}.`;
    case "locked":
      return "This shortcut can't be changed.";
  }
}

function Keys({ id }: { id: ActionId }) {
  const p = platform();
  const b = effectiveBinding(id);
  const chords = (p === "mac" && b.mac) || b.keys || [];
  if (!chords.length) return <span className="ob-kb-unset">Not set</span>;
  return (
    <>
      {chords.map((c, i) => (
        <span key={c}>
          {i > 0 && <span className="ob-kb-or"> or </span>}
          {chordParts(c, p).map((k, j) => <kbd key={j}>{k}</kbd>)}
        </span>
      ))}
    </>
  );
}

const keysText = (id: ActionId) => {
  const p = platform();
  const b = effectiveBinding(id);
  const chords = (p === "mac" && b.mac) || b.keys || [];
  return chords.length ? chords.map((c) => formatChord(c, p)).join(" or ") : "not set";
};

const defaultText = (id: ActionId) => {
  const p = platform();
  const b = getBinding(id);
  const c = ((p === "mac" && b.mac) || b.keys || [])[0];
  return c ? formatChord(c, p) : "no key";
};

export function RebindCell({ editor, id, label, clash }: { editor: Editor; id: ActionId; label: string; clash?: string[] }) {
  const [st, setSt] = useState<State>({ s: "idle" });
  const [said, setSaid] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const replaceBtn = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const rebound = isRebound(id);

  const done = (msg: string) => {
    setSt({ s: "idle" });
    setSaid(msg);
    requestAnimationFrame(() => btn.current?.focus());
  };

  const save = (chord: string, replace: ChordClash[] = []) => {
    keyOverridesStore.rebind(id, chord, replace.map((c) => c.id as ActionId));
    const lost = replace.filter((c) => !effectiveBinding(c.id as ActionId).keys?.length).map((c) => `${c.label} has no shortcut.`);
    done([`${label} is now ${formatChord(chord, platform())}.`, ...lost].join(" "));
  };

  const tryChord = (chord: string) => {
    const b = getBinding(id);
    const cur = effectiveBinding(id);
    const p = platform();
    if (((p === "mac" && cur.mac) || cur.keys || []).length === 1 && ((p === "mac" && cur.mac) || cur.keys)![0] === chord) {
      done(`${label} is already ${formatChord(chord, p)}.`);
      return;
    }
    const why = checkOverrideChord(b, chord);
    if (why) {
      setSt({ s: "recording", refused: { chord, why } });
      return;
    }
    const clashes = conflictsFor(id, chord, keyOverrides(), p);
    if (clashes.length) {
      setSt({ s: "conflict", chord, clashes });
      requestAnimationFrame(() => replaceBtn.current?.focus());
      return;
    }
    save(chord);
  };

  // Recording: the next key combo anywhere comes here and runs nothing.
  useEffect(() => {
    if (st.s !== "recording") return;
    const release = editor.keymap.intercept((e) => {
      if (isLoneModifier(e)) return;
      if (e.key === "Escape" || e.key === "Tab") {
        done("Change cancelled.");
        return;
      }
      const chord = eventChord(e, platform());
      if (!chord) {
        setSt({ s: "recording", refused: { chord: "", why: "no-key" } });
        return;
      }
      tryChord(chord);
    });
    const cancel = () => done("Change cancelled.");
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) cancel();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      release();
      window.removeEventListener("blur", cancel);
      window.removeEventListener("pointerdown", outside, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.s, editor, id]);

  const reset = () => {
    const def = ((platform() === "mac" && getBinding(id).mac) || getBinding(id).keys || [])[0];
    // Taking the default back may clash with someone's custom key: ask the same way.
    if (def) {
      const others = { ...keyOverrides() } as Record<string, readonly string[]>;
      delete others[id];
      const clashes = conflictsFor(id, def, others, platform()).filter((c) => isRebound(c.id as ActionId));
      if (clashes.length) {
        setSt({ s: "conflict", chord: def, clashes, reset: true });
        requestAnimationFrame(() => replaceBtn.current?.focus());
        return;
      }
    }
    keyOverridesStore.reset(id);
    done(`${label} is back to ${defaultText(id)}.`);
  };

  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  return (
    <div className="ob-kb-edit" ref={wrap}>
      {st.s === "recording" ? (
        <span className="ob-kb-rec">
          Press a key combo… <span className="ob-kb-when">Esc to cancel{coarse ? ". Needs a hardware keyboard." : ""}</span>
          <button className="ob-btn ob-btn-sm" onClick={() => done("Change cancelled.")}>Cancel</button>
        </span>
      ) : (
        <button
          ref={btn}
          className="ob-btn ob-btn-sm ob-kb-change"
          aria-label={`Change shortcut for ${label}, now ${keysText(id)}`}
          onClick={() => {
            setSaid(`Press a key combo for ${label}. Esc to cancel.`);
            setSt({ s: "recording" });
          }}
        >
          <Keys id={id} />
        </button>
      )}
      {rebound && st.s === "idle" && (
        <>
          <span className="ob-kb-changed" aria-hidden="true">●</span>
          <span className="ob-sr-only">changed</span>
          <button className="ob-btn ob-btn-sm" aria-label={`Reset ${label} to ${defaultText(id)}`} onClick={reset}>Reset</button>
        </>
      )}
      {clash?.length ? <span className="ob-kb-msg">Also set for: {clash.join(", ")}</span> : null}
      {st.s === "recording" && st.refused && (
        <span className="ob-kb-msg">{refusalText(st.refused.why, st.refused.chord)}</span>
      )}
      {st.s === "conflict" && (
        <span
          className="ob-kb-msg"
          role="group"
          aria-label="Shortcut already used"
          onKeyDown={(e) => {
            // Esc = Cancel here; don't let it reach the panel (which would close).
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            done("Change cancelled.");
          }}
        >
          {st.clashes.every((c) => c.canReplace) ? (
            <>
              {formatChord(st.chord, platform())} is used by {st.clashes.map((c) => c.label).join(", ")}.{" "}
              <button
                ref={replaceBtn}
                className="ob-btn ob-btn-sm"
                onClick={() => (st.reset ? resetReplacing(st.clashes) : save(st.chord, st.clashes))}
              >
                Replace
              </button>
              <button className="ob-btn ob-btn-sm" onClick={() => done("Change cancelled.")}>Cancel</button>
            </>
          ) : (
            <>
              {formatChord(st.chord, platform())} is used by {st.clashes.map((c) => c.label).join(", ")} and can't be reassigned.{" "}
              <button ref={replaceBtn} className="ob-btn ob-btn-sm" onClick={() => done("Nothing changed.")}>OK</button>
            </>
          )}
        </span>
      )}
      <span className="ob-sr-only" aria-live="assertive">
        {st.s === "recording" && st.refused ? refusalText(st.refused.why, st.refused.chord)
          : st.s === "conflict" ? `${formatChord(st.chord, platform())} is used by ${st.clashes.map((c) => c.label).join(", ")}.`
          : said}
      </span>
    </div>
  );

  function resetReplacing(clashes: ChordClash[]) {
    keyOverridesStore.reset(id, clashes.map((c) => c.id as ActionId));
    done(`${label} is back to ${defaultText(id)}.`);
  }
}
