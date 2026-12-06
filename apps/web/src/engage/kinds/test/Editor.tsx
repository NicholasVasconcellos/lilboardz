/**
 * Editor form for the no-op `test` kind (reference for kind authors). Not registered in
 * ../editor.ts: tests register it, and `vite dev` does through devKinds.
 */
import type { TestDef } from "@open-board/schema/engage/testkind";
import type { KindEditorUI } from "../types";

function TestEditor(_props: { def: TestDef; onChange(def: TestDef): void }) {
  return <p className="ob-pop-help ob-engage-test-note">Test activity: people pick Option 1, 2 or 3. Nothing to set up.</p>;
}

export const testEditor: KindEditorUI<TestDef> = {
  kind: "test",
  icon: <span aria-hidden="true">T</span>,
  description: "Three fixed options, for trying things out.",
  Editor: TestEditor,
};
