/** Top-bar collaboration chrome: connection status, avatars (follow), share. */
import { Icon } from "./icons";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Editor } from "../engine/editor";
import type { LiveSync, LiveStatus, PeerInfo } from "../../sync/live";
import { cleanName, initials, MAX_USER_NAME, PRESENCE_COLORS, type PeerUser } from "../../sync/presence";

export function useLive(live: LiveSync): LiveStatus {
  return useSyncExternalStore(live.subscribe, live.getStatus);
}

/** Closes a popover on outside pointerdown or Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", esc);
    };
  }, [open, close]);
  return ref;
}

export function LivePill({ live }: { live: LiveSync }) {
  const st = useLive(live);
  const n = st.peers.length;
  const label =
    st.state === "offline" ? "Offline" : st.state === "connecting" ? "Connecting…" : n ? `Live · ${n + 1}` : "Live";
  const title =
    st.state === "offline"
      ? "You're offline. Changes save on this device."
      : n
        ? `${n} other ${n === 1 ? "person" : "people"} here`
        : "Only you are here. Share the link to work together.";
  return (
    <span className={`ob-live ob-live-${st.state}`} role="status" title={title}>
      <span className="ob-live-dot" aria-hidden="true" />
      <span className="ob-live-label">{label}</span>
    </span>
  );
}

export function Avatar({ user, size = 30 }: { user: PeerUser; size?: number }) {
  return (
    <span className="ob-avatar" style={{ background: user.color, width: size, height: size }} aria-hidden="true">
      {initials(user.name)}
      {user.isAgent && <span className="ob-ai-badge">AI</span>}
    </span>
  );
}

const MAX_AVATARS = 4;

export function Avatars({ live }: { live: LiveSync }) {
  const st = useLive(live);
  const shown = st.peers.slice(0, MAX_AVATARS);
  const extra = st.peers.length - shown.length;
  return (
    <div className="ob-avatars">
      <MeAvatar live={live} me={st.me} />
      {shown.map((p) => (
        <PeerAvatar key={p.clientId} peer={p} following={st.following === p.clientId} live={live} />
      ))}
      {extra > 0 && (
        <span className="ob-avatar ob-avatar-more" title={st.peers.slice(MAX_AVATARS).map((p) => p.user.name).join(", ")}>
          +{extra}
        </span>
      )}
    </div>
  );
}

function PeerAvatar({ peer, following, live }: { peer: PeerInfo; following: boolean; live: LiveSync }) {
  const name = peer.user.isAgent ? `${peer.user.name} (AI)` : peer.user.name;
  const followsMe = peer.following === live.awareness.clientID;
  const label = following ? `Stop following ${name}` : followsMe ? `${name} is following you` : `Follow ${name}`;
  return (
    <button
      className="ob-avatar-btn"
      aria-pressed={following}
      aria-label={label}
      title={label}
      disabled={followsMe && !following}
      onClick={() => live.follow(following ? null : peer.clientId)}
    >
      <Avatar user={peer.user} />
    </button>
  );
}

function MeAvatar({ live, me }: { live: LiveSync; me: PeerUser }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(me.name);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  useEffect(() => setDraft(me.name), [me.name, open]);
  const commit = () => {
    const name = cleanName(draft);
    if (name && name !== me.name) live.setUser({ ...me, name });
  };
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button
        className="ob-avatar-btn ob-avatar-me"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`You: ${me.name}. Change your name`}
        title={`You: ${me.name}`}
        onClick={() => setOpen(!open)}
      >
        <Avatar user={me} />
      </button>
      {open && (
        <div className="ob-island ob-pop" role="dialog" aria-label="Your name and color">
          <label className="ob-pop-label" htmlFor="ob-me-name">Your name</label>
          <input
            id="ob-me-name"
            className="ob-input"
            value={draft}
            maxLength={MAX_USER_NAME}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commit();
                close();
              }
            }}
          />
          <div className="ob-pop-swatches" role="group" aria-label="Your color">
            {PRESENCE_COLORS.map((c) => (
              <button
                key={c}
                className="ob-swatch"
                style={{ background: c }}
                aria-label={c}
                aria-pressed={me.color === c}
                onClick={() => live.setUser({ ...me, name: cleanName(draft) || me.name, color: c })}
              />
            ))}
          </div>
          <p className="ob-pop-help">Others see this name next to your cursor.</p>
        </div>
      )}
    </div>
  );
}

export function ShareButton({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const url = location.href;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      editor.toast("Link copied");
    } catch {
      editor.toast("Couldn't copy. Select the link and copy it.");
    }
  };
  return (
    <div className="ob-pop-wrap" ref={ref}>
      <button
        className="ob-pill ob-pill-primary ob-share"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) void copy();
          setOpen(!open);
        }}
      >
        <Icon name="share" size={18} /> Share
      </button>
      {open && (
        <div className="ob-island ob-pop ob-share-pop" role="dialog" aria-labelledby="ob-share-title">
          <h2 id="ob-share-title" className="ob-pop-title">Share board</h2>
          <p className="ob-pop-help">
            <strong>Anyone with the link can edit.</strong> Changes go straight between browsers, encrypted end to
            end.
          </p>
          <input
            className="ob-input"
            readOnly
            value={url}
            aria-label="Board link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <p className="ob-pop-help">
            There's no server copy. The board syncs while someone who has it is online. Save a file to keep a backup.
          </p>
          <button className="ob-pill ob-pill-primary" onClick={() => void copy()}>Copy link</button>
        </div>
      )}
    </div>
  );
}

export function FollowBanner({ live }: { live: LiveSync }) {
  const st = useLive(live);
  const p = st.following === null ? null : st.peers.find((x) => x.clientId === st.following);
  if (!p) return null;
  return (
    <div className="ob-follow" style={{ borderColor: p.user.color }} role="status">
      <span>Following {p.user.name}. Move to stop.</span>
      <button className="ob-follow-stop" onClick={() => live.follow(null)} aria-label="Stop following">×</button>
    </div>
  );
}
