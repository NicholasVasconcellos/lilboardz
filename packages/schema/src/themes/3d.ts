import type { BoardTheme } from "../theme";
import { classic } from "./classic";

/**
 * 3D — STUB. Owned by the "Build 3D rendered theme" thread: replace the spread with real tokens.
 * Spec: /mnt/project-files/themes/theme-specs.md (section "3D").
 */
export const rendered3d: BoardTheme = {
  ...classic,
  id: "3d",
  name: "3D",
  description: "Lit, beveled objects with depth and soft shadows.",
  mode: "light",
};
