/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { matrixEditor } from "./matrix/Editor";
import { openEditor } from "./open/Editor";
import { rankingEditor } from "./ranking/Editor";
import { scaleEditor } from "./scale/Editor";
import { makeUiRegistry, type KindEditorUI } from "./types";
import { choiceEditor } from "./choice/Editor";
import { wordcloudEditor } from "./wordcloud/Editor";
import { pointsEditor } from "./points/Editor";
import { qaEditor } from "./qa/Editor";
import { pinEditor } from "./pin/Editor";
import { leaderboardEditor, quizEditor } from "./quiz/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  openEditor,
  choiceEditor,
  wordcloudEditor,
  rankingEditor,
  pointsEditor,
  matrixEditor,
  scaleEditor,
  qaEditor,
  pinEditor,
  quizEditor,
  leaderboardEditor,
];
for (const k of KINDS) editorKinds.register(k);
