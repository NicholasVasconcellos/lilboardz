/**
 * Activity editor body (plan 01, 3.5). The shell ("Edit activity", close) is the session
 * SidePanel. Changes apply as the user types through the board store, one undo step per
 * field commit: a text field (or the kind's form) collects its writes into one step from
 * focus to blur; each checkbox is one step.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cleanText } from "@open-board/schema/collab";
import { MAX_ACTIVITY_TITLE, parseDef, parseResults, readSnapshot, type StoredDef } from "@open-board/schema/engage";
import type { ShapeOf } from "@open-board/schema";
import type { Editor } from "../../engine/editor";
import type { UndoStep } from "../../store";
import type { EngageHostApi } from "../../../engage/hostTypes";
import { editorKinds } from "../../../engage/kinds/editor";
import { useEngage } from "./useEngage";
import { ConfirmDialog, type ConfirmRequest } from "./Confirm";
import { setEmptyTitle, setNotReady } from "./notReady";
import type { KindEditorCtx } from "../../../engage/kinds/types";

export interface ActivityEditorProps {
  editor: Editor;
  host: EngageHostApi;
  /** Activity shape id. */
  id: string;
  onClose(): void;
}

function useActivity(editor: Editor, id: string): ShapeOf<"activity"> | null {
  const store = editor.store;
  return useSyncExternalStore(
    (l) => store.subscribe(l),
    () => {
      const s = store.getShape(id);
      return s?.type === "activity" ? s : null;
    },
  );
}

export function ActivityEditor({ editor, host, id, onClose }: ActivityEditorProps) {
  const shape = useActivity(editor, id);
  const view = useEngage(host);
  const a = view.activities.find((x) => x.id === id);
  const step = useRef<UndoStep | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  // An emptied question isn't written (the schema needs one): Start stays disabled meanwhile.
  const emptyTitle = draft !== null && !cleanText(draft, MAX_ACTIVITY_TITLE);
  useEffect(() => {
    setEmptyTitle(id, emptyTitle);
    return () => setEmptyTitle(id, false);
  }, [id, emptyTitle]);
  // The kind's form reports its own unsaved problems (ranking rows); cleared when the editor closes.
  useEffect(() => () => setNotReady(id, "kind", null), [id]);

  if (!shape) {
    return (
      <div className="ob-col ob-engage-editor">
        <p className="ob-pop-help">This activity isn't on the board anymore.</p>
        <button className="ob-pill" onClick={onClose}>Done</button>
      </div>
    );
  }
  const def = shape.props.def as StoredDef;
  const ui = editorKinds.get(def.kind);
  const known = a ? a.known : true;
  /** Anonymity is locked while the card holds answers (changing it would mislabel them). */
  const answered = !!a && a.state !== "draft" && a.respondents > 0;

  /** Write a new def. `merge` folds it into the running field step. */
  const write = (next: StoredDef, merge: boolean) => {
    if (shape.isLocked) return;
    if (merge && !step.current) step.current = editor.store.beginStep();
    // The kind's needed height changed (ranking item count): grow a shorter card, never shrink it.
    const minH = ui?.minHeight?.(next) ?? 0;
    const grow = minH > shape.props.h && minH !== ui?.minHeight?.(def) ? { h: minH } : {};
    editor.store.update(id, { props: { def: next, ...grow } }, merge && step.current ? { merge: step.current } : undefined);
  };
  const fieldFocus = () => {
    step.current = editor.store.beginStep();
  };
  const fieldBlur = () => {
    step.current = null;
  };

  const title = draft ?? String(def.title ?? "");
  const cleaned = cleanText(title, MAX_ACTIVITY_TITLE);
  const hidden = (k: "anonymous" | "hideResults" | "presenterCanAnswer") => !!ui?.hideCommon?.includes(k);
  const kindCtx: KindEditorCtx = {
    cardId: id,
    state: a?.state ?? "draft",
    respondents: a?.respondents ?? 0,
    reset: () => host.reset(id),
    confirm: (message, label, onConfirm) => setConfirm({ message, confirm: label, danger: true, onConfirm }),
    setNotReady: (reason) => setNotReady(id, "kind", reason),
  };
  const flag = (k: "anonymous" | "hideResults" | "presenterCanAnswer", dflt: boolean) => (def[k] === undefined ? dflt : def[k] === true);

  return (
    <div className="ob-col ob-engage-editor">
      {!known ? (
        <p className="ob-pop-help">This activity needs a newer version of the app.</p>
      ) : (
        <>
          <label className="ob-pop-label" htmlFor="ob-engage-q">{ui?.titleLabel ?? "Question"}</label>
          <textarea
            id="ob-engage-q"
            className="ob-input ob-engage-q"
            rows={3}
            value={title}
            aria-invalid={!cleaned}
            aria-describedby={!cleaned ? "ob-engage-q-err" : undefined}
            onFocus={() => {
              fieldFocus();
              setDraft(String(def.title ?? ""));
            }}
            onBlur={() => {
              fieldBlur();
              // Show what was saved (cleaned); an empty question keeps its error until fixed.
              if (cleaned) setDraft(null);
            }}
            onChange={(e) => {
              const v = e.target.value;
              setDraft(v);
              const c = cleanText(v, MAX_ACTIVITY_TITLE);
              if (c && c !== def.title) write({ ...def, title: c }, true);
            }}
          />
          {!cleaned && (
            <p id="ob-engage-q-err" className="ob-engage-error" role="alert">{ui?.titleLabel ? `Add a ${ui.titleLabel.toLowerCase()}` : "Add a question"}</p>
          )}
          {ui && (
            <KindFields onFocus={fieldFocus} onBlur={fieldBlur}>
              <ui.Editor
                key={id /* one form per card: rows and its Start block never carry to another card */}
                def={parseDef(def) ?? def}
                activityId={id}
                host={host}
                ctx={kindCtx}
                locked={!!a && (a.state === "open" || a.respondents > 0)}
                results={parseResults(def, readSnapshot((shape as { results?: unknown }).results)?.data)}
                onChange={(next: StoredDef) => write({ ...next, kind: def.kind }, true)}
              />
            </KindFields>
          )}
          {!hidden("anonymous") && (
            <>
              <label className="ob-check">
                <input
                  type="checkbox"
                  checked={flag("anonymous", true)}
                  disabled={answered}
                  aria-describedby={answered ? "ob-engage-anon-lock" : undefined}
                  onChange={(e) => write({ ...def, anonymous: e.target.checked }, false)}
                /> Anonymous answers
              </label>
              {answered && <p id="ob-engage-anon-lock" className="ob-pop-help">Answers exist. Reset to change this.</p>}
              <p className="ob-pop-help">Names are not saved with answers. Each device still has a random id in the session data.</p>
            </>
          )}
          {!hidden("hideResults") && (
            <label className="ob-check">
              <input type="checkbox" checked={flag("hideResults", false)} onChange={(e) => write({ ...def, hideResults: e.target.checked }, false)} /> Hide results until I show them
            </label>
          )}
          {!hidden("presenterCanAnswer") && (
            <label className="ob-check">
              <input type="checkbox" checked={flag("presenterCanAnswer", false)} onChange={(e) => write({ ...def, presenterCanAnswer: e.target.checked }, false)} /> I can answer too
            </label>
          )}
          {a?.state === "closed" && a.respondents > 0 && (
            <p className="ob-engage-warn" role="note">
              This activity has answers. Changes to the question do not change answers already given. Reset to start clean.
            </p>
          )}
        </>
      )}
      <button className="ob-pill ob-pill-primary" onClick={onClose}>Done</button>
      {confirm && <ConfirmDialog req={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

/**
 * The kind's own form. Text fields: writes from focus-in to focus-out are one undo step. Each
 * button / checkbox / radio click is its own step (Safari does not focus buttons on click, and a
 * focused button that becomes disabled loses focus without a blur), and the next focus-in after
 * a click starts a new step too.
 */
function KindFields({ children, onFocus, onBlur }: { children: ReactNode; onFocus(): void; onBlur(): void }) {
  const clicked = useRef(false);
  return (
    <div
      className="ob-col ob-engage-kind-fields"
      onFocus={(e) => {
        if (clicked.current || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          clicked.current = false;
          onFocus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onBlur();
      }}
      onClickCapture={(e) => {
        if ((e.target as Element).closest?.("button, input[type=checkbox], input[type=radio]")) {
          clicked.current = true;
          onFocus();
        }
      }}
    >
      {children}
    </div>
  );
}
