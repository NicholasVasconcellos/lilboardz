/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { rankingCard } from "./ranking/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { choiceCard } from "./choice/card";
import { pointsCard } from "./points/card";
import { qaCard } from "./qa/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  choiceCard,
  rankingCard,
  pointsCard,
  qaCard,
];
for (const k of KINDS) canvasKinds.register(k);
