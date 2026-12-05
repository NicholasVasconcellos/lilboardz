/** Caps and layout constants for text commands. All sizes in page px. */

/** Longest command line. */
export const MAX_LINE = 2000;
/** Most shapes / links one command may create. */
export const MAX_PLAN_SHAPES = 200;
export const MAX_PLAN_LINKS = 200;
/** Most lanes / columns. */
export const MAX_LANES = 20;
/** Gap between chained shapes; same as the web app's QUICK_GAP (editor.ts). */
export const GAP = 80;
/** Sticky note side. */
export const STICKY = 200;
/** Padding inside a frame (sides and bottom). */
export const PAD = 24;
/** Space under a frame's top edge, so child frame titles have room. */
export const HEAD = 48;
/** Gap between stacked frames, so each title stays readable. */
export const ROW_GUTTER = 32;
/** Longest frame name (schema FrameProps.name). */
export const NAME_MAX = 200;
/** Longest other text. */
export const TEXT_MAX = 2000;
