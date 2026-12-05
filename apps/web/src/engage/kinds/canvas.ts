/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { scaleCard } from "./scale/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  scaleCard,
];
for (const k of KINDS) canvasKinds.register(k);
