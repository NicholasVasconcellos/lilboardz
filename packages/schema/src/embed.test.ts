import { describe, it, expect, vi } from "vitest";
import {
  parseEmbedUrl, parseWebEmbedUrl, embedSrc, embedOpenUrl, embedSiteName, embedFrameAttrs, embedKeepsAspect,
  EMBED_PROVIDERS, type EmbedSource,
} from "./embed";
import { EMBED_FRAME_HOSTS } from "./embedHosts";

const YT = "dQw4w9WgXcQ";
const LOOM = "0123456789abcdef0123456789abcdef";
const FIG = "AbCdEf0123456789XyZ012";
const GDOC = "1AbCdEfGhIjKlMnOpQrStUvWxYz_-0123456789";

const src = (t: string) => parseEmbedUrl(t)?.source ?? null;

describe("youtube links", () => {
  it.each([
    `https://www.youtube.com/watch?v=${YT}`,
    `https://youtu.be/${YT}`,
    `https://www.youtube.com/embed/${YT}`,
    `https://www.youtube.com/live/${YT}`,
    `https://m.youtube.com/watch?v=${YT}&feature=share`,
    `https://music.youtube.com/watch?v=${YT}`,
    `https://www.youtube-nocookie.com/embed/${YT}`,
  ])("%s", (url) => {
    const r = parseEmbedUrl(url);
    expect(r).toMatchObject({ source: { provider: "youtube", id: YT }, title: "YouTube video", w: 640, h: 360 });
  });
  it("shorts are portrait", () => {
    expect(parseEmbedUrl(`https://www.youtube.com/shorts/${YT}`)).toMatchObject({ source: { provider: "youtube", id: YT }, w: 270, h: 480 });
  });
  it.each([`https://youtu.be/${YT}?t=90`, `https://www.youtube.com/watch?v=${YT}&t=90s`, `https://www.youtube.com/embed/${YT}?start=90`])("start time %s", (url) => {
    expect(src(url)).toEqual({ provider: "youtube", id: YT, start: 90 });
  });
  it("ignores other time forms", () => {
    expect(src(`https://youtu.be/${YT}?t=1m30s`)).toEqual({ provider: "youtube", id: YT });
  });
});

describe("vimeo and loom links", () => {
  it("vimeo links", () => {
    expect(parseEmbedUrl("https://vimeo.com/123456789")).toMatchObject({ source: { provider: "vimeo", id: "123456789" }, title: "Vimeo video" });
    expect(src("https://vimeo.com/123456789/abcdef1234")).toEqual({ provider: "vimeo", id: "123456789", hash: "abcdef1234" });
    expect(src("https://player.vimeo.com/video/123456789?h=abcdef1234")).toEqual({ provider: "vimeo", id: "123456789", hash: "abcdef1234" });
  });
  it("loom links", () => {
    expect(parseEmbedUrl(`https://www.loom.com/share/${LOOM}`)).toMatchObject({ source: { provider: "loom", id: LOOM }, title: "Loom video", w: 640, h: 360 });
    expect(src(`https://loom.com/embed/${LOOM}?sid=x`)).toEqual({ provider: "loom", id: LOOM });
  });
});

describe("figma links", () => {
  it.each([
    ["design", "design", "Figma design"],
    ["file", "design", "Figma design"],
    ["board", "board", "Figma board"],
    ["proto", "proto", "Figma prototype"],
    ["slides", "slides", "Figma slides"],
    ["deck", "slides", "Figma slides"],
  ])("%s -> %s", (path, kind, title) => {
    expect(parseEmbedUrl(`https://www.figma.com/${path}/${FIG}/My-File`)).toEqual({ source: { provider: "figma", kind, key: FIG }, title, w: 800, h: 600 });
  });
  it("node ids", () => {
    expect(src(`https://www.figma.com/design/${FIG}/X?node-id=1:2`)).toEqual({ provider: "figma", kind: "design", key: FIG, node: "1-2" });
    expect(src(`https://figma.com/design/${FIG}/X?node-id=1-2&t=abc`)).toEqual({ provider: "figma", kind: "design", key: FIG, node: "1-2" });
    expect(src(`https://embed.figma.com/board/${FIG}?embed-host=x`)).toEqual({ provider: "figma", kind: "board", key: FIG });
  });
});

describe("google links", () => {
  it.each([
    ["document", "Google Doc"],
    ["spreadsheets", "Google Sheet"],
    ["presentation", "Google Slides"],
  ])("%s", (kind, title) => {
    expect(parseEmbedUrl(`https://docs.google.com/${kind}/d/${GDOC}/edit#gid=0`)).toEqual({ source: { provider: "gdoc", kind, id: GDOC }, title, w: 800, h: 600 });
  });
  it("published d/e links fall to web", () => {
    expect(src(`https://docs.google.com/document/d/e/2PACX-${GDOC}/pub`)?.provider).toBe("web");
  });
});

describe("generic links", () => {
  it("unknown https link becomes a web source with the hostname as title", () => {
    expect(parseEmbedUrl("https://www.example.com/a/b?c=1#frag")).toEqual({
      source: { provider: "web", url: "https://www.example.com/a/b?c=1#frag" }, title: "example.com", w: 640, h: 480,
    });
    expect(embedSiteName({ provider: "web", url: "https://www.example.com/x" })).toBe("www.example.com");
  });
  it("embedSiteName parses each web URL once (cached per source string)", () => {
    const Real = URL;
    let made = 0;
    vi.stubGlobal("URL", class extends Real {
      constructor(u: string | URL, base?: string | URL) { made++; super(u, base); }
    });
    try {
      const a = { provider: "web" as const, url: "https://cache-a.example.com/p" };
      for (let i = 0; i < 5; i++) expect(embedSiteName(a)).toBe("cache-a.example.com");
      expect(made).toBe(1);
      expect(embedSiteName({ provider: "web", url: "https://cache-b.example.com/" })).toBe("cache-b.example.com");
      expect(made).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("provider host with an unknown path becomes a web source", () => {
    expect(src("https://www.youtube.com/@somechannel")).toEqual({ provider: "web", url: "https://www.youtube.com/@somechannel" });
    expect(src("https://www.figma.com/files/recent")?.provider).toBe("web");
  });
  it("http is accepted for providers and rejected for web", () => {
    expect(src(`http://www.youtube.com/watch?v=${YT}`)).toEqual({ provider: "youtube", id: YT });
    expect(parseEmbedUrl("http://example.com/")).toBeNull();
    expect(parseWebEmbedUrl("http://example.com/")).toBeNull();
    expect(parseEmbedUrl("http://www.youtube.com/@x")).toBeNull();
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "ftp://example.com/x",
    `https://youtube.com@evil.com/watch?v=${YT}`,
    "https://user:pw@example.com/",
    "https://example.com:8443/",
    "https://localhost/x",
    "https://a.localhost/x",
    "https://app.local/",
    "https://svc.internal/",
    "https://10.0.0.1/",
    "https://[::1]/",
    "https://intranet/",
    "https://intranet./",
    "https://localhost./x",
    "https://app.local./",
    "https://router.home.arpa/",
    "https://nas.lan/",
    "https://wiki.corp/",
    "https://hr.intranet/",
    "https://box.localdomain/",
    "https://NAS.LAN/",
    `see https://youtu.be/${YT}`,
    `https://example.com/${"a".repeat(2100)}`,
    "",
    "   ",
  ])("rejects %s", (bad) => {
    expect(parseEmbedUrl(bad)).toBeNull();
    expect(parseWebEmbedUrl(bad)).toBeNull();
  });
  it("private-name suffixes match whole labels only", () => {
    for (const url of ["https://lan.example.com/", "https://acme.corporation/", "https://my-intranet.com/", "https://home.arpa.example.org/"]) {
      expect(parseWebEmbedUrl(url), url).toBe(url);
    }
  });
  it("lookalike hosts are web, never the provider", () => {
    for (const url of [`https://youtube.com.evil.com/watch?v=${YT}`, `https://evilyoutube.com/watch?v=${YT}`, `https://figma.com.evil.io/design/${FIG}/x`]) {
      expect(src(url)?.provider, url).toBe("web");
    }
  });
});

const ACCEPTED = [
  `https://www.youtube.com/watch?v=${YT}&t=5`, `https://www.youtube.com/shorts/${YT}`,
  "https://vimeo.com/123456789/abcdef1234", "https://player.vimeo.com/video/1",
  `https://www.loom.com/share/${LOOM}`,
  `https://www.figma.com/design/${FIG}/x?node-id=3-4`, `https://www.figma.com/board/${FIG}/x`, `https://www.figma.com/proto/${FIG}/x`, `https://www.figma.com/slides/${FIG}/x`,
  `https://docs.google.com/document/d/${GDOC}/edit`, `https://docs.google.com/spreadsheets/d/${GDOC}/edit`, `https://docs.google.com/presentation/d/${GDOC}/edit`,
];

describe("builders", () => {
  it("embedSrc builds only allowed hosts", () => {
    for (const url of ACCEPTED) {
      const s = src(url);
      expect(s, url).not.toBeNull();
      const u = new URL(embedSrc(s!));
      expect(u.protocol).toBe("https:");
      expect(EMBED_FRAME_HOSTS as readonly string[]).toContain(u.hostname);
    }
    expect(embedSrc({ provider: "youtube", id: YT, start: 5 })).toBe(`https://www.youtube-nocookie.com/embed/${YT}?rel=0&start=5`);
    expect(embedSrc({ provider: "gdoc", kind: "presentation", id: GDOC })).toBe(`https://docs.google.com/presentation/d/${GDOC}/embed?start=false&loop=false`);
  });
  it("embedSrc throws for a tampered source", () => {
    expect(() => embedSrc({ provider: "youtube", id: "x/../../evil" })).toThrow();
    expect(() => embedSrc({ provider: "web", url: "javascript:alert(1)" })).toThrow();
    expect(() => embedSrc({ provider: "web", url: "https://localhost/" })).toThrow();
    expect(() => embedSrc({ provider: "loom", id: LOOM, extra: 1 } as unknown as EmbedSource)).toThrow();
  });
  it("figma embedSrc carries embed-host and ignores a bad embedHost option", () => {
    const s: EmbedSource = { provider: "figma", kind: "design", key: FIG, node: "1-2" };
    expect(embedSrc(s)).toBe(`https://embed.figma.com/design/${FIG}?embed-host=whiteboard&node-id=1-2`);
    expect(new URL(embedSrc(s, { embedHost: "my-app" })).searchParams.get("embed-host")).toBe("my-app");
    expect(new URL(embedSrc(s, { embedHost: "x&node-id=9" })).searchParams.get("embed-host")).toBe("whiteboard");
  });
  it("embedOpenUrl round-trips through parseEmbedUrl to the same source", () => {
    for (const url of [...ACCEPTED, "https://example.com/page?q=1"]) {
      const s = src(url)!;
      expect(src(embedOpenUrl(s)), url).toEqual(s);
    }
  });
  it("site names", () => {
    expect(embedSiteName({ provider: "youtube", id: YT })).toBe("youtube.com");
    expect(embedSiteName({ provider: "gdoc", kind: "document", id: GDOC })).toBe("docs.google.com");
  });
});

describe("frame attributes", () => {
  it("no provider sandbox allows top navigation, modals or downloads", () => {
    for (const p of EMBED_PROVIDERS) {
      const a = embedFrameAttrs(p);
      expect(a.sandbox).not.toMatch(/allow-top-navigation|allow-modals|allow-downloads|allow-pointer-lock/);
    }
  });
  it("web gets no permissions and no referrer", () => {
    const a = embedFrameAttrs("web");
    expect(a.allow).toBe("");
    expect(a.referrerPolicy).toBe("no-referrer");
    expect(a.fullscreen).toBe(false);
    expect(embedFrameAttrs("youtube").referrerPolicy).toBe("strict-origin-when-cross-origin");
  });
  it("only figma and gdoc allow native form submits", () => {
    const withForms = EMBED_PROVIDERS.filter((p) => embedFrameAttrs(p).sandbox.split(" ").includes("allow-forms"));
    expect(withForms).toEqual(["figma", "gdoc"]);
    expect(embedFrameAttrs("web").sandbox).toBe("allow-scripts allow-same-origin allow-popups");
  });
  it("only videos keep their aspect", () => {
    expect(EMBED_PROVIDERS.filter(embedKeepsAspect)).toEqual(["youtube", "vimeo", "loom"]);
  });
});
