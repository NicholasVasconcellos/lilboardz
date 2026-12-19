/**
 * Engage side panel body (plan 01, 3.1). The shell (title "Engage", close) is the
 * session SidePanel in CollabBar. The activity list mirrors every card's state for
 * screen readers (3.8).
 */
import { useCallback, useState } from "react";
import { listKinds } from "@open-board/schema/engage";
import type { Editor } from "../../engine/editor";
import type { EngageActivityView, EngageHostApi } from "../../../engage/hostTypes";
import { insertActivity, insertJoinCard } from "../../../engage/insert";
import { editorKinds } from "../../../engage/kinds/editor";
import { useDismiss } from "../collab/useSession";
import { ConfirmDialog, type ConfirmRequest } from "./Confirm";
import { QrCode } from "./JoinFullscreen";
import { answersText, copyLink, joinedText, pillText, useEngage } from "./useEngage";

export interface EngagePanelProps {
  host: EngageHostApi;
  editor: Editor;
  /** Opens the full-screen join view. */
  onShowJoin: () => void;
}

export function EngagePanel({ host, editor, onShowJoin }: EngagePanelProps) {
  const view = useEngage(host);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const toast = (m: string) => editor.toast(m);
  const live = !!view.link && view.hostPresent;
  const away = !!view.link && !view.hostPresent;

  const run = (p: Promise<void>) => p.catch(() => toast("Couldn't start the session."));

  return (
    <div className="ob-col ob-engage-panel">
      {!view.link && (
        <>
          <p className="ob-pop-help">Run live activities with people on their phones. They join with a QR code or a link. No account needed.</p>
          <button className="ob-pill ob-pill-primary" onClick={() => void run(host.startSession())}>Start session</button>
        </>
      )}
      {away && (
        <div className="ob-col" role="status">
          <p className="ob-engage-away">The host is away.</p>
          <button className="ob-pill ob-pill-primary" onClick={() => void run(host.takeOver())}>Take over</button>
        </div>
      )}
      {live && (
        <>
          <div className="ob-engage-live-head">
            <span className="ob-engage-live">
              <span className="ob-engage-dot" aria-hidden="true" /> Session is live
            </span>
            {view.participants !== null && <span className="ob-engage-count">{joinedText(view.participants)}</span>}
          </div>
          {view.joinUrl && (
            <>
              <QrCode text={view.joinUrl} className="ob-engage-qr-small" />
              <div className="ob-row ob-engage-link-row">
                <input className="ob-input ob-engage-link" readOnly aria-label="Join link" value={view.joinUrl} onFocus={(e) => e.currentTarget.select()} />
                <button className="ob-pill" onClick={() => copyLink(view.joinUrl!, toast)}>Copy link</button>
              </div>
            </>
          )}
          <button className="ob-pill" onClick={onShowJoin}>Show join screen</button>
        </>
      )}
      {view.notice && <p className="ob-pop-help" role="status">{view.notice}</p>}
      <div className="ob-row">
        <button className="ob-pill" onClick={() => insertJoinCard(editor)}>Add join card</button>
        <AddActivity editor={editor} />
      </div>
      {view.activities.length > 0 && <ActivityList activities={view.activities} editor={editor} />}
      {live && view.hosting && (
        <fieldset className="ob-engage-settings">
          <legend className="ob-pop-label">Settings</legend>
          <label className="ob-check">
            <input type="checkbox" checked={view.session?.reactions ?? true} onChange={(e) => host.setReactions(e.target.checked)} /> Audience reactions
          </label>
          <label className="ob-check">
            <input type="checkbox" checked={view.autostart} onChange={(e) => host.setAutostart(e.target.checked)} /> Start activities when their slide is shown
          </label>
        </fieldset>
      )}
      {view.link && (
        <button
          className="ob-pill ob-engage-danger"
          onClick={() =>
            setConfirm({
              message: "End the session? Everyone on the join page is disconnected. Results stay on the board.",
              confirm: "End session",
              danger: true,
              onConfirm: () => host.endSession(),
            })
          }
        >
          End session
        </button>
      )}
      {confirm && <ConfirmDialog req={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

function AddActivity({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const kinds = open ? listKinds() : [];
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button className="ob-pill" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Add activity</button>
      {open && (
        <div className="ob-island ob-menu ob-engage-menu" role="menu" aria-label="Add activity">
          {kinds.length === 0 && <div className="ob-menu-foot">No activity types yet.</div>}
          {kinds.map((k) => {
            const ui = editorKinds.get(k.kind);
            return (
              <button
                key={k.kind}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  insertActivity(editor, k.kind);
                }}
              >
                {ui?.icon && <span className="ob-engage-kind-icon" aria-hidden="true">{ui.icon}</span>}
                <span className="ob-engage-kind-text">
                  <span>{k.label}</span>
                  {ui?.description && <span className="ob-engage-kind-desc">{ui.description}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ActivityList({ activities, editor }: { activities: EngageActivityView[]; editor: Editor }) {
  const show = (id: string) => {
    editor.setSelection([id]);
    const b = editor.contentBounds([id]);
    if (b) {
      const pad = Math.max(b.w, b.h) * 0.25;
      editor.showBox({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 });
    }
  };
  return (
    <div className="ob-col">
      <span className="ob-pop-label" id="ob-engage-list">Activities on this board</span>
      <ul className="ob-engage-list" aria-labelledby="ob-engage-list">
        {activities.map((a) => (
          <li key={a.id}>
            <button className="ob-engage-item" onClick={() => show(a.id)}>
              <span className="ob-engage-item-title">{a.title || "Untitled activity"}</span>
              <span className="ob-engage-item-meta">
                <span>{a.label}</span>
                <span className={`ob-engage-pill ob-engage-pill-${a.known ? a.state : "unknown"}`}>{pillText(a)}</span>
                {a.hidden && <span>Results hidden</span>}
                {a.state !== "draft" && <span>{answersText(a.respondents)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
