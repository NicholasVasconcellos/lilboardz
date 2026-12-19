// Writes apps/web/shortcuts/index.html from the keymap registry.
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { renderShortcutsPage } from "../src/site/shortcutsPage";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../shortcuts/index.html");
writeFileSync(out, renderShortcutsPage());
console.log(`wrote ${out}`);
