/**
 * Keymap registry: every keyboard shortcut and pointer gesture of the board app.
 *
 * The web dispatcher (apps/web/src/app/engine/keymap.ts) runs on this data, the
 * shortcuts panel, the static /shortcuts/ page and the MCP `list_shortcuts` tool
 * show it. One source, so the list can't drift from what the app does.
 *
 * This file has NO imports (no zod, no yjs) so pages outside the canvas bundle
 * can use it. Import it as "@open-board/schema/keymap" or by relative path.
 *
 * Adding a shortcut (other plans): add entries to your own R3_* section below,
 * then a handler (engine: keymapHandlers.ts; ui: useAction). See
 * docs/plans/r3/01-shortcuts-reference.md §6.9.
 */

export type KeyPlatform = "mac" | "other";

/** Where a binding is live. See dispatch rules in apps/web/src/app/engine/keymap.ts. */
export type KeyScope =
  | "app" // anywhere in the app, even while typing. Must include mod.
  | "board" // key aimed at the board (not typing; see target rules)
  | "text" // the board text editor textarea has focus
  | "present" // modal scope: live while presenting, checked before board
  | "flow"; // modal scope: live while a flow play-through is open (plan 07)
// Other plans add modal scopes here, e.g. "build" (08), "command" (09).

export const KEY_GROUPS = [
  "Tools", "Select & edit", "Arrange", "Text", "View", "File", "Collaborate",
  "Mouse & trackpad", "Touch", "Menus & panels", "Fast build", "Text commands",
] as const;
export type KeyGroup = (typeof KEY_GROUPS)[number];

/**
 * Modifier each pointer gesture reads. tools.ts indexes PointerInfo with these.
 * "mod" = Ctrl or Cmd; "toggle" = the platform key (Cmd on Mac, Ctrl elsewhere; Mac Ctrl-click stays right-click).
 */
export const POINTER_MODS = {
  addToSelection: "shift", // tools.ts select click and marquee
  toggleSelect: "toggle", // tools.ts select click and marquee (plan 02)
  deepSelect: "alt", // tools.ts click picks one shape inside its group (plan 02)
  marqueeSubtract: "alt", // tools.ts marquee removes boxed shapes (plan 02)
  axisLock: "shift", // tools.ts translate
  noSnap: "mod", // tools.ts translate
  keepAspect: "shift", // tools.ts resize
  square: "shift", // tools.ts shape create
  straightLine: "shift", // tools.ts draw
  fineRotate: "shift", // tools.ts rotate
  noBind: "mod", // tools.ts arrow create / handle drag
  branchFromDot: "shift", // tools.ts hover dot click (plan 08)
  skipSegment: "shift", // tools.ts: shift-press on an elbow line skips the segment grab
} as const satisfies Record<string, PointerModKey>;
export type PointerModKey = "shift" | "alt" | "mod" | "toggle";
export type PointerMod = keyof typeof POINTER_MODS;

export interface KeyBinding {
  /** Stable dotted id: "<area>.<action>[.<variant>]". Never reuse or rename a shipped id. */
  id: string;
  /** Sentence case, no trailing period, no em dash. Shown in panel, page, MCP. */
  label: string;
  group: KeyGroup;
  /** One scope or several (e.g. ["board", "text"] for bold). */
  scope: KeyScope | readonly KeyScope[];
  /** Chords that are dispatched and shown, in display order. */
  keys?: readonly string[];
  /** Mac replacement for `keys` (whole list). Omit when "mod" resolution is enough. */
  mac?: readonly string[];
  /** Chords that are dispatched but not shown (still found by search and press-a-key). */
  aliases?: readonly string[];
  /** "key" = by typed character, "code" = by physical key. Default: see matchChord. */
  match?: "key" | "code";
  /** Pointer or display-only gesture, e.g. "drag", "click", "wheel", "Arrow keys". */
  gesture?: string;
  /** The POINTER_MODS key this gesture uses; tools.ts must read the same key. */
  pointerMod?: PointerMod;
  /** Short condition, shown muted: "1 shape selected", "while editing text". */
  when?: string;
  /** Search synonyms. */
  tags?: readonly string[];
  /** false: listed but never dispatched (native clipboard, component-local keys, gestures). */
  dispatch?: false;
  /** false: dispatched but not listed (covered by a combined display row). */
  listed?: false;
  /** For a listed:false entry: id of the listed row that shows its key (press-a-key mode). */
  shownAs?: string;
  /** "ui": a React component registers the handler with useAction. Default: the engine. */
  host?: "ui";
  /** false: held-key auto-repeat is ignored. Default: repeats. */
  repeat?: false;
  /** false: the dispatcher doesn't call preventDefault when the handler runs. */
  preventDefault?: false;
  /** MCP tool that does the same thing for an agent, e.g. "add_next_shape". */
  mcpTool?: string;
}

// ---------------------------------------------------------------------------
// Core sections (owner: plan 01)
// ---------------------------------------------------------------------------

const TOOLS = [
  { id: "tool.select", label: "Select", group: "Tools", scope: "board", keys: ["v"], tags: ["pointer", "arrow tool"] },
  { id: "tool.hand", label: "Hand (pan)", group: "Tools", scope: "board", keys: ["h"], tags: ["pan", "move board"] },
  { id: "tool.sticky", label: "Sticky note", group: "Tools", scope: "board", keys: ["n"], tags: ["note", "post-it"], mcpTool: "create_shapes" },
  { id: "tool.text", label: "Text", group: "Tools", scope: "board", keys: ["t"], mcpTool: "create_shapes" },
  { id: "tool.rectangle", label: "Rectangle", group: "Tools", scope: "board", keys: ["r"], tags: ["shape", "box", "square"], mcpTool: "create_shapes" },
  { id: "tool.ellipse", label: "Ellipse", group: "Tools", scope: "board", keys: ["o"], tags: ["shape", "circle", "oval"], mcpTool: "create_shapes" },
  { id: "tool.diamond", label: "Diamond", group: "Tools", scope: "board", keys: ["d"], tags: ["shape", "rhombus", "decision"], mcpTool: "create_shapes" },
  { id: "tool.arrow", label: "Arrow", group: "Tools", scope: "board", keys: ["a"], tags: ["connector", "line", "edge"], mcpTool: "connect_shapes" },
  { id: "tool.pen", label: "Pen", group: "Tools", scope: "board", keys: ["p"], tags: ["draw", "pencil", "freehand"] },
  { id: "tool.eraser", label: "Eraser", group: "Tools", scope: "board", keys: ["e"], tags: ["erase", "rubber"] },
  { id: "tool.frame", label: "Frame", group: "Tools", scope: "board", keys: ["f"], tags: ["section", "slide"] },
  { id: "tool.comment", label: "Comment", group: "Tools", scope: "board", keys: ["c"], tags: ["pin", "feedback"] },
  { id: "view.shapesPanel", label: "Shapes panel", group: "Tools", scope: "board", keys: ["s"], host: "ui", repeat: false, tags: ["library", "icons", "more shapes"] },
] as const satisfies readonly KeyBinding[];

const EDIT = [
  { id: "edit.undo", label: "Undo", group: "Select & edit", scope: "board", keys: ["mod+z"] },
  { id: "edit.redo", label: "Redo", group: "Select & edit", scope: "board", keys: ["mod+shift+z"], aliases: ["mod+y"] },
  { id: "edit.duplicate", label: "Duplicate", group: "Select & edit", scope: "board", keys: ["mod+d"], tags: ["copy", "clone"] },
  { id: "edit.selectAll", label: "Select all", group: "Select & edit", scope: "board", keys: ["mod+a"] },
  { id: "edit.copy", label: "Copy", group: "Select & edit", scope: "board", keys: ["mod+c"], dispatch: false, tags: ["clipboard"] },
  { id: "edit.cut", label: "Cut", group: "Select & edit", scope: "board", keys: ["mod+x"], dispatch: false, tags: ["clipboard"] },
  { id: "edit.paste", label: "Paste", group: "Select & edit", scope: "board", keys: ["mod+v"], dispatch: false, tags: ["clipboard"] },
  { id: "edit.delete", label: "Delete", group: "Select & edit", scope: "board", keys: ["delete", "backspace"], mac: ["backspace", "delete"], aliases: ["shift+delete", "shift+backspace"], tags: ["remove"] },
  { id: "edit.editText", label: "Edit text (embed: open it)", group: "Select & edit", scope: "board", keys: ["enter"], aliases: ["shift+enter"], when: "1 shape selected", tags: ["type", "rename"] },
  { id: "edit.escape", label: "Close embed, cancel, clear a pinned item, then deselect, then Select tool", group: "Select & edit", scope: "board", keys: ["escape"], aliases: ["shift+escape"], preventDefault: false, tags: ["deselect", "cancel"] },
  { id: "edit.nudge", label: "Nudge 1 px (Shift: 10 px)", group: "Select & edit", scope: "board", gesture: "Arrow keys", dispatch: false, tags: ["move"] },
  { id: "edit.nudge.left", label: "Nudge left", group: "Select & edit", scope: "board", keys: ["left"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudge.right", label: "Nudge right", group: "Select & edit", scope: "board", keys: ["right"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudge.up", label: "Nudge up", group: "Select & edit", scope: "board", keys: ["up"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudge.down", label: "Nudge down", group: "Select & edit", scope: "board", keys: ["down"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudgeBig.left", label: "Nudge left 10 px", group: "Select & edit", scope: "board", keys: ["shift+left"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudgeBig.right", label: "Nudge right 10 px", group: "Select & edit", scope: "board", keys: ["shift+right"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudgeBig.up", label: "Nudge up 10 px", group: "Select & edit", scope: "board", keys: ["shift+up"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.nudgeBig.down", label: "Nudge down 10 px", group: "Select & edit", scope: "board", keys: ["shift+down"], listed: false, shownAs: "edit.nudge" },
  { id: "edit.clearText", label: "Clear content", group: "Select & edit", scope: "board", keys: ["mod+backspace"], when: "with a selection", tags: ["empty text"] },
  { id: "edit.copyImage", label: "Copy as image (PNG)", group: "Select & edit", scope: "board", keys: ["mod+shift+c"], match: "code", when: "with a selection", tags: ["png", "screenshot"] },
  { id: "edit.copyStyle", label: "Copy style", group: "Select & edit", scope: "board", keys: ["mod+alt+c"], when: "with a selection", tags: ["format painter"] },
  { id: "edit.pasteStyle", label: "Paste style", group: "Select & edit", scope: "board", keys: ["mod+alt+v"], tags: ["format painter"] },
  { id: "edit.copyLink", label: "Copy link", group: "Select & edit", scope: "board", keys: ["mod+alt+shift+c"], when: "with a selection", tags: ["share", "url"] },
] as const satisfies readonly KeyBinding[];

const ARRANGE = [
  { id: "arrange.front", label: "Bring to front", group: "Arrange", scope: "board", keys: ["]"], preventDefault: false, tags: ["order", "z-index", "layer"] },
  { id: "arrange.back", label: "Send to back", group: "Arrange", scope: "board", keys: ["["], preventDefault: false, tags: ["order", "z-index", "layer"] },
  { id: "arrange.forward", label: "Bring forward", group: "Arrange", scope: "board", keys: ["mod+]"], match: "code", tags: ["order", "z-index", "layer"] },
  { id: "arrange.backward", label: "Send backward", group: "Arrange", scope: "board", keys: ["mod+["], match: "code", tags: ["order", "z-index", "layer"] },
  { id: "arrange.group", label: "Group", group: "Arrange", scope: "board", keys: ["mod+g"], match: "code", repeat: false },
  { id: "arrange.ungroup", label: "Ungroup", group: "Arrange", scope: "board", keys: ["mod+shift+g"], match: "code", repeat: false },
  { id: "arrange.lock", label: "Lock or unlock", group: "Arrange", scope: "board", keys: ["mod+shift+l"], match: "code", repeat: false, tags: ["pin", "freeze"] },
  { id: "arrange.rotateRight", label: "Rotate 90° right", group: "Arrange", scope: "board", keys: ["shift+r"], match: "code", when: "with a selection", tags: ["turn", "clockwise"] },
  { id: "arrange.rotateLeft", label: "Rotate 90° left", group: "Arrange", scope: "board", keys: ["alt+shift+r"], match: "code", when: "with a selection", tags: ["turn", "counterclockwise"] },
  { id: "arrange.flipH", label: "Flip horizontal", group: "Arrange", scope: "board", keys: ["shift+h"], match: "code", when: "with a selection", tags: ["mirror"] },
  { id: "arrange.flipV", label: "Flip vertical", group: "Arrange", scope: "board", keys: ["shift+v"], match: "code", when: "with a selection", tags: ["mirror"] },
  { id: "arrange.align.left", label: "Align left", group: "Arrange", scope: "board", keys: ["alt+a"], when: "with a selection" },
  { id: "arrange.align.center", label: "Align center", group: "Arrange", scope: "board", keys: ["alt+h"], when: "with a selection", tags: ["horizontal center"] },
  { id: "arrange.align.right", label: "Align right", group: "Arrange", scope: "board", keys: ["alt+d"], when: "with a selection" },
  { id: "arrange.align.top", label: "Align top", group: "Arrange", scope: "board", keys: ["alt+w"], when: "with a selection" },
  { id: "arrange.align.middle", label: "Align middle", group: "Arrange", scope: "board", keys: ["alt+v"], when: "with a selection", tags: ["vertical center"] },
  { id: "arrange.align.bottom", label: "Align bottom", group: "Arrange", scope: "board", keys: ["alt+s"], when: "with a selection" },
  { id: "arrange.distribute.h", label: "Distribute horizontally", group: "Arrange", scope: "board", keys: ["alt+shift+h"], when: "3 or more selected", tags: ["space evenly"] },
  { id: "arrange.distribute.v", label: "Distribute vertically", group: "Arrange", scope: "board", keys: ["alt+shift+v"], when: "3 or more selected", tags: ["space evenly"] },
] as const satisfies readonly KeyBinding[];

const TEXT = [
  { id: "text.bold", label: "Bold", group: "Text", scope: ["board", "text"], keys: ["mod+b"], host: "ui", tags: ["format"] },
  { id: "text.italic", label: "Italic", group: "Text", scope: ["board", "text"], keys: ["mod+i"], host: "ui", tags: ["format"] },
  { id: "text.underline", label: "Underline", group: "Text", scope: ["board", "text"], keys: ["mod+u"], host: "ui", tags: ["format"] },
  { id: "text.finish", label: "Finish editing", group: "Text", scope: "text", keys: ["escape", "mod+enter"], aliases: ["shift+escape", "mod+shift+enter"], when: "while editing text", tags: ["done", "stop typing"] },
  { id: "text.finishFrameName", label: "Finish frame name", group: "Text", scope: "text", keys: ["enter"], aliases: ["shift+enter"], when: "editing a frame name" },
  { id: "text.nextSticky", label: "New sticky note to the right", group: "Text", scope: "text", keys: ["tab"], when: "editing a sticky note", mcpTool: "add_next_shape", tags: ["next", "chain"] },
  { id: "text.prevSticky", label: "New sticky note to the left", group: "Text", scope: "text", keys: ["shift+tab"], when: "editing a sticky note", mcpTool: "add_next_shape", tags: ["next", "chain"] },
] as const satisfies readonly KeyBinding[];

const VIEW = [
  { id: "view.zoomIn", label: "Zoom in", group: "View", scope: "board", keys: ["mod+="], aliases: ["mod+plus"], match: "key" },
  { id: "view.zoomOut", label: "Zoom out", group: "View", scope: "board", keys: ["mod+-"], match: "key" },
  { id: "view.zoom100", label: "Zoom to 100%", group: "View", scope: "board", keys: ["mod+0", "shift+0"], tags: ["reset zoom", "actual size"] },
  { id: "view.zoomFit", label: "Zoom to fit", group: "View", scope: "board", keys: ["shift+1"], tags: ["show all", "fit"] },
  { id: "view.shortcuts", label: "Keyboard shortcuts", group: "View", scope: "board", keys: ["?"], aliases: ["f1", "mod+/"], host: "ui", match: "key", repeat: false, tags: ["help", "keys", "hotkeys", "cheat sheet"] },
  { id: "view.comments", label: "Show or hide comments", group: "View", scope: "board", keys: ["shift+c"], host: "ui", match: "code", repeat: false },
  { id: "view.contextMenu", label: "Open context menu", group: "View", scope: "board", keys: ["shift+f10", "contextmenu"], host: "ui", tags: ["right-click menu"] },
  { id: "view.pan.space", label: "Pan the board", group: "View", scope: "board", gesture: "space+drag", dispatch: false, tags: ["hand", "move board"] },
] as const satisfies readonly KeyBinding[];

const FILE = [
  { id: "file.save", label: "Save to file", group: "File", scope: "app", keys: ["mod+s"], host: "ui", tags: ["download", "export"] },
  { id: "file.nameVersion", label: "Name current version", group: "File", scope: "app", keys: ["mod+alt+s"], match: "code", host: "ui", repeat: false, tags: ["version history", "snapshot"] },
] as const satisfies readonly KeyBinding[];

const COLLAB = [
  { id: "present.toggle", label: "Start or stop presenting", group: "Collaborate", scope: "app", keys: ["mod+alt+p"], match: "code", host: "ui", repeat: false, tags: ["presentation", "follow me"] },
  { id: "present.next", label: "Next frame", group: "Collaborate", scope: "present", keys: ["right", "down", "pagedown", "space"], aliases: ["shift+right", "shift+down", "shift+pagedown", "shift+space"], host: "ui", when: "while presenting", tags: ["slide"] },
  { id: "present.prev", label: "Previous frame", group: "Collaborate", scope: "present", keys: ["left", "up", "pageup"], aliases: ["shift+left", "shift+up", "shift+pageup"], host: "ui", when: "while presenting", tags: ["slide"] },
  { id: "present.stop", label: "Stop presenting", group: "Collaborate", scope: "present", keys: ["escape"], aliases: ["shift+escape"], host: "ui", when: "while presenting" },
] as const satisfies readonly KeyBinding[];

const POINTER = [
  { id: "pointer.zoomWheel", label: "Zoom", group: "Mouse & trackpad", scope: "board", gesture: "mod+wheel", dispatch: false, tags: ["scroll"] },
  { id: "pointer.panScroll", label: "Pan", group: "Mouse & trackpad", scope: "board", gesture: "wheel or two-finger scroll", dispatch: false, tags: ["scroll", "move board"] },
  { id: "pointer.zoomPinch", label: "Zoom", group: "Mouse & trackpad", scope: "board", gesture: "pinch", dispatch: false },
  { id: "pointer.panMiddle", label: "Pan", group: "Mouse & trackpad", scope: "board", gesture: "middle-drag", dispatch: false, tags: ["move board"] },
  { id: "pointer.editDblClick", label: "Edit text", group: "Mouse & trackpad", scope: "board", gesture: "double-click a shape", dispatch: false },
  { id: "pointer.newStickyDblClick", label: "New sticky note", group: "Mouse & trackpad", scope: "board", gesture: "double-click empty board", dispatch: false },
  { id: "pointer.contextMenu", label: "Context menu", group: "Mouse & trackpad", scope: "board", gesture: "right-click (Mac: also Ctrl-click)", dispatch: false },
  { id: "pointer.addToSelection", label: "Add to or remove from selection", group: "Mouse & trackpad", scope: "board", gesture: "click or drag", pointerMod: "addToSelection", dispatch: false, tags: ["multi-select", "marquee"] },
  { id: "pointer.toggleSelect", label: "Add to or remove from selection", group: "Mouse & trackpad", scope: "board", gesture: "click or drag", pointerMod: "toggleSelect", dispatch: false, tags: ["multi-select", "marquee", "ctrl-click", "cmd-click"] },
  { id: "pointer.deepSelect", label: "Select one shape inside a group", group: "Mouse & trackpad", scope: "board", gesture: "click", pointerMod: "deepSelect", dispatch: false, tags: ["group member"] },
  { id: "pointer.marqueeSubtract", label: "Remove boxed shapes from selection", group: "Mouse & trackpad", scope: "board", gesture: "drag on empty board", pointerMod: "marqueeSubtract", dispatch: false, tags: ["marquee", "deselect"] },
  { id: "pointer.selectNotOpenLink", label: "Select a link without opening it", group: "Mouse & trackpad", scope: "board", gesture: "click", pointerMod: "addToSelection", dispatch: false },
  { id: "pointer.axisLock", label: "Move in a straight line", group: "Mouse & trackpad", scope: "board", gesture: "drag", pointerMod: "axisLock", dispatch: false, tags: ["axis", "constrain"] },
  { id: "pointer.noSnap", label: "Move without snapping", group: "Mouse & trackpad", scope: "board", gesture: "drag", pointerMod: "noSnap", dispatch: false, tags: ["snap", "guides"] },
  { id: "pointer.keepAspect", label: "Resize keeping proportions", group: "Mouse & trackpad", scope: "board", gesture: "drag a corner", pointerMod: "keepAspect", dispatch: false, tags: ["aspect ratio"] },
  { id: "pointer.square", label: "Draw a square or circle", group: "Mouse & trackpad", scope: "board", gesture: "drag", pointerMod: "square", dispatch: false, tags: ["shape"] },
  { id: "pointer.straightLine", label: "Draw a straight line", group: "Mouse & trackpad", scope: "board", gesture: "drag", pointerMod: "straightLine", dispatch: false, tags: ["pen"] },
  { id: "pointer.fineRotate", label: "Rotate in small steps", group: "Mouse & trackpad", scope: "board", gesture: "drag the rotate handle", pointerMod: "fineRotate", dispatch: false },
  { id: "pointer.noBind", label: "Draw an arrow without connecting it", group: "Mouse & trackpad", scope: "board", gesture: "drag", pointerMod: "noBind", dispatch: false, tags: ["arrow", "unbound"] },
] as const satisfies readonly KeyBinding[];

const TOUCH = [
  { id: "touch.pan", label: "Pan", group: "Touch", scope: "board", gesture: "two-finger drag", dispatch: false },
  { id: "touch.pinch", label: "Zoom", group: "Touch", scope: "board", gesture: "pinch", dispatch: false },
  { id: "touch.doubleTap", label: "Edit text or add a sticky note", group: "Touch", scope: "board", gesture: "double-tap", dispatch: false },
] as const satisfies readonly KeyBinding[];

const LOCAL = [
  { id: "local.menuClose", label: "Close menu or dialog", group: "Menus & panels", scope: "board", keys: ["escape"], dispatch: false, when: "in a menu or dialog" },
  { id: "local.menuMove", label: "Move between items", group: "Menus & panels", scope: "board", gesture: "Arrow keys", dispatch: false, when: "in a menu" },
  { id: "local.shapesPlace", label: "Place the chosen shape", group: "Menus & panels", scope: "board", keys: ["mod+enter"], dispatch: false, when: "in the shapes panel" },
  { id: "local.eyedropperPick", label: "Pick the color", group: "Menus & panels", scope: "board", keys: ["enter"], dispatch: false, when: "while using the eyedropper" },
  { id: "local.eyedropperCancel", label: "Cancel the eyedropper", group: "Menus & panels", scope: "board", keys: ["escape"], dispatch: false, when: "while using the eyedropper" },
  { id: "local.toolbarMove", label: "Move a toolbar item", group: "Menus & panels", scope: "board", keys: ["alt+left", "alt+right"], dispatch: false, when: "while customizing the toolbar" },
  { id: "local.toolbarHide", label: "Hide a toolbar item", group: "Menus & panels", scope: "board", keys: ["delete"], dispatch: false, when: "while customizing the toolbar" },
] as const satisfies readonly KeyBinding[];

// ---- R3 sections: owner plans fill these. Keep them in plan order. ----
const R3_MULTI_SELECT = [
  { id: "select.invert", label: "Invert selection", group: "Select & edit", scope: "board", keys: ["mod+shift+a"], tags: ["reverse", "select others"] },
  { id: "select.sameType", label: "Select same type", group: "Select & edit", scope: "board", keys: ["mod+alt+a"], when: "with a selection", tags: ["similar", "kind"], mcpTool: "find_shapes" },
] as const satisfies readonly KeyBinding[]; // plan 02
const R3_CONNECT = [
  { id: "arrange.connect", label: "Connect selected shapes", group: "Arrange", scope: "board", keys: ["l"], repeat: false, when: "2 or more selected", tags: ["arrow", "link", "edge"], mcpTool: "connect_shapes" },
] as const satisfies readonly KeyBinding[]; // plan 03
const R3_THEME = [] as const satisfies readonly KeyBinding[]; // plan 04
const R3_AUTO_ALIGN = [ // plan 05
  { id: "arrange.tidy", label: "Tidy up into a grid", group: "Arrange", scope: "board", keys: ["alt+shift+t"], when: "2 or more selected", tags: ["grid", "clean up", "arrange"], mcpTool: "organize_shapes" },
  { id: "arrange.layout.right", label: "Auto-layout right", group: "Arrange", scope: "board", keys: ["alt+shift+l"], when: "shapes joined by arrows", tags: ["flow", "flowchart", "graph", "arrange"], mcpTool: "organize_shapes" },
  { id: "arrange.layout.down", label: "Auto-layout down", group: "Arrange", scope: "board", keys: ["alt+shift+k"], when: "shapes joined by arrows", tags: ["flow", "flowchart", "graph", "arrange"], mcpTool: "organize_shapes" },
] as const satisfies readonly KeyBinding[];
const R3_GIF = [] as const satisfies readonly KeyBinding[]; // plan 06
const R3_FLOW = [
  { id: "flow.play", label: "Play flow from selection", group: "View", scope: "board", keys: ["shift+p"], match: "code", repeat: false, when: "a shape with arrows going out", tags: ["play-through", "animate", "walk", "downstream"], mcpTool: "get_flow" },
  { id: "flow.toggle", label: "Pause or resume flow", group: "View", scope: "flow", keys: ["space"], repeat: false, when: "while a flow plays", tags: ["play-through"] },
  { id: "flow.next", label: "Next flow step", group: "View", scope: "flow", keys: ["right"], when: "while a flow plays", tags: ["play-through", "step"] },
  { id: "flow.prev", label: "Previous flow step", group: "View", scope: "flow", keys: ["left"], when: "while a flow plays", tags: ["play-through", "step"] },
  { id: "flow.stop", label: "Stop flow", group: "View", scope: "flow", keys: ["escape"], when: "while a flow plays", tags: ["play-through"] },
  { id: "flow.hold", label: "Ignore up and down while a flow plays", group: "View", scope: "flow", keys: ["up", "down"], listed: false },
] as const satisfies readonly KeyBinding[]; // plan 07
const R3_FAST_BUILD = [
  { id: "build.next", label: "Add a connected shape in that direction", group: "Fast build", scope: ["board", "text"], keys: ["alt+right", "alt+left", "alt+up", "alt+down"], dispatch: false, when: "1 shape or sticky selected, or while fast building", mcpTool: "build_flow", tags: ["flow", "chain", "next", "diagram"] },
  { id: "build.branch", label: "Branch: add shapes from this one", group: "Fast build", scope: ["board", "text"], keys: ["alt+shift+right", "alt+shift+left", "alt+shift+up", "alt+shift+down"], dispatch: false, when: "1 shape or sticky selected, or while fast building", mcpTool: "build_flow", tags: ["fork", "flow", "diagram"] },
  { id: "build.branchDot", label: "Branch from a shape", group: "Fast build", scope: "board", gesture: "click a hover dot", pointerMod: "branchFromDot", dispatch: false, tags: ["fork", "flow"] },
  { id: "build.repeat", label: "Add another in the same or opposite direction", group: "Fast build", scope: "text", keys: ["tab", "shift+tab"], dispatch: false, when: "while fast building", tags: ["flow", "repeat"] },
  { id: "build.end", label: "Finish (removes an empty new shape)", group: "Fast build", scope: "text", keys: ["escape"], dispatch: false, when: "while fast building", tags: ["done", "stop"] },
  { id: "build.next.right", label: "Add a connected shape right", group: "Fast build", scope: ["board", "text"], keys: ["alt+right"], listed: false, shownAs: "build.next" },
  { id: "build.next.left", label: "Add a connected shape left", group: "Fast build", scope: ["board", "text"], keys: ["alt+left"], listed: false, shownAs: "build.next" },
  { id: "build.next.up", label: "Add a connected shape up", group: "Fast build", scope: ["board", "text"], keys: ["alt+up"], listed: false, shownAs: "build.next" },
  { id: "build.next.down", label: "Add a connected shape down", group: "Fast build", scope: ["board", "text"], keys: ["alt+down"], listed: false, shownAs: "build.next" },
  { id: "build.branch.right", label: "Branch right", group: "Fast build", scope: ["board", "text"], keys: ["alt+shift+right"], listed: false, shownAs: "build.branch" },
  { id: "build.branch.left", label: "Branch left", group: "Fast build", scope: ["board", "text"], keys: ["alt+shift+left"], listed: false, shownAs: "build.branch" },
  { id: "build.branch.up", label: "Branch up", group: "Fast build", scope: ["board", "text"], keys: ["alt+shift+up"], listed: false, shownAs: "build.branch" },
  { id: "build.branch.down", label: "Branch down", group: "Fast build", scope: ["board", "text"], keys: ["alt+shift+down"], listed: false, shownAs: "build.branch" },
  // Reserved: mod+arrows for future "select the neighbour" navigation.
] as const satisfies readonly KeyBinding[]; // plan 08
const R3_TEXT_COMMANDS = [
  // Shift is ignored for "/" and "#" ("#" is Shift+3 on US layouts, "/" Shift+7 on German): matched by typed character.
  { id: "create.command", label: "Insert from a text command", group: "Text commands", scope: "board", keys: ["/", "#"], match: "key", host: "ui", repeat: false, tags: ["slash", "hash", "template", "swimlane", "kanban", "table", "flow"], mcpTool: "run_board_command" },
] as const satisfies readonly KeyBinding[]; // plan 09
const R3_ARROW_ADD = [ // plan 10
  { id: "build.arrowAddShape", label: "Add a shape at the loose end of the arrow", group: "Fast build", scope: "board", keys: ["mod+enter"], repeat: false, when: "1 arrow with a loose end selected", mcpTool: "add_shape_at_arrow_end", tags: ["arrow", "plus", "next", "flow"] },
  { id: "build.arrowAddClick", label: "Add a shape at a loose arrow end", group: "Fast build", scope: "board", gesture: "click the + on an arrow end", dispatch: false, mcpTool: "add_shape_at_arrow_end", tags: ["arrow", "plus", "next", "flow"] },
] as const satisfies readonly KeyBinding[];
const R3_TUTORIAL = [ // plan 11
  { id: "tutorial.focusCoach", label: "Move focus between the board and the tutorial card", group: "Menus & panels", scope: "board", keys: ["f6"], host: "ui", repeat: false, when: "in the tutorial", tags: ["tutorial", "lesson", "help"] },
] as const satisfies readonly KeyBinding[];

const ENGAGE_PIN = [ // engagement plan 07 (2x2 matrix), issue #134
  { id: "engage.pinItem", label: "Pin an item on a 2x2 matrix card (0 = item 10; again or Esc clears)", group: "Collaborate", scope: "board", gesture: "1 to 9, 0", dispatch: false, when: "1 matrix card selected", tags: ["engage", "activity", "focus", "spread", "results", "legend"] },
  ...(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const).map((k) => ({
    id: `engage.pinItem.${k}` as const, label: `Pin item ${k === "0" ? 10 : k}`, group: "Collaborate" as const, scope: "board" as const,
    keys: [k], repeat: false as const, listed: false as const, shownAs: "engage.pinItem",
  })),
] as const satisfies readonly KeyBinding[];

export const KEYMAP = [
  ...TOOLS, ...EDIT, ...ARRANGE, ...TEXT, ...VIEW, ...FILE, ...COLLAB, ...POINTER, ...TOUCH, ...LOCAL,
  ...R3_MULTI_SELECT, ...R3_CONNECT, ...R3_THEME, ...R3_AUTO_ALIGN, ...R3_GIF,
  ...R3_FLOW, ...R3_FAST_BUILD, ...R3_TEXT_COMMANDS, ...R3_ARROW_ADD, ...R3_TUTORIAL, ...ENGAGE_PIN,
] as const;
type Entry = (typeof KEYMAP)[number];
export type ActionId = Entry["id"];
/** Entries a React component must register. */
export type UiActionId = Extract<Entry, { host: "ui" }>["id"];
/** Entries the engine must handle: dispatched, not ui-hosted. */
export type EngineActionId = Exclude<Exclude<Entry, { dispatch: false }>, { host: "ui" }>["id"];

// ---------------------------------------------------------------------------
// Chords
// ---------------------------------------------------------------------------

export interface Chord {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

const MODS = ["mod", "ctrl", "meta", "alt", "shift"] as const;
type Mod = (typeof MODS)[number];

/** token -> [KeyboardEvent.key for key mode (undefined: compare the char), KeyboardEvent.code] */
const NAMED: Record<string, [string, string]> = {
  enter: ["Enter", "Enter"],
  escape: ["Escape", "Escape"],
  backspace: ["Backspace", "Backspace"],
  delete: ["Delete", "Delete"],
  tab: ["Tab", "Tab"],
  space: [" ", "Space"],
  left: ["ArrowLeft", "ArrowLeft"],
  right: ["ArrowRight", "ArrowRight"],
  up: ["ArrowUp", "ArrowUp"],
  down: ["ArrowDown", "ArrowDown"],
  pageup: ["PageUp", "PageUp"],
  pagedown: ["PageDown", "PageDown"],
  contextmenu: ["ContextMenu", "ContextMenu"],
};
for (let i = 1; i <= 12; i++) NAMED[`f${i}`] = [`F${i}`, `F${i}`];

/** symbol token -> [typed char, physical code] */
const SYMBOLS: Record<string, [string, string]> = {
  "[": ["[", "BracketLeft"],
  "]": ["]", "BracketRight"],
  "=": ["=", "Equal"],
  "-": ["-", "Minus"],
  "/": ["/", "Slash"],
  "?": ["?", "Slash"],
  "#": ["#", "Digit3"],
  plus: ["+", "Equal"],
};

function isKeyToken(t: string): boolean {
  return /^[a-z0-9]$/.test(t) || t in NAMED || t in SYMBOLS;
}

/** Parses "mod+shift+z". Throws on bad grammar (tests check every chord). */
export function parseChord(chord: string): Chord {
  // "+" never appears as a key token (it is spelled "plus"), so a plain split works.
  const parts = chord.split("+");
  const key = parts.pop() ?? "";
  if (!isKeyToken(key)) throw new Error(`Bad key in chord "${chord}"`);
  const out: Chord = { mod: false, ctrl: false, meta: false, alt: false, shift: false, key };
  let last = -1;
  for (const p of parts) {
    const i = MODS.indexOf(p as Mod);
    if (i < 0) throw new Error(`Bad modifier "${p}" in chord "${chord}"`);
    if (i <= last) throw new Error(`Modifiers out of order in chord "${chord}"`);
    last = i;
    out[p as Mod] = true;
  }
  return out;
}

export function chordsOf(b: KeyBinding, p: KeyPlatform): readonly string[] {
  return (p === "mac" && b.mac) || b.keys || [];
}

export function allChordsOf(b: KeyBinding, p: KeyPlatform): readonly string[] {
  return [...chordsOf(b, p), ...(b.aliases ?? [])];
}

export function scopesOf(b: KeyBinding): readonly KeyScope[] {
  return typeof b.scope === "string" ? [b.scope] : b.scope;
}

const BY_ID = new Map<string, KeyBinding>(KEYMAP.map((b) => [b.id, b]));
export function getBinding(id: ActionId): KeyBinding {
  return BY_ID.get(id)!;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const MAC_MOD: Record<Mod, string> = { mod: "⌘", meta: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
const OTHER_MOD: Record<Mod, string> = { mod: "Ctrl", meta: "Win", ctrl: "Ctrl", alt: "Alt", shift: "Shift" };
const KEY_NAMES: Record<string, [string, string]> = {
  backspace: ["⌫", "Backspace"],
  delete: ["⌦", "Del"],
  escape: ["Esc", "Esc"],
  enter: ["Enter", "Enter"],
  space: ["Space", "Space"],
  tab: ["Tab", "Tab"],
  left: ["←", "←"],
  right: ["→", "→"],
  up: ["↑", "↑"],
  down: ["↓", "↓"],
  pageup: ["PgUp", "PgUp"],
  pagedown: ["PgDn", "PgDn"],
  plus: ["+", "+"],
  contextmenu: ["Menu", "Menu"],
};

function keyName(token: string, p: KeyPlatform): string {
  const n = KEY_NAMES[token];
  if (n) return p === "mac" ? n[0] : n[1];
  if (/^f\d+$/.test(token)) return token.toUpperCase();
  return token.toUpperCase();
}

/** Pieces for <kbd>: ["⌘","⇧","Z"] on Mac, ["Ctrl","Shift","Z"] elsewhere. */
export function chordParts(chord: string, p: KeyPlatform): string[] {
  const c = parseChord(chord);
  const names = p === "mac" ? MAC_MOD : OTHER_MOD;
  const out: string[] = [];
  for (const m of MODS) if (c[m]) out.push(names[m]);
  out.push(keyName(c.key, p));
  return out;
}

/** "⌘⇧Z" on Mac, "Ctrl+Shift+Z" elsewhere. */
export function formatChord(chord: string, p: KeyPlatform): string {
  return chordParts(chord, p).join(p === "mac" ? "" : "+");
}

/** "Shift + drag", "⌘ + wheel". Gestures may start with "mod+" or "space+". */
export function formatGesture(b: KeyBinding, p: KeyPlatform): string {
  let g = b.gesture ?? "";
  const pre: string[] = [];
  const m = /^(mod|space)\+(.*)$/.exec(g);
  if (m) {
    pre.push(m[1] === "mod" ? (p === "mac" ? "⌘" : "Ctrl") : "Space");
    g = m[2]!;
  }
  if (b.pointerMod) {
    const pm: PointerModKey = POINTER_MODS[b.pointerMod];
    const mod: Mod = pm === "toggle" ? "mod" : pm;
    pre.unshift(p === "mac" ? MAC_MOD[mod] : OTHER_MOD[mod]);
  }
  return [...pre, g].join(" + ");
}

/** First shown chord of an action, formatted. */
export function shortcutFor(id: ActionId, p: KeyPlatform): string | undefined {
  const c = chordsOf(getBinding(id), p)[0];
  return c ? formatChord(c, p) : undefined;
}

const ARIA_KEYS: Record<string, string> = {
  enter: "Enter", escape: "Escape", backspace: "Backspace", delete: "Delete", tab: "Tab", space: "Space",
  left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", pageup: "PageUp", pagedown: "PageDown",
  plus: "Plus", contextmenu: "ContextMenu",
};

/** aria-keyshortcuts value: "Meta+Shift+Z" on Mac, "Control+Shift+Z" elsewhere. */
export function ariaKeyshortcuts(chord: string, p: KeyPlatform): string {
  const c = parseChord(chord);
  const out: string[] = [];
  if (c.mod) out.push(p === "mac" ? "Meta" : "Control");
  if (c.ctrl) out.push("Control");
  if (c.meta) out.push("Meta");
  if (c.alt) out.push("Alt");
  if (c.shift) out.push("Shift");
  const k = ARIA_KEYS[c.key] ?? (/^f\d+$/.test(c.key) ? c.key.toUpperCase() : c.key.length === 1 && /[a-z]/.test(c.key) ? c.key.toUpperCase() : (SYMBOLS[c.key]?.[0] ?? c.key));
  out.push(k);
  return out.join("+");
}

export function detectPlatform(nav?: { platform?: string; userAgent?: string }): KeyPlatform {
  const s = nav ? nav.platform || nav.userAgent || "" : "";
  return /Mac|iPhone|iPad/.test(s) ? "mac" : "other";
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/** Minimal event shape so schema needs no DOM types at call sites (KeyboardEvent satisfies it). */
export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** KeyboardEvent.getModifierState: AltGr presses are never shortcuts. */
  getModifierState?(key: string): boolean;
}

function codeOf(token: string): string {
  if (/^[a-z]$/.test(token)) return `Key${token.toUpperCase()}`;
  if (/^[0-9]$/.test(token)) return `Digit${token}`;
  return NAMED[token]?.[1] ?? SYMBOLS[token]?.[1] ?? "";
}

function isSymbol(token: string): boolean {
  return token in SYMBOLS;
}

function defaultMatch(c: Chord): "key" | "code" {
  if (c.alt) return "code";
  // Shift changes the typed symbol ("[" becomes "{"), so a shifted symbol is a physical key.
  if (c.shift && isSymbol(c.key)) return "code";
  if (c.shift && /^[0-9]$/.test(c.key)) return "code";
  return "key";
}

/** Match mode of a chord: shift + symbol is always by physical key, whatever `match` says. */
function modeOf(c: Chord, match?: "key" | "code"): "key" | "code" {
  if (c.shift && isSymbol(c.key)) return "code";
  return match ?? defaultMatch(c);
}

export interface MatchOptions {
  /** Mac only: "mod" is Cmd alone, so Ctrl keeps its native meaning (text editing: Ctrl+B, Ctrl+A...). */
  cmdOnly?: boolean;
}

/**
 * The character was typed with AltGr (German "[" is AltGr+8, French "#" AltGr+3) or, on Mac,
 * with Option (UK "#" is Option+3). Those modifiers are how the symbol is typed, not a chord.
 */
function typedWithAltGr(e: KeyEventLike, p: KeyPlatform): boolean {
  if (e.metaKey) return false;
  return p === "mac" ? e.altKey && !e.ctrlKey : !!e.getModifierState?.("AltGraph");
}

/** True when the event is exactly this chord on this platform. */
export function matchChord(e: KeyEventLike, chord: string, p: KeyPlatform, match?: "key" | "code", opts: MatchOptions = {}): boolean {
  const c = parseChord(chord);
  let mode = modeOf(c, match);
  // A plain symbol chord ("[", "#", "/") matches the typed character, however it was typed.
  if (mode === "key" && isSymbol(c.key) && !c.mod && !c.ctrl && !c.meta && !c.alt && typedWithAltGr(e, p)) {
    return e.key === SYMBOLS[c.key]![0];
  }
  if (e.getModifierState?.("AltGraph")) return false;
  // Non-Latin layouts (Cyrillic, Greek...): fall back to the physical key.
  if (mode === "key" && e.key.length === 1 && e.key.codePointAt(0)! > 127) mode = "code";
  // Modifiers: exact set.
  if (c.mod) {
    if (p === "mac") {
      if (opts.cmdOnly ? !e.metaKey || (e.ctrlKey && !c.ctrl) : !(e.metaKey || e.ctrlKey)) return false;
    } else {
      if (!e.ctrlKey || (e.metaKey && !c.meta)) return false;
    }
  } else {
    if (e.ctrlKey !== c.ctrl) return false;
    if (e.metaKey !== c.meta) return false;
  }
  if (e.altKey !== c.alt) return false;
  // "?" or "+" by key: Shift is how the symbol is typed. A chord that names Shift matches by code.
  const ignoreShift = mode === "key" && isSymbol(c.key) && !c.shift;
  if (!ignoreShift && e.shiftKey !== c.shift) return false;
  if (mode === "code") return e.code === codeOf(c.key);
  if (c.key === "space") return e.code === "Space";
  const named = NAMED[c.key];
  if (named) return e.key === named[0];
  const ch = SYMBOLS[c.key]?.[0] ?? c.key;
  return e.key.toLowerCase() === ch;
}

const CODE_TO_TOKEN: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", Slash: "/", Space: "space",
};

const MODIFIER_KEYS = ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "OS", "Fn", "Hyper", "Super"];
/** True for a press of a modifier key on its own (Shift, Ctrl, Alt, Cmd...). */
export function isLoneModifier(e: Pick<KeyEventLike, "key">): boolean {
  return MODIFIER_KEYS.includes(e.key);
}

/** Normalized chord of an event (press-a-key mode); null for a lone modifier. */
export function eventChord(e: KeyEventLike, p: KeyPlatform): string | null {
  if (isLoneModifier(e)) return null;
  let key: string | null = null;
  let typed = false; // key came from the typed character
  const named = Object.entries(NAMED).find(([, v]) => v[0] === e.key || (v[1] === "Space" && e.code === "Space"));
  if (named) key = named[0];
  else if (e.key.length === 1) {
    const k = e.key.toLowerCase();
    if (/^[a-z0-9]$/.test(k)) key = k;
    else if (k === "+") key = "plus";
    else if (isSymbol(k)) key = k;
    typed = key !== null;
  }
  if (!key) {
    const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
    if (m) key = (m[1] ?? m[2]!).toLowerCase();
    else key = CODE_TO_TOKEN[e.code] ?? null;
  }
  if (!key) return null;
  // A symbol typed with AltGr or Mac Option is the symbol alone (see typedWithAltGr).
  if (typed && isSymbol(key) && typedWithAltGr(e, p)) return key;
  const mods: string[] = [];
  if (p === "mac") {
    if (e.metaKey || e.ctrlKey) mods.push("mod");
  } else {
    if (e.ctrlKey) mods.push("mod");
    if (e.metaKey) mods.push("meta");
  }
  if (e.altKey) mods.push("alt");
  // Shift is part of typing a symbol like "?" or "+": leave it out there.
  if (e.shiftKey && !(typed && isSymbol(key))) mods.push("shift");
  // Shift+digit is matched by physical key: name the digit, not the typed symbol.
  if (e.shiftKey && !typed && /^Digit/.test(e.code)) key = e.code.slice(5);
  return [...mods, key].join("+");
}

function normalizeChord(b: KeyBinding, chord: string, p: KeyPlatform): string {
  const c = parseChord(chord);
  // On Mac, mod also fires from Ctrl: ctrl+z and mod+z are the same press.
  if (p === "mac" && c.ctrl && !c.meta) {
    c.ctrl = false;
    c.mod = true;
  }
  const mode = modeOf(c, b.match);
  // By code, Shift + "/" or "=" types "?" or "+": name it like the key-mode chord for that press.
  const typed = mode === "code" && c.shift
    ? ({ "/": "?", "?": "?", "=": "plus", plus: "plus", "#": "#" } as Record<string, string>)[c.key]
    : undefined;
  if (typed) return [...MODS.filter((m) => c[m] && m !== "shift"), typed].join("+");
  const dropShift = mode === "key" && isSymbol(c.key) && !c.shift;
  const mods = MODS.filter((m) => c[m] && !(m === "shift" && dropShift));
  // Compare by key token, whatever the match mode: "mod+g" by key and by code is one press.
  // By code, a symbol is its physical key ("?" by code is the "/" key, shift as written).
  // By key, symbols stay apart: "?" and "/" (or "+" and "=") are different presses.
  const key = mode === "code" ? ({ plus: "=", "?": "/", "#": "3" } as Record<string, string>)[c.key] ?? c.key : c.key;
  return [...mods, key].join("+");
}

/** Pairs of dispatched entries that share a live chord: [idA, idB, chord]. */
export function chordConflicts(
  map: readonly KeyBinding[] = KEYMAP,
  platforms: readonly KeyPlatform[] = ["mac", "other"],
): Array<[string, string, string]> {
  const out: Array<[string, string, string]> = [];
  const live = map.filter((b) => b.dispatch !== false);
  for (const p of platforms) {
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i]!, b = live[j]!;
        const sa = scopesOf(a), sb = scopesOf(b);
        const overlap = sa.includes("app") || sb.includes("app") || sa.some((s) => sb.includes(s));
        if (!overlap) continue;
        const nb = new Set(allChordsOf(b, p).map((c) => normalizeChord(b, c, p)));
        for (const c of allChordsOf(a, p)) {
          if (nb.has(normalizeChord(a, c, p))) {
            if (!out.some((x) => x[0] === a.id && x[1] === b.id && x[2] === c)) out.push([a.id, b.id, c]);
          }
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Listing and search
// ---------------------------------------------------------------------------

export interface ShortcutRow {
  id: string;
  label: string;
  group: KeyGroup;
  keys: string[];
  gesture?: string;
  when?: string;
  mcpTool?: string;
}

function rowOf(b: KeyBinding, p: KeyPlatform): ShortcutRow {
  const row: ShortcutRow = { id: b.id, label: b.label, group: b.group, keys: chordsOf(b, p).map((c) => formatChord(c, p)) };
  if (b.gesture) row.gesture = formatGesture(b, p);
  if (b.when) row.when = b.when;
  if (b.mcpTool) row.mcpTool = b.mcpTool;
  return row;
}

/** Every listed entry, in group order, keys formatted for the platform. */
export function listShortcuts(p: KeyPlatform, map: readonly KeyBinding[] = KEYMAP): ShortcutRow[] {
  const listed = map.filter((b) => b.listed !== false);
  const groups: readonly string[] = KEY_GROUPS;
  const rank = (g: string) => {
    const i = groups.indexOf(g);
    return i < 0 ? groups.length : i;
  };
  return listed
    .map((b, i) => ({ b, i }))
    .sort((x, y) => rank(x.b.group) - rank(y.b.group) || x.i - y.i)
    .map(({ b }) => rowOf(b, p));
}

const MOD_WORDS: Record<Mod, string> = {
  mod: "cmd command ctrl control ⌘",
  ctrl: "ctrl control ⌃",
  meta: "cmd command win windows meta ⌘",
  alt: "alt option opt ⌥",
  shift: "shift ⇧",
};

function haystack(b: KeyBinding): string {
  const parts: string[] = [b.label, b.group, b.when ?? "", ...(b.tags ?? []), b.gesture ?? ""];
  for (const p of ["mac", "other"] as const) {
    for (const c of allChordsOf(b, p)) {
      parts.push(formatChord(c, p), c);
      const pc = parseChord(c);
      for (const m of MODS) if (pc[m]) parts.push(MOD_WORDS[m]);
      parts.push(keyName(pc.key, "other"), keyName(pc.key, "mac"));
    }
    if (b.gesture) parts.push(formatGesture(b, p));
  }
  if (b.pointerMod) {
    const pm: PointerModKey = POINTER_MODS[b.pointerMod];
    parts.push(MOD_WORDS[pm === "toggle" ? "mod" : pm]);
  }
  return parts.join(" ").toLowerCase();
}

/** Case-insensitive search; every term must match. Empty query lists everything. */
export function searchKeymap(
  query: string,
  p: KeyPlatform,
  opts: { group?: KeyGroup } = {},
  map: readonly KeyBinding[] = KEYMAP,
): ShortcutRow[] {
  // Split "⌘G" into glyph + letter so it matches like "cmd g".
  const terms = query
    .toLowerCase()
    .replace(/([⌘⌃⌥⇧])/g, " $1 ")
    .split(/[\s+]+/)
    .filter(Boolean);
  const pool = map.filter((b) => b.listed !== false && (!opts.group || b.group === opts.group));
  const hits = terms.length ? pool.filter((b) => {
    const h = haystack(b);
    return terms.every((t) => h.includes(t));
  }) : pool;
  return listShortcuts(p, hits);
}

// ---------------------------------------------------------------------------
// Overrides (owner: plan 01b). Per-device custom keys; see docs/plans/r3/01b-shortcut-rebinding.md.
// ---------------------------------------------------------------------------

/** id -> chords. [] = unbound on purpose. Missing = default. */
export type KeyOverrideMap = Readonly<Record<string, readonly string[]>>;
export const KEY_OVERRIDES_VERSION = 1;
export const MAX_OVERRIDE_CHORDS = 4;
/** Esc must always get you out; Enter and Tab keep their text meaning. */
export const REBIND_LOCKED: ReadonlySet<string> = new Set([
  "edit.escape", "text.finish", "present.stop",
  // Plain Enter and Tab stay text keys (plan 01b): these keep them.
  "text.finishFrameName", "text.nextSticky", "text.prevSticky",
]);
/**
 * Combos the browser or OS keeps for itself (tabs, windows, screenshots, input source,
 * DevTools). Policy: a custom key can never be one of these; an action whose default
 * key is one (Copy as image Ctrl+Shift+C, Copy style Cmd+Option+C) keeps that default.
 */
export const RESERVED_CHORDS: readonly string[] = [
  "mod+w", "mod+shift+w", "mod+t", "mod+shift+t", "mod+n", "mod+shift+n", "mod+q", "mod+shift+q",
  "mod+r", "mod+shift+r", "mod+l", "mod+h", "mod+m", "mod+c", "mod+x", "mod+v",
  "mod+space", "mod+pageup", "mod+pagedown", "mod+shift+3", "mod+shift+4", "mod+shift+5",
  "mod+shift+i", "mod+shift+j", "mod+shift+c", "mod+alt+i", "mod+alt+j", "mod+alt+c",
  "f5", "f11", "f12", "alt+f4",
];

/** Dispatched, listed, has keys, and not locked (REBIND_LOCKED). */
export function canRebind(b: KeyBinding): boolean {
  return b.dispatch !== false && b.listed !== false && !!b.keys?.length && !REBIND_LOCKED.has(b.id);
}

export type ChordRefusal = "locked" | "bad-chord" | "kept-key" | "reserved" | "needs-mod" | "text-key";

const TEXT_NAV_KEYS = ["left", "right", "up", "down", "backspace", "delete"];

function canonical(chord: string): string | null {
  try {
    const c = parseChord(chord);
    return [...MODS.filter((m) => c[m]), c.key].join("+");
  } catch {
    return null;
  }
}

/**
 * Why `chord` can't be this action's key, or null when it can. With a platform, also
 * refuses combos that platform needs for typing (Ctrl+Alt is AltGr outside Mac).
 */
export function checkOverrideChord(b: KeyBinding, chord: string, p?: KeyPlatform): ChordRefusal | null {
  if (!canRebind(b)) return "locked";
  const norm = canonical(chord);
  if (!norm) return "bad-chord";
  const c = parseChord(norm);
  if (c.key === "escape" || c.key === "tab" || norm === "enter" || norm === "space") return "kept-key";
  if (c.ctrl || c.meta) return "reserved";
  if (RESERVED_CHORDS.includes(norm)) {
    // The action's own default key stays allowed (see RESERVED_CHORDS).
    const defaults = p ? allChordsOf(b, p) : [...(b.keys ?? []), ...(b.mac ?? []), ...(b.aliases ?? [])];
    if (!defaults.some((d) => canonical(d) === norm)) return "reserved";
  }
  const scopes = scopesOf(b);
  if (scopes.includes("app") || scopes.includes("text")) {
    if (!c.mod) return "needs-mod";
    // Word and line moves and deletes while typing (Ctrl/Cmd + arrows, Backspace, Delete).
    if (TEXT_NAV_KEYS.includes(c.key)) return "text-key";
    // Ctrl+Alt+letter types characters on many non-Mac layouts. A default chord stays allowed.
    if (p && p !== "mac" && c.alt && /^[a-z]$/.test(c.key) && !allChordsOf(b, p).includes(norm)) return "text-key";
  }
  return null;
}

export interface DroppedOverride {
  id: string;
  chord?: string;
  reason: ChordRefusal | "unknown-id" | "bad-shape";
}

/** Clean untrusted override data (localStorage). Never throws. */
export function sanitizeOverrides(
  raw: unknown,
  map: readonly KeyBinding[] = KEYMAP,
  p?: KeyPlatform,
): { overrides: KeyOverrideMap; dropped: DroppedOverride[] } {
  const overrides: Record<string, readonly string[]> = {};
  const dropped: DroppedOverride[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { overrides, dropped };
  const byId = new Map(map.map((b) => [b.id, b]));
  for (const id of Object.keys(raw)) {
    const b = byId.get(id);
    if (!b || !Object.prototype.hasOwnProperty.call(raw, id)) {
      dropped.push({ id, reason: "unknown-id" });
      continue;
    }
    const v = (raw as Record<string, unknown>)[id];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
      dropped.push({ id, reason: "bad-shape" });
      continue;
    }
    if (!canRebind(b)) {
      dropped.push({ id, reason: "locked" });
      continue;
    }
    if (v.length === 0) {
      overrides[id] = [];
      continue;
    }
    const ok: string[] = [];
    for (const chord of v as string[]) {
      const why = checkOverrideChord(b, chord, p);
      if (why) {
        dropped.push({ id, chord, reason: why });
        continue;
      }
      const n = canonical(chord)!;
      if (!ok.includes(n) && ok.length < MAX_OVERRIDE_CHORDS) ok.push(n);
    }
    if (ok.length) overrides[id] = ok;
  }
  return { overrides, dropped };
}

/** The registry with overrides applied (overridden entries copied, others by identity). */
export function applyOverrides(o: KeyOverrideMap, map: readonly KeyBinding[] = KEYMAP): readonly KeyBinding[] {
  return map.map((b) => {
    const keys = Object.prototype.hasOwnProperty.call(o, b.id) ? o[b.id] : undefined;
    if (!keys) return b;
    const defaults = new Set([...(b.keys ?? []), ...(b.mac ?? [])]);
    const keepMatch = keys.length > 0 && keys.every((k) => defaults.has(k));
    return { ...b, keys, mac: undefined, aliases: undefined, match: keepMatch ? b.match : undefined };
  });
}

/** Clashes in the merged map on one platform. */
export function overrideConflicts(o: KeyOverrideMap, p: KeyPlatform, map: readonly KeyBinding[] = KEYMAP): Array<[string, string, string]> {
  return chordConflicts(applyOverrides(o, map), [p]);
}

export interface ChordClash {
  id: string;
  label: string;
  chord: string;
  canReplace: boolean;
}

/** Actions that would clash if `id` got `chord`. */
export function conflictsFor(
  id: string,
  chord: string,
  o: KeyOverrideMap,
  p: KeyPlatform,
  map: readonly KeyBinding[] = KEYMAP,
): ChordClash[] {
  const merged = applyOverrides({ ...o, [id]: [chord] }, map);
  const byId = new Map(merged.map((b) => [b.id, b]));
  const out: ChordClash[] = [];
  for (const [a, b, c] of chordConflicts(merged, [p])) {
    if (a !== id && b !== id) continue;
    const other = byId.get(a === id ? b : a)!;
    if (out.some((x) => x.id === other.id)) continue;
    const orig = map.find((x) => x.id === other.id)!;
    out.push({ id: other.id, label: other.label, chord: c, canReplace: canRebind(orig) });
  }
  // Keys a component handles itself (dispatch: false, e.g. Ctrl+Enter in the shapes panel)
  // aren't dispatched, so chordConflicts skips them; a custom key there would take them over.
  const self = byId.get(id);
  const orig = map.find((x) => x.id === id);
  if (self && orig && !allChordsOf(orig, p).some((d) => sameChord(orig, d, chord, p))) {
    const target = normalizeChord(self, chord, p);
    const ss = scopesOf(self);
    for (const x of map) {
      if (x.dispatch !== false || !x.keys?.length || x.id === id || out.some((o) => o.id === x.id || byId.get(o.id)?.shownAs === x.id)) continue;
      const sx = scopesOf(x);
      if (!(ss.includes("app") || sx.includes("app") || ss.some((s) => sx.includes(s)))) continue;
      if (allChordsOf(x, p).some((c) => normalizeChord(x, c, p) === target)) out.push({ id: x.id, label: x.label, chord, canReplace: false });
    }
  }
  return out;
}

/** True when two chords of an entry are the same press (compared normalized, not as text). */
export function sameChord(b: KeyBinding, a: string, c: string, p: KeyPlatform): boolean {
  try {
    return normalizeChord(b, a, p) === normalizeChord(b, c, p);
  } catch {
    return false;
  }
}

/** Shown chords of an (effective) entry without `chord`, compared normalized. For Replace. */
export function withChordRemoved(b: KeyBinding, chord: string, p: KeyPlatform): string[] {
  const target = normalizeChord(b, chord, p);
  return chordsOf(b, p).filter((c) => normalizeChord(b, c, p) !== target);
}
