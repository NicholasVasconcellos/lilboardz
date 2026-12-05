import { useEffect, useRef } from "react";
import { KEY_GROUPS, listShortcuts, type ShortcutRow } from "@open-board/schema/keymap";
import { describeCommands } from "@open-board/schema/commands";
import { platform } from "../engine/platform";

function groups(): Array<[string, ShortcutRow[]]> {
  const rows = listShortcuts(platform());
  return KEY_GROUPS.map((g) => [g, rows.filter((r) => r.group === g)] as [string, ShortcutRow[]]).filter(([, r]) => r.length);
}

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
          {groups().map(([title, rows]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl>
                {rows.map((r) => (
                  <div key={r.id}>
                    <dt><kbd>{r.keys.length ? r.keys.join(" or ") : r.gesture}</kbd></dt>
                    <dd>{r.label}{r.when ? ` (${r.when})` : ""}</dd>
                  </div>
                ))}
                {title === "Text commands" && describeCommands().map((c) => (
                  <div key={`cmd-${c.name}`}>
                    <dt><kbd>{c.usage}</kbd></dt>
                    <dd>{c.summary}</dd>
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
