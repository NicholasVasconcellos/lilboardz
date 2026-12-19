/**
 * Every kind's participant UI registered at once (tests, and code that needs all of them).
 * The join page and participant panel load kinds on first use instead (`lazyJoin.ts`).
 * Must not import canvas.ts, editor.ts or anything under src/app/.
 * Each plan (02 to 11) adds one import and one entry below, and one loader in lazyJoin.ts.
 */
import { matrixJoin } from "./matrix/Participant";
import { openJoin } from "./open/Participant";
import { rankingJoin } from "./ranking/Participant";
import { scaleJoin } from "./scale/Participant";
import type { KindJoinUI } from "./types";
import { joinKinds } from "./joinRegistry";
import { choiceJoin } from "./choice/Participant";
import { wordcloudJoin } from "./wordcloud/Participant";
import { pointsJoin } from "./points/Participant";
import { qaJoin } from "./qa/Join";
import { pinJoin } from "./pin/Participant";
import { leaderboardJoin, quizJoin } from "./quiz/Participant";

export { joinKinds };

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
for (const k of KINDS) if (!joinKinds.get(k.kind)) joinKinds.register(k);
