import { useEffect, useRef } from "react";
import { isMac } from "../engine/editor";

const mod = isMac ? "⌘" : "Ctrl";
const alt = isMac ? "⌥" : "Alt";

const GROUPS: Array<[string, Array<[string, string]>]> = [
  ["Tools", [
    ["V", "Select"], ["H", "Hand (pan)"], ["N", "Sticky note"], ["T", "Text"], ["R", "Rectangle"],
    ["O", "Ellipse"], ["D", "Diamond"], ["A", "Arrow"], ["P", "Pen"], ["E", "Eraser"], ["F", "Frame"], ["S", "Shapes and icons"],
  ]],
  ["Edit", [
    [`${mod} Z`, "Undo"], [`${mod} Shift Z`, "Redo"], [`${mod} A`, "Select all"], [`${mod} D`, "Duplicate"],
    [`${mod} C / X / V`, "Copy, cut, paste"], ["Delete", "Delete"], ["Enter", "Edit text"],
    ["Arrows", "Nudge (Shift: 10px)"], ["] / [", "Bring to front / send to back"], ["Esc", "Deselect"],
    ["Shift R", "Rotate 90° right (Alt: left)"], ["Shift H / V", "Flip horizontal / vertical"],
  ]],
  // R3-05: move to keymap registry
  ["Arrange", [
    [`${alt} A / D`, "Align left / right"], [`${alt} W / S`, "Align top / bottom"], [`${alt} H / V`, "Align center / middle"],
    [`${alt} Shift H / V`, "Distribute horizontally / vertically"], [`${alt} Shift T`, "Tidy up into a grid"],
    [`${alt} Shift L / K`, "Auto-layout right / down"],
  ]],
  ["View", [
    ["Space + drag", "Pan"], [`${mod} + / -`, "Zoom in / out"], [`${mod} 0`, "Zoom to 100%"],
    ["Shift 1", "Zoom to fit"], [`${mod} S`, "Save as file"], ["?", "This list"],
  ]],
];

export function ShortcutsDialog({ onClose }: { onClose(): void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="ob-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ob-island ob-dialog" role="dialog" aria-modal="true" aria-labelledby="ob-kb-title">
        <div className="ob-dialog-head">
          <h2 id="ob-kb-title">Keyboard shortcuts</h2>
          <button ref={closeRef} className="ob-btn ob-btn-sm" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="ob-kb-grid">
          {GROUPS.map(([title, rows]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl>
                {rows.map(([k, v]) => (
                  <div key={k + v}>
                    <dt><kbd>{k}</kbd></dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
