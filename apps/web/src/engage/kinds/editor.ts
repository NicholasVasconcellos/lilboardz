/** Editor forms per kind (app side panel). Each plan adds one import and one entry. */
import { makeUiRegistry, type KindEditorUI } from "./types";
import { choiceEditor } from "./choice/Editor";

export const editorKinds = makeUiRegistry<KindEditorUI>();

const KINDS: KindEditorUI[] = [
  choiceEditor,
];
for (const k of KINDS) editorKinds.register(k);
