/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindEditorUI } from "./types";
import { pinEditor } from "./pin/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  // choiceEditor,
  pinEditor,
];
for (const k of KINDS) editorKinds.register(k);
