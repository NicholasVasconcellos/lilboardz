/** Card drawers per kind (board canvas and SVG export). Each plan adds one import and one entry. */
import { rankingCard } from "./ranking/card";
import { scaleCard } from "./scale/card";
import { makeUiRegistry, type KindCanvasUI } from "./types";
import { choiceCard } from "./choice/card";
import { wordcloudCard } from "./wordcloud/card";
import { pointsCard } from "./points/card";
import { qaCard } from "./qa/card";

export const canvasKinds = makeUiRegistry<KindCanvasUI>();

const KINDS: KindCanvasUI[] = [
  choiceCard,
  wordcloudCard,
  rankingCard,
  pointsCard,
  scaleCard,
  qaCard,
];
for (const k of KINDS) canvasKinds.register(k);
