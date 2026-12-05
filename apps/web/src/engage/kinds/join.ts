/**
 * Participant UI per kind (join page and participant panel).
 * Must not import canvas.ts, editor.ts or anything under src/app/.
 * Each plan (02 to 11) adds one import and one entry below.
 */
import { matrixJoin } from "./matrix/Participant";
import { openJoin } from "./open/Participant";
import { rankingJoin } from "./ranking/Participant";
import { scaleJoin } from "./scale/Participant";
import { makeUiRegistry, type KindJoinUI } from "./types";
import { choiceJoin } from "./choice/Participant";
import { wordcloudJoin } from "./wordcloud/Participant";
import { pointsJoin } from "./points/Participant";
import { qaJoin } from "./qa/Join";
import { pinJoin } from "./pin/Participant";
import { leaderboardJoin, quizJoin } from "./quiz/Participant";

export const joinKinds = makeUiRegistry<KindJoinUI>();

const KINDS: KindJoinUI[] = [
  openJoin,
  choiceJoin,
  wordcloudJoin,
  rankingJoin,
  pointsJoin,
  matrixJoin,
  scaleJoin,
  qaJoin,
  pinJoin,
  quizJoin,
  leaderboardJoin,
];
for (const k of KINDS) joinKinds.register(k);
