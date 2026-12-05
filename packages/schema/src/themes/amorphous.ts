import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * Amorphous — STUB. Owned by the "Build amorphous artistic theme" thread: replace the spread with real tokens.
 * Spec: /mnt/project-files/themes/theme-specs.md (section "Amorphous").
 */
export const amorphous: BoardTheme = {
  ...classic,
  id: "amorphous",
  name: "Amorphous",
  description: "Organic blob shapes, painterly colors, hand-made edges.",
  mode: "light",
};
