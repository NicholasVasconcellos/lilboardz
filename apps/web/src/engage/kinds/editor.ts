/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindEditorUI } from "./types";
import { wordcloudEditor } from "./wordcloud/Editor";
import { pointsEditor } from "./points/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  // choiceEditor,
  wordcloudEditor,
  pointsEditor,
];
for (const k of KINDS) editorKinds.register(k);
