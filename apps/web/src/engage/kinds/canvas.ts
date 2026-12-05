/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { pinCard } from "./pin/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  // choiceCard,
  pinCard,
];
for (const k of KINDS) canvasKinds.register(k);
