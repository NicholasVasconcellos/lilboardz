/**
 * Web embeds: link parsing, stored sources and iframe URL builders.
 *
 * Board data never carries an iframe `src`. Providers store validated ids and the
 * app builds the URL (`embedSrc`); only the generic `web` provider stores a URL,
 * and it must pass `parseWebEmbedUrl` both when written and when used.
 */
import { z } from "zod";

export const EMBED_PROVIDERS = ["youtube", "vimeo", "loom", "figma", "gdoc", "web"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export const FIGMA_KINDS = ["design", "board", "proto", "slides"] as const;
export const GDOC_KINDS = ["document", "spreadsheets", "presentation"] as const;
type FigmaKind = (typeof FIGMA_KINDS)[number];
type GdocKind = (typeof GDOC_KINDS)[number];

const MAX_URL = 2048;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,20}$/;
const LOOM_ID = /^[0-9a-f]{32}$/;
const FIGMA_KEY = /^[A-Za-z0-9]{10,128}$/;
const FIGMA_NODE = /^\d+-\d+$/;
const GDOC_ID = /^[A-Za-z0-9_-]{20,128}$/;

export const EmbedSource = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("youtube"), id: z.string().regex(YT_ID), start: z.number().int().min(0).max(86400).optional() }).strict(),
  z.object({ provider: z.literal("vimeo"), id: z.string().regex(VIMEO_ID), hash: z.string().regex(VIMEO_HASH).optional() }).strict(),
  z.object({ provider: z.literal("loom"), id: z.string().regex(LOOM_ID) }).strict(),
  z.object({ provider: z.literal("figma"), kind: z.enum(FIGMA_KINDS), key: z.string().regex(FIGMA_KEY), node: z.string().regex(FIGMA_NODE).optional() }).strict(),
  z.object({ provider: z.literal("gdoc"), kind: z.enum(GDOC_KINDS), id: z.string().regex(GDOC_ID) }).strict(),
  z.object({ provider: z.literal("web"), url: z.string().max(MAX_URL).refine((u) => parseWebEmbedUrl(u) === u, "not an embeddable https URL") }).strict(),
]);
export type EmbedSource = z.infer<typeof EmbedSource>;

/** A parsed link: source, default title and natural size (page px at zoom 1). */
export interface EmbedRef { source: EmbedSource; title: string; w: number; h: number }

/** Trim and reject empty, too long, or anything with whitespace inside. */
function gate(text: string): URL | null {
  if (typeof text !== "string") return null;
  const t = text.trim();
  if (!t || t.length > MAX_URL || /\s/.test(t)) return null;
  try {
    return new URL(t);
  } catch {
    return null;
  }
}

/** Suffixes of names that usually point at a home or company network, never a public site. */
const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan", ".corp", ".intranet", ".localdomain"];

/**
 * Turns away hosts that are obviously local or private. Best effort only, not a security
 * boundary: a public name can still resolve to a private address (DNS rebinding, split DNS).
 * The real protection is the iframe sandbox and the browser's own private-network rules.
 */
function hostOk(u: URL): boolean {
  if (u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  // A trailing dot ("localhost.", "intranet.") would slip past the checks below.
  if (!h.includes(".") || h.startsWith("[") || h.endsWith(".")) return false;
  if (/^\d+(\.\d+){3}$/.test(h)) return false;
  if (h === "localhost" || PRIVATE_SUFFIXES.some((x) => h.endsWith(x))) return false;
  return true;
}

function webHref(u: URL): string | null {
  if (u.protocol !== "https:" || !hostOk(u)) return null;
  return u.href.length > MAX_URL ? null : u.href;
}

/** Generic https page URL -> normalized href, or null. */
export function parseWebEmbedUrl(text: string): string | null {
  const u = gate(text);
  return u ? webHref(u) : null;
}

const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);
const LOOM_HOSTS = new Set(["loom.com", "www.loom.com"]);
const FIGMA_HOSTS = new Set(["figma.com", "www.figma.com", "embed.figma.com"]);
const GDOC_HOSTS = new Set(["docs.google.com"]);

const FIGMA_PATH = new Map<string, FigmaKind>([["design", "design"], ["file", "design"], ["board", "board"], ["proto", "proto"], ["slides", "slides"], ["deck", "slides"]]);
const FIGMA_TITLE: Record<FigmaKind, string> = { design: "Figma design", board: "Figma board", proto: "Figma prototype", slides: "Figma slides" };
const GDOC_TITLE: Record<GdocKind, string> = { document: "Google Doc", spreadsheets: "Google Sheet", presentation: "Google Slides" };

/** `90` or `90s` -> 90. Other forms (`1m30s`) are ignored. */
function seconds(v: string | null): number | undefined {
  if (!v) return undefined;
  const m = /^(\d{1,5})s?$/.exec(v);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n <= 86400 ? n : undefined;
}

function providerRef(u: URL): EmbedRef | null {
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  const q = u.searchParams;

  if (YT_HOSTS.has(host) || host === "youtu.be") {
    let id: string | null | undefined = null;
    let shorts = false;
    if (host === "youtu.be") id = seg.length === 1 ? seg[0] : null;
    else if (seg.length === 1 && seg[0] === "watch") id = q.get("v");
    else if (seg.length === 2 && (seg[0] === "embed" || seg[0] === "live" || seg[0] === "shorts")) {
      id = seg[1];
      shorts = seg[0] === "shorts";
    }
    if (!id || !YT_ID.test(id)) return null;
    const start = seconds(q.get("t")) ?? seconds(q.get("start"));
    const source: EmbedSource = start === undefined ? { provider: "youtube", id } : { provider: "youtube", id, start };
    return shorts ? { source, title: "YouTube video", w: 270, h: 480 } : { source, title: "YouTube video", w: 640, h: 360 };
  }
  if (VIMEO_HOSTS.has(host) || host === "player.vimeo.com") {
    let id: string | undefined;
    let hash: string | undefined;
    if (host === "player.vimeo.com") {
      if (seg.length === 2 && seg[0] === "video") id = seg[1];
      hash = q.get("h") ?? undefined;
    } else if (seg.length === 1 || seg.length === 2) {
      id = seg[0];
      hash = seg[1];
    }
    if (!id || !VIMEO_ID.test(id)) return null;
    const source: EmbedSource = hash && VIMEO_HASH.test(hash) ? { provider: "vimeo", id, hash } : { provider: "vimeo", id };
    return { source, title: "Vimeo video", w: 640, h: 360 };
  }
  const [s0 = "", s1 = ""] = seg;
  if (LOOM_HOSTS.has(host)) {
    if (seg.length !== 2 || (s0 !== "share" && s0 !== "embed") || !LOOM_ID.test(s1)) return null;
    return { source: { provider: "loom", id: s1 }, title: "Loom video", w: 640, h: 360 };
  }
  if (FIGMA_HOSTS.has(host)) {
    const kind = FIGMA_PATH.get(s0);
    if (!kind || !FIGMA_KEY.test(s1)) return null;
    const node = (q.get("node-id") ?? "").replace(":", "-");
    const source: EmbedSource = FIGMA_NODE.test(node) ? { provider: "figma", kind, key: s1, node } : { provider: "figma", kind, key: s1 };
    return { source, title: FIGMA_TITLE[kind], w: 800, h: 600 };
  }
  if (GDOC_HOSTS.has(host)) {
    const kind = (GDOC_KINDS as readonly string[]).includes(seg[0] ?? "") ? (seg[0] as GdocKind) : undefined;
    if (!kind || seg[1] !== "d" || !seg[2] || !GDOC_ID.test(seg[2])) return null;
    return { source: { provider: "gdoc", kind, id: seg[2] }, title: GDOC_TITLE[kind], w: 800, h: 600 };
  }
  return null;
}

/** Page link or provider embed link -> source + default title and size. null = not embeddable. */
export function parseEmbedUrl(text: string): EmbedRef | null {
  const u = gate(text);
  if (!u) return null;
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!hostOk(u)) return null;
  let ref = providerRef(u);
  if (!ref) {
    const url = webHref(u);
    if (!url) return null;
    ref = { source: { provider: "web", url }, title: u.hostname.toLowerCase().replace(/^www\./, ""), w: 640, h: 480 };
  }
  return EmbedSource.safeParse(ref.source).success ? ref : null;
}

function checked(source: EmbedSource): EmbedSource {
  const r = EmbedSource.safeParse(source);
  if (!r.success) throw new Error("bad embed source");
  return r.data;
}

const DEFAULT_EMBED_HOST = "whiteboard";

/** iframe src for a source. Throws if the source fails EmbedSource. */
export function embedSrc(source: EmbedSource, opts?: { embedHost?: string }): string {
  const s = checked(source);
  switch (s.provider) {
    case "youtube":
      return `https://www.youtube-nocookie.com/embed/${s.id}?rel=0${s.start !== undefined ? `&start=${s.start}` : ""}`;
    case "vimeo":
      return `https://player.vimeo.com/video/${s.id}?dnt=1${s.hash ? `&h=${s.hash}` : ""}`;
    case "loom":
      return `https://www.loom.com/embed/${s.id}?hideEmbedTopBar=true`;
    case "figma": {
      const hostId = opts?.embedHost && /^[a-z0-9-]{1,40}$/.test(opts.embedHost) ? opts.embedHost : DEFAULT_EMBED_HOST;
      return `https://embed.figma.com/${s.kind}/${s.key}?embed-host=${hostId}${s.node ? `&node-id=${s.node}` : ""}`;
    }
    case "gdoc":
      return s.kind === "presentation"
        ? `https://docs.google.com/presentation/d/${s.id}/embed?start=false&loop=false`
        : `https://docs.google.com/${s.kind}/d/${s.id}/preview`;
    case "web":
      return s.url;
  }
}

/** Normal page URL (new tab, SVG export, "Turn into note", MCP summaries). */
export function embedOpenUrl(source: EmbedSource): string {
  const s = checked(source);
  switch (s.provider) {
    case "youtube":
      return `https://www.youtube.com/watch?v=${s.id}${s.start !== undefined ? `&t=${s.start}s` : ""}`;
    case "vimeo":
      return `https://vimeo.com/${s.id}${s.hash ? `/${s.hash}` : ""}`;
    case "loom":
      return `https://www.loom.com/share/${s.id}`;
    case "figma":
      return `https://www.figma.com/${s.kind}/${s.key}${s.node ? `?node-id=${s.node}` : ""}`;
    case "gdoc":
      return `https://docs.google.com/${s.kind}/d/${s.id}/edit`;
    case "web":
      return s.url;
  }
}

/** Web hostnames by URL: embedSiteName runs per card per frame. Bounded; cleared when full. */
const siteNames = new Map<string, string>();
const SITE_NAMES_MAX = 1000;

/** Site name shown on the card and bar: "youtube.com", or the real hostname for web. */
export function embedSiteName(source: EmbedSource): string {
  switch (source.provider) {
    case "youtube": return "youtube.com";
    case "vimeo": return "vimeo.com";
    case "loom": return "loom.com";
    case "figma": return "figma.com";
    case "gdoc": return "docs.google.com";
    case "web": {
      const hit = siteNames.get(source.url);
      if (hit !== undefined) return hit;
      let name = "";
      try {
        name = new URL(source.url).hostname;
      } catch {
        // not a URL: no site name
      }
      if (siteNames.size >= SITE_NAMES_MAX) siteNames.clear();
      siteNames.set(source.url, name);
      return name;
    }
  }
}

export interface EmbedFrameAttrs {
  sandbox: string;
  allow: string;
  referrerPolicy: "no-referrer" | "strict-origin-when-cross-origin";
  fullscreen: boolean;
}

const VIDEO_ATTRS: EmbedFrameAttrs = {
  sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation",
  allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
  // YouTube refuses to play (Error 153) without a referrer; the page itself sends none.
  referrerPolicy: "strict-origin-when-cross-origin",
  fullscreen: true,
};
const DOC_ATTRS: EmbedFrameAttrs = {
  sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms",
  allow: "fullscreen; clipboard-write",
  referrerPolicy: "strict-origin-when-cross-origin",
  fullscreen: true,
};
// No allow-forms (#194): a framed page can't natively submit a form (fake sign-in). Script-driven forms still work.
const WEB_ATTRS: EmbedFrameAttrs = {
  sandbox: "allow-scripts allow-same-origin allow-popups",
  allow: "",
  referrerPolicy: "no-referrer",
  fullscreen: false,
};

/** iframe attributes per provider. Constants: never taken from board data. */
export function embedFrameAttrs(provider: EmbedProvider): EmbedFrameAttrs {
  switch (provider) {
    case "youtube":
    case "vimeo":
    case "loom":
      return { ...VIDEO_ATTRS };
    case "figma":
    case "gdoc":
      return { ...DOC_ATTRS };
    default:
      return { ...WEB_ATTRS };
  }
}

/** True for providers whose cards keep their aspect ratio. */
export const embedKeepsAspect = (p: EmbedProvider): boolean => p === "youtube" || p === "vimeo" || p === "loom";
