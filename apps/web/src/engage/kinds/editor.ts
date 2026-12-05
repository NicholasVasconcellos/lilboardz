/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { matrixEditor } from "./matrix/Editor";
import { rankingEditor } from "./ranking/Editor";
import { makeUiRegistry, type KindEditorUI } from "./types";
import { choiceEditor } from "./choice/Editor";
import { pointsEditor } from "./points/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  choiceEditor,
  rankingEditor,
  pointsEditor,
  matrixEditor,
];
for (const k of KINDS) editorKinds.register(k);
