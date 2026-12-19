/** Live recording status above the bottom toolbar: pulsing dot + timer, mic state with level, stop. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Editor } from "../../engine/editor";
import { Icon } from "../icons";
import { RecClock } from "./CollabBar";
import { startErrorMessage, type ScreenRecorder } from "./recorder";

/** Start a recording and tell the user how it went (errors are never silent). */
export function beginRecording(recorder: ScreenRecorder, editor: Editor, opts: { mic: boolean; sound?: boolean }): Promise<void> {
  return recorder.start(opts).then(
    () => {
      const st = recorder.getState();
      if (st.status === "recording" && st.mic === "blocked") editor.toast("Recording without your mic: the browser blocked it.");
    },
    (e: unknown) => editor.toast(startErrorMessage(e)),
  );
}

export function RecordingBar({ recorder }: { recorder: ScreenRecorder }) {
  const st = useSyncExternalStore(recorder.subscribe, recorder.getState);
  if (st.status === "idle") return null;
  if (st.status === "starting") {
    return (
      <div className="ob-island ob-recbar" role="status" aria-live="polite">
        <span className="ob-rec-dot ob-rec-dot-wait" aria-hidden="true" />
        <span className="ob-recbar-label">Pick a screen or tab to start recording…</span>
        <button className="ob-pill" onClick={() => recorder.stop()}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="ob-island ob-recbar ob-recbar-live" role="status" aria-label="Recording">
      <span className="ob-rec-dot" aria-hidden="true" />
      <span className="ob-recbar-label">REC</span>
      <RecClock startedAt={st.startedAt} />
      <span className="ob-sep" aria-hidden="true" />
      <MicIndicator recorder={recorder} mic={st.mic} />
      <button className="ob-pill ob-recbar-stop" aria-label="Stop recording and save" title="Stop recording and save" onClick={() => recorder.stop()}>
        <span className="ob-recbar-square" aria-hidden="true" />
        Stop
      </button>
    </div>
  );
}

function MicIndicator({ recorder, mic }: { recorder: ScreenRecorder; mic: "on" | "off" | "blocked" }) {
  const level = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (mic !== "on") return;
    let raf = 0;
    const tick = () => {
      level.current?.style.setProperty("--ob-mic-level", recorder.micLevel().toFixed(2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [recorder, mic]);
  const label = mic === "on" ? "Mic on" : mic === "blocked" ? "Mic blocked" : "Mic off";
  return (
    <span className={`ob-recbar-mic ob-recbar-mic-${mic}`} title={label} aria-label={label} role="img">
      <Icon name={mic === "on" ? "mic" : "micOff"} />
      {mic === "on" && <span className="ob-mic-level" ref={level} aria-hidden="true" />}
      <span className="ob-recbar-miclabel">{label}</span>
    </span>
  );
}
