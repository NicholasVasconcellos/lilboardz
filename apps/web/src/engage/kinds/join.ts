/**
 * Participant UI per kind (join page and participant panel).
 * Must not import canvas.ts, editor.ts or anything under src/app/.
 * Each plan (02 to 11) adds one import and one entry below.
 */
import { matrixJoin } from "./matrix/Participant";
import { rankingJoin } from "./ranking/Participant";
import { makeUiRegistry, type KindJoinUI } from "./types";
import { choiceJoin } from "./choice/Participant";
import { pointsJoin } from "./points/Participant";

export const joinKinds = makeUiRegistry<KindJoinUI>();

const KINDS: KindJoinUI[] = [
  choiceJoin,
  rankingJoin,
  pointsJoin,
  matrixJoin,
];
for (const k of KINDS) joinKinds.register(k);
