/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { openEditor } from "./open/Editor";
import { makeUiRegistry, type KindEditorUI } from "./types";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  openEditor,
  // choiceEditor,
];
for (const k of KINDS) editorKinds.register(k);
