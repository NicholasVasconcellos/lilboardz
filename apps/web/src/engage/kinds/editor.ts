/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { matrixEditor } from "./matrix/Editor";
import { makeUiRegistry, type KindEditorUI } from "./types";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  // choiceEditor,
  matrixEditor,
];
for (const k of KINDS) editorKinds.register(k);
