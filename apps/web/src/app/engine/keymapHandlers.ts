/**
 * Engine handlers for every dispatched, engine-hosted entry in the keymap
 * registry. The Record type makes a missing handler a typecheck error.
 * A handler returns false when its action doesn't apply, so the key falls through.
 */
import type { EngineActionId } from "@open-board/schema/keymap";
import type { Editor } from "./editor";
import type { KeyHandler } from "./keymap";
import type { GeoKind, ToolId } from "./editor";
import * as cmd from "./commands";

export function engineHandlers(editor: Editor): Record<EngineActionId, KeyHandler> {
  const has = () => editor.selection.size > 0;
  const tool = (id: ToolId, geo?: GeoKind): KeyHandler => () => editor.setTool(id, geo);
  const nudge = (dx: number, dy: number): KeyHandler => () => {
    if (!has()) return false;
    editor.nudge(dx, dy);
  };
  const turn = (fn: () => void): KeyHandler => () => {
    if (!has() || !editor.turnable().length) return false;
    fn();
  };
  const withSel = (fn: () => void): KeyHandler => () => {
    if (!has()) return false;
    fn();
  };
  /**
   * Flow keys: only while a flow is open, and never inside a menu or dialog (their own keys win).
   * Space and the arrows need the canvas focused: on a focused button (e.g. the player bar,
   * reached by Tab) they belong to that control.
   */
  const flow = (fn: () => void, canvasOnly = true): KeyHandler => ({ event }) => {
    if (!editor.flow) return false;
    const el = event?.target as HTMLElement | null;
    if (el?.closest?.("[role=menu], [role=dialog], [role=listbox]")) return false;
    if (canvasOnly && event && !editor.isCanvasTarget(event.target)) return false;
    fn();
  };
  const editingShape = () => {
    const id = editor.textEditor.editingId;
    return id ? editor.store.getShape(id) : null;
  };

  return {
    // ---- Tools ----
    "tool.select": tool("select"),
    "tool.hand": tool("hand"),
    "tool.sticky": tool("sticky"),
    "tool.text": tool("text"),
    "tool.rectangle": tool("geo", "rectangle"),
    "tool.ellipse": tool("geo", "ellipse"),
    "tool.diamond": tool("geo", "diamond"),
    "tool.arrow": tool("arrow"),
    "tool.pen": tool("draw"),
    "tool.eraser": tool("eraser"),
    "tool.frame": tool("frame"),
    "tool.comment": tool("comment"),

    // ---- Select & edit ----
    "edit.undo": () => editor.undo(),
    "edit.redo": () => editor.redo(),
    "edit.duplicate": () => editor.duplicate(),
    "edit.selectAll": () => editor.selectAll(),
    "edit.delete": () => editor.deleteSelection(),
    "edit.editText": () => {
      const [only] = editor.selection;
      if (editor.selection.size !== 1 || !only) return false;
      editor.textEditor.start(only, true);
    },
    "edit.escape": () => {
      if (editor.interaction) editor.cancelInteraction();
      else if (editor.selection.size) editor.setSelection([]);
      else if (editor.tool !== "select") editor.setTool("select");
    },
    "edit.nudge.left": nudge(-1, 0),
    "edit.nudge.right": nudge(1, 0),
    "edit.nudge.up": nudge(0, -1),
    "edit.nudge.down": nudge(0, 1),
    "edit.nudgeBig.left": nudge(-10, 0),
    "edit.nudgeBig.right": nudge(10, 0),
    "edit.nudgeBig.up": nudge(0, -10),
    "edit.nudgeBig.down": nudge(0, 10),
    "edit.clearText": withSel(() => cmd.clearContent(editor)),
    "edit.copyImage": withSel(() => void cmd.copyAsImage(editor)),
    "edit.copyStyle": withSel(() => cmd.copyStyle(editor)),
    "edit.pasteStyle": () => cmd.pasteStyle(editor),
    "edit.copyLink": withSel(() => void cmd.copyLink(editor)),

    // ---- Multi-select (plan 02) ----
    "select.invert": () => cmd.invertSelection(editor),
    "select.sameType": () => cmd.selectSameType(editor),

    // ---- Connect (plan 03) ----
    "arrange.connect": () => {
      if (!cmd.canConnect(editor) && !cmd.tooManyToConnect(editor)) return false;
      void cmd.connectShapes(editor);
    },

    // ---- Arrange ----
    "arrange.front": () => editor.bringToFront(),
    "arrange.back": () => editor.sendToBack(),
    "arrange.forward": () => cmd.shiftZ(editor, 1),
    "arrange.backward": () => cmd.shiftZ(editor, -1),
    "arrange.group": () => cmd.group(editor),
    "arrange.ungroup": () => cmd.ungroup(editor),
    "arrange.lock": () => cmd.toggleLock(editor),
    "arrange.rotateRight": turn(() => editor.rotateSelection(90)),
    "arrange.rotateLeft": turn(() => editor.rotateSelection(-90)),
    "arrange.flipH": turn(() => editor.flipSelection("horizontal")),
    "arrange.flipV": turn(() => editor.flipSelection("vertical")),
    "arrange.align.left": withSel(() => cmd.align(editor, "left")),
    "arrange.align.center": withSel(() => cmd.align(editor, "center")),
    "arrange.align.right": withSel(() => cmd.align(editor, "right")),
    "arrange.align.top": withSel(() => cmd.align(editor, "top")),
    "arrange.align.middle": withSel(() => cmd.align(editor, "middle")),
    "arrange.align.bottom": withSel(() => cmd.align(editor, "bottom")),
    "arrange.distribute.h": withSel(() => cmd.distribute(editor, "x")),
    "arrange.distribute.v": withSel(() => cmd.distribute(editor, "y")),
    "arrange.tidy": withSel(() => cmd.tidy(editor)),
    "arrange.layout.right": withSel(() => cmd.autoLayout(editor, "right")),
    "arrange.layout.down": withSel(() => cmd.autoLayout(editor, "down")),

    // ---- Text (scope "text": the board text editor has focus) ----
    "text.finish": () => editor.textEditor.finish(),
    "text.finishFrameName": () => {
      if (editingShape()?.type !== "frame") return false;
      editor.textEditor.finish();
    },
    "text.nextSticky": () => {
      if (editingShape()?.type !== "sticky") return false;
      editor.textEditor.nextSticky(1);
    },
    "text.prevSticky": () => {
      if (editingShape()?.type !== "sticky") return false;
      editor.textEditor.nextSticky(-1);
    },

    // ---- View ----
    "view.zoomIn": () => editor.zoomStep(1),
    "view.zoomOut": () => editor.zoomStep(-1),
    "view.zoom100": () => editor.resetZoom(),
    "view.zoomFit": () => editor.zoomToFit(),

    // ---- Flow play-through ----
    "flow.play": () => {
      if (!editor.selection.size) return false;
      editor.playFlow();
    },
    "flow.toggle": flow(() => editor.flowCommand("toggle")),
    "flow.next": flow(() => editor.flowCommand("next")),
    "flow.prev": flow(() => editor.flowCommand("prev")),
    "flow.stop": flow(() => editor.stopFlow(), false),
    "flow.hold": flow(() => {}),
  };
}
