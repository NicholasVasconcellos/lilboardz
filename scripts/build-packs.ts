/**
 * Builds the bundled shape packs into apps/web/public/packs/ (committed output).
 *
 *   npx tsx scripts/build-packs.ts
 *
 * Sources are fetched with `npm pack` / a sparse git clone into a temp dir, at the
 * versions pinned below. Only packs whose license allows redistribution in an MIT
 * project are bundled; see docs/shape-packs.md for the license review. Vendor cloud
 * icons (AWS, Azure, Google Cloud, ...) are NOT bundled: users import the official
 * zip themselves.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizePack, PACK_FORMAT, type PackCatalog, type PackManifestInput, type ShapePack,
} from "../packages/schema/src/index";
import { BPMN, UML } from "./packs/handmade";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "apps/web/public/packs");
const PREVIEW = 12;

const VERSIONS = {
  lucide: "lucide-static@1.87.0",
  tabler: "@tabler/icons@3.55.0",
  simple: "simple-icons@16.39.0",
  // kubernetes/community, icons/svg (Apache-2.0)
  k8sCommit: "1b20e8f66c13f35a59b690958610bdcac51ae93a",
};

const tmp = mkdtempSync(join(tmpdir(), "packs-"));
const notices: string[] = [];

function npmPack(spec: string): string {
  const name = execFileSync("npm", ["pack", spec, "--silent", "--pack-destination", tmp], { encoding: "utf8" }).trim().split("\n").pop()!;
  const dir = join(tmp, name.replace(/\.tgz$/, ""));
  mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["xzf", join(tmp, name), "-C", dir]);
  return join(dir, "package");
}

const read = (p: string) => readFileSync(p, "utf8");

function lucide(): ShapePack {
  const dir = npmPack(VERSIONS.lucide);
  notices.push(`Lucide (${VERSIONS.lucide}) — ISC\n\n${read(join(dir, "LICENSE"))}`);
  const tags = JSON.parse(read(join(dir, "tags.json"))) as Record<string, string[]>;
  const files = readdirSync(join(dir, "icons")).filter((f) => f.endsWith(".svg")).sort();
  return finish({
    format: PACK_FORMAT, id: "lucide", name: "Lucide icons", license: "ISC",
    description: "Clean general-purpose line icons.", homepage: "https://lucide.dev",
    attribution: "Lucide icons, ISC License, (c) Lucide Contributors.",
    shapes: files.map((f) => {
      const id = f.replace(/\.svg$/, "");
      return { id, name: human(id), tags: tags[id]?.slice(0, 12), svg: read(join(dir, "icons", f)) };
    }),
  });
}

function tabler(): ShapePack {
  const dir = npmPack(VERSIONS.tabler);
  notices.push(`Tabler Icons (${VERSIONS.tabler}) — MIT\n\n${read(join(dir, "LICENSE"))}`);
  const meta = JSON.parse(read(join(dir, "icons.json"))) as Record<string, { category?: string; tags?: string[] }>;
  const files = readdirSync(join(dir, "icons/outline")).filter((f) => f.endsWith(".svg")).sort();
  return finish({
    format: PACK_FORMAT, id: "tabler", name: "Tabler icons", license: "MIT",
    description: "5,000+ outline icons: devices, network, business, arrows and more.", homepage: "https://tabler.io/icons",
    attribution: "Tabler Icons, MIT License, (c) Paweł Kuna.",
    shapes: files.map((f) => {
      const id = f.replace(/\.svg$/, "");
      const m = meta[id];
      const tags = [...(m?.category ? [m.category] : []), ...(m?.tags ?? [])].map(String).slice(0, 12);
      return { id, name: human(id), tags, svg: read(join(dir, "icons/outline", f)) };
    }),
  });
}

/** Per-icon licenses we can redistribute. No-license entries are CC0 (the project license). */
const SIMPLE_OK = new Set(["CC0-1.0", "MIT", "Apache-2.0", "BSD-3-Clause", "Unlicense"]);
function simpleIcons(): ShapePack {
  const dir = npmPack(VERSIONS.simple);
  notices.push(`Simple Icons (${VERSIONS.simple}) — CC0-1.0 (brand logos remain trademarks of their owners)\n\n${read(join(dir, "LICENSE.md"))}`);
  const data = JSON.parse(read(join(dir, "data/simple-icons.json"))) as Array<{ title: string; slug: string; hex: string; license?: { type: string }; aliases?: { aka?: string[] } }>;
  const shapes: PackManifestInput["shapes"] = [];
  for (const i of data) {
    if (i.license && !SIMPLE_OK.has(i.license.type)) continue;
    const f = join(dir, "icons", `${i.slug}.svg`);
    if (!existsSync(f)) continue;
    const svg = read(f).replace("<svg ", `<svg fill="#${i.hex}" `);
    shapes.push({ id: i.slug, name: i.title, tags: ["logo", "brand", ...(i.aliases?.aka ?? [])].slice(0, 8), svg });
  }
  return finish({
    format: PACK_FORMAT, id: "simple-icons", name: "Brand logos", license: "CC0-1.0",
    description: "Logos of popular brands and tech (Simple Icons). Logos are trademarks of their owners.",
    homepage: "https://simpleicons.org",
    attribution: "Simple Icons, CC0-1.0. All brand names and logos are trademarks of their respective owners; use does not imply endorsement.",
    shapes,
  });
}

function kubernetes(): ShapePack {
  const dir = join(tmp, "k8s");
  execFileSync("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", "https://github.com/kubernetes/community", dir]);
  execFileSync("git", ["-C", dir, "sparse-checkout", "set", "icons/svg"]);
  execFileSync("git", ["-C", dir, "fetch", "-q", "--depth", "1", "origin", VERSIONS.k8sCommit]);
  execFileSync("git", ["-C", dir, "checkout", "-q", "FETCH_HEAD"]);
  const commit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  notices.push(`Kubernetes icons (kubernetes/community@${commit}, icons/svg) — Apache-2.0\nCopyright The Kubernetes Authors. Kubernetes is a registered trademark of The Linux Foundation.\nFull license: https://www.apache.org/licenses/LICENSE-2.0`);
  const base = join(dir, "icons/svg");
  const shapes: PackManifestInput["shapes"] = [];
  for (const group of readdirSync(base).sort()) {
    const labeled = join(base, group, "labeled");
    if (!existsSync(labeled)) continue;
    for (const f of readdirSync(labeled).filter((x) => x.endsWith(".svg")).sort()) {
      const id = f.replace(/\.svg$/, "");
      shapes.push({ id, name: K8S_NAMES[id] ?? human(id), tags: ["kubernetes", "k8s", group.replace(/_/g, " ")], svg: read(join(labeled, f)) });
    }
  }
  return finish({
    format: PACK_FORMAT, id: "kubernetes", name: "Kubernetes", license: "Apache-2.0",
    description: "Kubernetes resource and component icons from the Kubernetes community.",
    homepage: "https://github.com/kubernetes/community/tree/master/icons",
    attribution: "Kubernetes icons, Apache-2.0, (c) The Kubernetes Authors. Kubernetes is a registered trademark of The Linux Foundation.",
    shapes,
  });
}

const K8S_NAMES: Record<string, string> = {
  api: "API server", "c-c-m": "Cloud controller manager", "c-m": "Controller manager", sched: "Scheduler", kubelet: "Kubelet",
  "k-proxy": "Kube-proxy", etcd: "etcd", "control-plane": "Control plane", node: "Node", pod: "Pod", svc: "Service",
  deploy: "Deployment", rs: "ReplicaSet", sts: "StatefulSet", ds: "DaemonSet", job: "Job", cronjob: "CronJob",
  ing: "Ingress", "netpol": "Network policy", ep: "Endpoints", pv: "Persistent volume", pvc: "Persistent volume claim",
  sc: "Storage class", vol: "Volume", cm: "ConfigMap", secret: "Secret", ns: "Namespace", sa: "Service account",
  role: "Role", "c-role": "Cluster role", rb: "Role binding", crb: "Cluster role binding", hpa: "Horizontal pod autoscaler",
  crd: "Custom resource definition", user: "User", group: "Group", quota: "Resource quota", limits: "Limit range",
  psp: "Pod security policy",
};

function handmade(id: string, name: string, description: string, shapes: typeof BPMN): ShapePack {
  return finish({ format: PACK_FORMAT, id, name, license: "MIT", description, attribution: "Drawn for Lil Boardz, MIT License.", shapes });
}

function finish(m: PackManifestInput): ShapePack {
  const { pack, skipped } = normalizePack(m);
  if (skipped.length) console.warn(`${m.id}: skipped ${skipped.length}`, skipped.slice(0, 5));
  console.log(`${pack.id}: ${pack.shapes.length} shapes`);
  return pack;
}

const human = (id: string) => {
  const s = id.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Shapes shown first in the panel before "+N shapes". */
const PICKS: Record<string, string[]> = {
  lucide: ["server", "database", "cloud", "user", "mail", "lock", "globe", "settings", "smartphone", "laptop", "file-text", "message-square"],
  tabler: ["server-2", "database", "cloud", "router", "building-store", "users", "chart-bar", "device-desktop", "shopping-cart", "credit-card", "api", "shield-lock"],
  "simple-icons": ["github", "docker", "kubernetes", "react", "python", "postgresql", "figma", "notion", "stripe", "googlecloud", "openai", "salesforce"],
  kubernetes: ["pod", "svc", "deploy", "ing", "node", "ns", "cm", "secret", "pvc", "sts", "job", "hpa"],
};

function main() {
  const packs = [
    handmade("bpmn", "BPMN", "Business process notation: events, tasks, gateways, data and pools.", BPMN),
    handmade("uml", "UML", "Class, use case, sequence, state and activity notation.", UML),
    kubernetes(),
    lucide(),
    tabler(),
    simpleIcons(),
  ];
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const catalog: PackCatalog = { format: PACK_FORMAT, packs: [] };
  for (const p of packs) {
    writeFileSync(join(OUT, `${p.id}.json`), JSON.stringify(p));
    const { shapes, format: _f, version: _v, author: _a, ...meta } = p;
    const picks = (PICKS[p.id] ?? []).map((id) => shapes.find((x) => x.id === id)).filter((x) => !!x);
    const preview = [...new Set([...picks, ...shapes])].slice(0, PREVIEW);
    catalog.packs.push({ ...meta, count: shapes.length, file: `${p.id}.json`, preview });
  }
  writeFileSync(join(OUT, "index.json"), JSON.stringify(catalog));
  writeFileSync(join(OUT, "NOTICE.txt"), `Third-party shape packs bundled with Lil Boardz\n\n${notices.join("\n\n" + "=".repeat(72) + "\n\n")}\n`);
  rmSync(tmp, { recursive: true, force: true });
}

main();
