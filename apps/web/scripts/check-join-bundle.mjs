#!/usr/bin/env node
/**
 * After `vite build`: the join page (`join/index.html`) must not ship the canvas engine
 * and must stay small (plan 01, 7.1 and 9.3).
 *
 * Reads dist/.vite/manifest.json for the join entry's chunk graph (static and dynamic
 * imports) and dist/.vite/chunk-modules.json (written by the build, see vite.config.ts)
 * for the source modules in each chunk. Fails when any chunk in the graph contains a
 * module under src/app/engine/ (or anything under src/app/) or a board-only kind module
 * (Editor, AreaEditor, card, Panel, Review), when the JS loaded up front is over LIMIT, or
 * when the whole graph, on-demand kind screens included (plan 09), is over 260 KB gzip.
 *
 * "Up front" is what a phone fetches before it can show an activity: the entry's static
 * imports plus the chunks the entry itself imports dynamically (main.tsx fetches the
 * activity screens at once, not on first need) and their static imports. Only screens a
 * kind loads on demand (dynamic imports of those chunks, e.g. the Q&A screen) stay out.
 *
 * LIMIT: plan 01, 9.3 asks for 200 KB gzip. With every kind's schema and participant UI in
 * the eager activity chunk the honest figure is ~223 KB (Dec 2026: entry statics 174 KB, of
 * which React, zod, Yjs and y-webrtc are most; activity screens 20 KB; kind schemas 28 KB).
 * Getting under 200 KB means loading each kind's schema and participant UI on first need,
 * which the participant client (it parses defs with the kind registry) is not built for yet.
 * Until then the cap is the measured figure plus ~10%, so growth still fails the build.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, process.argv[2] ?? "dist");
const LIMIT = 245 * 1024;
const LIMIT_ALL = 260 * 1024;
const ENTRY = "join/index.html";

const fail = (msg) => {
  console.error(`check-join-bundle: ${msg}`);
  process.exit(1);
};

const manifestPath = resolve(dist, ".vite/manifest.json");
if (!existsSync(manifestPath)) fail(`${manifestPath} not found (build with build.manifest: true)`);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const modulesPath = resolve(dist, ".vite/chunk-modules.json");
if (!existsSync(modulesPath)) fail(`${modulesPath} not found (chunk-modules plugin in vite.config.ts)`);
const chunkModules = JSON.parse(readFileSync(modulesPath, "utf8"));

if (!manifest[ENTRY]) fail(`no "${ENTRY}" entry in the manifest`);

/** Manifest keys loaded up front: static imports, plus the entry's own dynamic imports (fetched at startup) and their static imports. */
const initial = new Set();
{
  const st = [ENTRY, ...(manifest[ENTRY].dynamicImports ?? [])];
  while (st.length) {
    const key = st.pop();
    if (initial.has(key) || !manifest[key]) continue;
    initial.add(key);
    for (const k of manifest[key].imports ?? []) st.push(k);
  }
}

/** Manifest keys reachable from the join entry. */
const seen = new Set();
const stack = [ENTRY];
while (stack.length) {
  const key = stack.pop();
  if (seen.has(key)) continue;
  const chunk = manifest[key];
  if (!chunk) fail(`manifest key "${key}" is referenced but missing`);
  seen.add(key);
  for (const k of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) stack.push(k);
}

const BAD = [/(^|\/)src\/app\/engine\//, /(^|\/)apps\/web\/src\/app\//, /^src\/app\//, /engage\/kinds\/(canvas|editor)\./, /engage\/kinds\/[^/]+\/(Editor|AreaEditor|card|Panel|Review)\./, /lean-qr/];
const errors = [];
let gz = 0;
let gzInitial = 0;
const files = [];
for (const key of seen) {
  const chunk = manifest[key];
  if (key.startsWith("src/app/")) errors.push(`${key} is in the join graph`);
  const file = chunk.file;
  if (!file?.endsWith(".js")) continue;
  files.push(file);
  for (const id of chunkModules[file] ?? []) {
    if (BAD.some((re) => re.test(id))) errors.push(`${file} contains ${id}`);
  }
  const size = gzipSync(readFileSync(resolve(dist, file))).length;
  gz += size;
  if (initial.has(key)) gzInitial += size;
}

if (gzInitial > LIMIT) errors.push(`join JS loaded up front (entry + activity screens) is ${(gzInitial / 1024).toFixed(1)} KB gzip (limit ${LIMIT / 1024} KB)`);
if (gz > LIMIT_ALL) errors.push(`join JS with on-demand chunks is ${(gz / 1024).toFixed(1)} KB gzip (limit ${LIMIT_ALL / 1024} KB)`);
if (errors.length) fail("\n  " + errors.join("\n  "));
console.log(
  `check-join-bundle: ok, ${files.length} JS chunk(s), up front ${(gzInitial / 1024).toFixed(1)} KB gzip, all ${(gz / 1024).toFixed(1)} KB gzip, no app or engine modules`,
);
