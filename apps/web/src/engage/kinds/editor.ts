/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { scaleEditor } from "./scale/Editor";
import { makeUiRegistry, type KindEditorUI } from "./types";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  // choiceEditor,
  scaleEditor,
];
for (const k of KINDS) editorKinds.register(k);
