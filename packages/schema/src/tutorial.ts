/**
 * Guided tutorial: lesson text (plan docs/plans/r3/11-guided-tutorial.md).
 *
 * Pure data. The web app joins each lesson with its behaviour
 * (apps/web/src/app/tutorial/lessons/), and the MCP `list_tutorials` tool lists it,
 * so agents can explain a control in the app's own words and link the right lesson.
 *
 * Keys name keymap actions (./keymap.ts), so a rebinding or a key change shows up here too.
 */
import { formatChord, shortcutFor, type ActionId, type KeyPlatform } from "./keymap";

/** R3 features that have an optional lesson. A lesson listed here only shows when its feature is on. */
export const TUTORIAL_FEATURES = [
  "multiSelect", "connectSelected", "themeHover", "autoAlign", "webEmbed", "fastBuild", "textCommands", "arrowAddShape", "flowPlay",
] as const;
export type TutorialFeature = (typeof TUTORIAL_FEATURES)[number];

/** One way to do a step by keyboard: a keymap action, a literal chord ("mod+z"), or a plain label ("Space + drag"). */
export interface LessonKeys {
  action?: ActionId;
  keys?: readonly string[];
  label?: string;
}
export interface LessonStepText {
  id: string;
  title: string;
  body: string;
  /** Replaces `body` on touch-only devices. */
  bodyTouch?: string;
  keys?: readonly LessonKeys[];
}
export interface LessonText {
  id: string;
  title: string;
  summary: string;
  group: "basics" | "more";
  requires?: TutorialFeature;
  steps: readonly LessonStepText[];
}

export const LESSON_ID_RE = /^[a-z0-9-]{1,40}$/;
export const TUTORIAL_PARAM = "tour";
/** Lesson picker id (not a lesson). */
export const TUTORIAL_MENU = "menu";
export const MAX_STEP_TITLE = 40;
export const MAX_STEP_BODY = 140;

/** App path that opens a lesson (or the picker with "menu"). */
export const tutorialPath = (id: string) => `/app/?${TUTORIAL_PARAM}=${encodeURIComponent(id)}`;

const a = (action: ActionId): LessonKeys => ({ action });
const k = (...keys: string[]): LessonKeys => ({ keys });
const l = (label: string): LessonKeys => ({ label });

const CORE: readonly LessonText[] = [
  {
    id: "move-around", title: "Move around", group: "basics",
    summary: "Pan, zoom and see the whole board.",
    steps: [
      { id: "pan", title: "Pan the board", body: "Hold Space and drag, or pick the Hand tool. On a trackpad, slide two fingers.", bodyTouch: "Drag with two fingers to move around.", keys: [l("Space + drag"), a("tool.hand")] },
      { id: "zoom", title: "Zoom in and out", body: "Hold Ctrl (⌘ on Mac) and scroll, pinch, or use the + and − buttons.", bodyTouch: "Pinch with two fingers to zoom.", keys: [a("view.zoomIn"), a("view.zoomOut")] },
      { id: "fit", title: "See everything", body: "Zoom to fit shows the whole board at once.", keys: [a("view.zoomFit")] },
    ],
  },
  {
    id: "place-shapes", title: "Place shapes", group: "basics",
    summary: "Add sticky notes and shapes, and write on them.",
    steps: [
      { id: "sticky-tool", title: "Pick the sticky note", body: "Click the sticky note tool in the toolbar.", bodyTouch: "Tap the sticky note tool in the toolbar.", keys: [a("tool.sticky")] },
      { id: "sticky-place", title: "Place it", body: "Click anywhere on the board.", bodyTouch: "Tap anywhere on the board." },
      { id: "type", title: "Write on it", body: "Type a few words, then click outside. Double-click a note to edit it again.", keys: [a("edit.editText"), a("text.finish")] },
      { id: "geo-tool", title: "Pick a shape", body: "Click the Shape tool and choose one from the row above it.", keys: [a("tool.rectangle"), a("tool.ellipse"), a("tool.diamond")] },
      { id: "geo-place", title: "Draw it", body: "Click on the board, or drag to set the size.", bodyTouch: "Tap the board, or drag to set the size." },
    ],
  },
  {
    id: "select-move-resize", title: "Select, move, resize", group: "basics",
    summary: "Pick a shape, drag it, resize it and delete it.",
    steps: [
      { id: "select", title: "Select a shape", body: "Click the rectangle.", bodyTouch: "Tap the rectangle.", keys: [a("tool.select")] },
      { id: "move", title: "Move it", body: "Drag it somewhere else. Arrow keys nudge it too.", keys: [l("Arrow keys")] },
      { id: "resize", title: "Resize it", body: "Drag a corner handle. Hold Shift to keep its proportions." },
      { id: "delete", title: "Delete and undo", body: "Press Delete, then undo to bring it back.", keys: [a("edit.delete"), a("edit.undo")] },
    ],
  },
  {
    id: "connect-arrows", title: "Connect with arrows", group: "basics",
    summary: "Join shapes with arrows that stay attached.",
    steps: [
      { id: "arrow-tool", title: "Pick the connector", body: "Click the connector tool in the toolbar.", keys: [a("tool.arrow")] },
      { id: "draw", title: "Join two shapes", body: "Drag from the first shape to the second." },
      { id: "stick", title: "Arrows stay attached", body: "Pick Select, then move a shape. The arrow follows it.", keys: [a("tool.select")] },
      { id: "quick", title: "Add the next shape fast", body: "Select a shape, then click a dot beside it. A new shape appears, already joined." },
    ],
  },
  {
    id: "select-group", title: "Select many and group", group: "basics",
    summary: "Select several things and keep them together.",
    steps: [
      { id: "marquee", title: "Select several", body: "Drag a box around all three notes, or Shift-click each one.", keys: [l("Shift + click"), a("edit.selectAll")] },
      { id: "group", title: "Group them", body: "Click Group in the bar above them, or press the shortcut.", keys: [a("arrange.group")] },
      { id: "move", title: "Move as one", body: "Drag any of them. They move together." },
      { id: "ungroup", title: "Ungroup", body: "Split them again with Ungroup.", keys: [a("arrange.ungroup")] },
    ],
  },
  {
    id: "style", title: "Style it", group: "basics",
    summary: "Change colors and shapes, and the look of the whole board.",
    steps: [
      { id: "select", title: "Select the shape", body: "Click it. A bar with its style appears next to it.", bodyTouch: "Tap it. A bar with its style appears next to it." },
      { id: "color", title: "Change the color", body: "Open the color button in that bar and pick a color." },
      { id: "turn-into", title: "Change the shape", body: "Open the shape button in that bar and choose another one." },
      { id: "theme", title: "Change the whole look", body: "Pick a theme for the board with the theme button at the top." },
    ],
  },
  {
    id: "frames-undo-help", title: "Frames, undo and help", group: "basics",
    summary: "Frame your work, undo anything and find every shortcut.",
    steps: [
      { id: "frame", title: "Add a frame", body: "Pick the Frame tool and drag around the notes.", keys: [a("tool.frame")] },
      { id: "undo", title: "Undo anything", body: "Undo the frame, then redo it.", keys: [a("edit.undo"), a("edit.redo")] },
      { id: "shortcuts", title: "All shortcuts in one place", body: "Open the list of keyboard shortcuts.", keys: [a("view.shortcuts")] },
      { id: "end", title: "That's it", body: "Find this tutorial again in the main menu, under Help." },
    ],
  },
];

const MORE: readonly LessonText[] = [
  {
    id: "multi-select", title: "Pick exactly what you want", group: "more", requires: "multiSelect",
    summary: "Add and drop shapes from a selection one click at a time.",
    steps: [
      { id: "pick", title: "Pick three notes", body: "Click one note, then Ctrl-click (⌘-click on Mac) or Shift-click two more.", keys: [l("Ctrl/⌘ + click"), l("Shift + click")] },
      { id: "drop", title: "Drop one", body: "Ctrl-click (⌘-click) one of them again to take it out.", keys: [l("Ctrl/⌘ + click")] },
    ],
  },
  {
    id: "connect-selected", title: "Connect two shapes in one key", group: "more", requires: "connectSelected",
    summary: "Select shapes and join them with an arrow.",
    steps: [
      { id: "select", title: "Select both shapes", body: "Click the left shape first, then Shift-click the right one.", keys: [l("Shift + click")] },
      { id: "connect", title: "Connect them", body: "Press the key, or click Connect in the bar above them.", keys: [a("arrange.connect")] },
      { id: "order", title: "Order matters", body: "The shape you clicked first is where the arrow starts." },
    ],
  },
  {
    id: "themes-hover", title: "Themes that react", group: "more", requires: "themeHover",
    summary: "Themes change how shapes look, react and start out.",
    steps: [
      { id: "theme", title: "Pick a theme", body: "Open the theme button at the top and pick a different theme." },
      { id: "node", title: "Add the theme's shape", body: "Double-click an empty spot. The new shape follows the theme.", keys: [l("Double-click")] },
      { id: "hover", title: "Shapes react", body: "Move the pointer over a shape. Some themes make it lift or glow." },
    ],
  },
  {
    id: "tidy-layout", title: "Tidy and lay out", group: "more", requires: "autoAlign",
    summary: "Line up messy notes and lay out a flow in one key.",
    steps: [
      { id: "select", title: "Select everything", body: "Press the shortcut, or drag a box around all the notes.", keys: [a("edit.selectAll")] },
      { id: "tidy", title: "Tidy up", body: "Tidy lines everything up in a neat grid.", keys: [a("arrange.tidy")] },
      { id: "layout", title: "Lay out the flow", body: "Auto-layout puts the joined notes in order, left to right.", keys: [a("arrange.layout.right")] },
    ],
  },
  {
    id: "embeds", title: "Embed a web page", group: "more", requires: "webEmbed",
    summary: "Put videos, designs and web pages on the board.",
    steps: [
      { id: "paste", title: "Paste a link", body: "Copy a link (YouTube, Figma, Loom or any https page) and paste it on the board.", keys: [a("edit.paste")] },
      { id: "open", title: "Open it", body: "Select it and press Enter to play or use it. Esc closes it.", keys: [a("edit.editText"), a("edit.escape")] },
    ],
  },
  {
    id: "fast-build", title: "Build with the keyboard", group: "more", requires: "fastBuild",
    summary: "Grow a flow chart without touching the mouse.",
    steps: [
      { id: "select", title: "Select the start", body: "Click the Start shape.", keys: [a("tool.select")] },
      { id: "next", title: "Add the next shape", body: "Press Alt (⌥) + Right arrow. A joined shape appears and you can type.", keys: [a("build.next.right")] },
      { id: "repeat", title: "Keep going", body: "Type a word, then press Tab for one more.", keys: [k("tab")] },
      { id: "branch", title: "Make a branch", body: "Press Alt (⌥) + Shift + Down arrow to fork from this shape.", keys: [a("build.branch.down")] },
      { id: "end", title: "Finish", body: "Press Esc to stop building.", keys: [k("escape")] },
    ],
  },
  {
    id: "text-commands", title: "Type a command", group: "more", requires: "textCommands",
    summary: "Insert swimlanes, tables and more by typing.",
    steps: [
      { id: "open", title: "Open the command bar", body: "Press / on the board.", keys: [a("create.command")] },
      { id: "run", title: "Insert swimlanes", body: "Type swimlane, then names with commas (Plan, Do), then Enter." },
    ],
  },
  {
    id: "arrow-add-shape", title: "Grow from an arrow", group: "more", requires: "arrowAddShape",
    summary: "Add a shape at the loose end of an arrow.",
    steps: [
      { id: "select", title: "Select the arrow", body: "Click the arrow that ends in empty space.", bodyTouch: "Tap the arrow that ends in empty space." },
      { id: "add", title: "Add a shape at its end", body: "Click the + at its loose end, or the + button in the bar.", keys: [a("build.arrowAddShape")] },
    ],
  },
  {
    id: "flow-play", title: "Play a flow", group: "more", requires: "flowPlay",
    summary: "Watch a flow light up, step by step.",
    steps: [
      { id: "select", title: "Select the start", body: "Click the Start shape.", bodyTouch: "Tap the Start shape." },
      { id: "play", title: "Play it", body: "Press Shift + P, or click Play flow in the bar. With reduced motion, steps show without animation.", bodyTouch: "Tap Play flow in the bar. With reduced motion, steps show without animation.", keys: [a("flow.play")] },
      { id: "stop", title: "Pause or stop", body: "Space pauses, arrows step, Esc stops. It also stops at the end.", bodyTouch: "Tap Stop, or wait for the end.", keys: [a("flow.toggle"), a("flow.stop")] },
    ],
  },
];

/** Core lessons first (list order), then optional ones. */
export const LESSONS: readonly LessonText[] = [...CORE, ...MORE];

export function getLessonText(id: string): LessonText | undefined {
  return LESSONS.find((x) => x.id === id);
}

/** Key labels of a step for a platform: "Ctrl+G", "Space + drag". Unbound actions are left out. */
export function lessonKeyLabels(keys: readonly LessonKeys[] | undefined, p: KeyPlatform): string[] {
  const out: string[] = [];
  for (const key of keys ?? []) {
    if (key.action) {
      const s = shortcutFor(key.action, p);
      if (s) out.push(s);
    } else if (key.keys?.length) out.push(key.keys.map((c) => formatChord(c, p)).join(" / "));
    else if (key.label) out.push(key.label);
  }
  return out;
}
