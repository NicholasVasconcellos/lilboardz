/** Floating player for a flow play-through. Text is React text nodes only (shape text is board data). */
import type { Editor, FlowCommand } from "../engine/editor";
import { kbd } from "../engine/keymap";
import { Icon } from "./icons";
import { keepCanvasFocus } from "./canvasFocus";
import { useUi } from "./useEditor";

/**
 * `stacked`: rendered inside the toolbar stack (above the recording bar and toolbar).
 * Otherwise a floating copy that only shows while presenting (the toolbar stack is hidden then).
 */
export function FlowPlayerBar({ editor, stacked = false }: { editor: Editor; stacked?: boolean }) {
  const f = useUi(editor).playback;
  if (!f) return null;
  const cmd = (c: FlowCommand) => () => editor.flowCommand(c);
  const key = (id: Parameters<typeof kbd>[0]) => {
    const k = kbd(id);
    return k ? ` · ${k}` : "";
  };
  const btn = (label: string, icon: string, onClick: () => void, pressed?: boolean) => (
    <button
      type="button"
      className="ob-btn"
      aria-label={label}
      title={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      onClick={onClick}
    >
      <Icon name={icon} size={18} />
    </button>
  );
  return (
    // Mouse clicks keep focus on the canvas so Space and the arrow keys keep driving the player.
    <div className={`ob-island ob-flowbar ${stacked ? "ob-flowbar-stacked" : "ob-flowbar-float"}`} role="toolbar" aria-label="Flow playback" onMouseDown={keepCanvasFocus}>
      {btn(`Step back${key("flow.prev")}`, "step-back", cmd("prev"))}
      {btn(`${f.playing ? "Pause" : f.atEnd ? "Replay from step 1" : "Play"}${key("flow.toggle")}`, f.playing ? "pause" : "play", cmd("toggle"))}
      {btn(`Step forward${key("flow.next")}`, "step-forward", cmd("next"))}
      <span className="ob-flowbar-count" aria-hidden="true">
        {f.step} / {f.total}
      </span>
      <button type="button" className="ob-btn ob-flowbar-speed" aria-label={`Speed ${f.speed}x`} title="Speed" onClick={cmd("speed")}>
        {f.speed}x
      </button>
      {btn("Loop", "loop", cmd("loop"), f.loop)}
      {btn("Dim the rest", "dim", cmd("dim"), f.dim)}
      {btn("Follow with the camera", "follow", cmd("follow"), f.follow)}
      {btn(`Stop${key("flow.stop")}`, "stop", () => editor.stopFlow())}
      <span className="ob-sr-only" aria-live="polite">
        {f.label}
      </span>
    </div>
  );
}
