/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { choiceCard } from "./choice/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  choiceCard,
];
for (const k of KINDS) canvasKinds.register(k);
