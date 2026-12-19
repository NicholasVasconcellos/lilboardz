/** Sandbox constants shared by the tutorial board and its tests. */
import { normalizeLayout, TOOLBAR_ITEMS } from "../prefs/toolbarLayout";

/** Default toolbar without comments (no session on the practice board). Never read from or written to `ob:toolbar`. */
export const SANDBOX_LAYOUT = normalizeLayout({ order: [...TOOLBAR_ITEMS], hidden: ["comment"] });
