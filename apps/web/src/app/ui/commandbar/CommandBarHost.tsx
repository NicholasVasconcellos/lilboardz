import { useEffect, useState } from "react";
import type { Vec } from "../../engine/camera";
import type { Editor } from "../../engine/editor";
import { boxCenter } from "../../engine/geom";
import { describeCommands } from "@open-board/schema/commands";
import { registerShortcutSection } from "../shortcutSections";
import { useAction } from "../useEditor";
import { CommandBar } from "./CommandBar";
import { emitTourSignal } from "../../tutorial/signals";

/** Window event the main menu fires to open the bar (anchored at the viewport centre). */
export const OPEN_COMMAND_BAR = "ob:open-command-bar";
/** Window event that closes the bar (the tutorial's "Do it for me"). */
export const CLOSE_COMMAND_BAR = "ob:close-command-bar";

const TEXT_COMMANDS_SECTION = {
  id: "text-commands",
  title: "Text command list",
  rows: () => describeCommands().map((c) => ({ label: c.summary, keys: c.usage })),
};

/** Opens the text command bar from "/" or "#" on the board, or from the main menu. */
export function CommandBarHost({ editor, persistRecent = true }: { editor: Editor; persistRecent?: boolean }) {
  const [anchor, setAnchor] = useState<Vec | null>(null);

  useAction(editor, "create.command", () => {
    if (anchor) return false;
    if (editor.textEditor.editingId || editor.interaction) return false;
    setAnchor(editor.commandAnchor());
  });

  // The command list in the shortcuts panel, after the "Text commands" key group.
  useEffect(() => registerShortcutSection(TEXT_COMMANDS_SECTION), []);

  useEffect(() => {
    const open = () => setAnchor((a) => a ?? boxCenter(editor.viewport));
    const close = () => setAnchor(null);
    window.addEventListener(OPEN_COMMAND_BAR, open);
    window.addEventListener(CLOSE_COMMAND_BAR, close);
    return () => {
      window.removeEventListener(OPEN_COMMAND_BAR, open);
      window.removeEventListener(CLOSE_COMMAND_BAR, close);
    };
  }, [editor]);

  useEffect(() => {
    if (anchor) emitTourSignal("command-bar-open");
  }, [anchor]);

  if (!anchor) return null;
  return <CommandBar editor={editor} anchor={anchor} onClose={() => setAnchor(null)} persistRecent={persistRecent} />;
}
