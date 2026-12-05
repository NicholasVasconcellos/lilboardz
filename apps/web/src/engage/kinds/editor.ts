/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindEditorUI } from "./types";
import { choiceEditor } from "./choice/Editor";
import { pointsEditor } from "./points/Editor";
import { leaderboardEditor, quizEditor } from "./quiz/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  choiceEditor,
  pointsEditor,
  quizEditor,
  leaderboardEditor,
];
for (const k of KINDS) editorKinds.register(k);
