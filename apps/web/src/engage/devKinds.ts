/** Dev-only (`vite dev`): the test kind with its card and editor UI, for trying the framework. */
import "./devKindsJoin";
import { canvasKinds } from "./kinds/canvas";
import { editorKinds } from "./kinds/editor";
import { testCard } from "./kinds/test/card";
import { testEditor } from "./kinds/test/Editor";

if (!canvasKinds.get("test")) canvasKinds.register(testCard);
if (!editorKinds.get("test")) editorKinds.register(testEditor);
