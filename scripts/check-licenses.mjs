// Fails if a runtime (non-dev) dependency has a license outside the allow-list.
// Reads package-lock.json, so it covers every workspace. Run: node scripts/check-licenses.mjs [--notices FILE]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ALLOWED = new Set([
  "MIT", "MIT-0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD",
  "CC0-1.0", "CC-BY-4.0", "Unlicense", "BlueOak-1.0.0", "Python-2.0", "MPL-2.0",
]);

// "(MIT OR Apache-2.0)" passes if any option is allowed; "A AND B" needs all.
function isAllowed(expr) {
  if (!expr) return false;
  const clean = expr.replace(/[()]/g, "").trim();
  if (clean.includes(" OR ")) return clean.split(" OR ").some((p) => isAllowed(p));
  if (clean.includes(" AND ")) return clean.split(" AND ").every((p) => isAllowed(p));
  return ALLOWED.has(clean);
}

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const bad = [];
const runtime = [];
for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
  if (!path.startsWith("node_modules/") && !path.includes("/node_modules/")) continue; // skip root + workspaces
  if (pkg.dev || pkg.link) continue;
  const name = path.slice(path.lastIndexOf("node_modules/") + 13);
  const license = typeof pkg.license === "string" ? pkg.license : undefined;
  runtime.push({ name, version: pkg.version, license, path });
  if (!isAllowed(license)) bad.push(`${name}@${pkg.version}: ${license ?? "UNKNOWN"}`);
}

const i = process.argv.indexOf("--notices");
if (i > -1) {
  const out = runtime
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, version, license, path }) => {
      const file = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license", "LICENCE"].map((f) => join(path, f)).find(existsSync);
      const text = file ? readFileSync(file, "utf8").trim() : `License: ${license ?? "UNKNOWN"}`;
      return `${name}@${version} (${license ?? "UNKNOWN"})\n\n${text}\n`;
    })
    .join("\n----------------------------------------\n\n");
  writeFileSync(process.argv[i + 1] ?? "THIRD_PARTY_NOTICES.txt", out);
}

if (bad.length) {
  console.error(`Disallowed or unknown licenses (review before adding):\n${bad.join("\n")}`);
  process.exit(1);
}
console.log(`OK: ${runtime.length} runtime packages, all allowed.`);
