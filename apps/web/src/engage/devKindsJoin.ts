/**
 * Dev-only (`vite dev`): registers the no-op test kind for the join page and participant panel.
 * Imported only behind `import.meta.env.DEV`, so production builds never contain it.
 */
import { getKind, registerKind } from "@open-board/schema";
import { testKind } from "@open-board/schema/engage/testkind";
import { joinKinds } from "./kinds/joinRegistry";
import { testJoin } from "./kinds/test/Participant";

if (!getKind("test")) registerKind(testKind);
if (!joinKinds.get("test")) joinKinds.register(testJoin);
