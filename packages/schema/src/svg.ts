/**
 * SVG sanitizer for shape packs and icon shapes. Pure TypeScript (no DOM), so the
 * web app, the pack build script and the MCP server all clean SVG the same way.
 *
 * Icons are always drawn as images (`<img>` / canvas drawImage / `<image href=data:>`),
 * where browsers never run scripts or fetch external resources. This sanitizer is the
 * second wall: it keeps a small allowlist of elements and attributes, drops anything
 * that can script or reach the network, and re-serializes clean XML.
 */

/** Max size of one stored icon (after cleaning). */
export const MAX_SVG_BYTES = 100_000;
/** Max size of raw SVG text we are willing to parse. */
export const MAX_SVG_INPUT = 2_000_000;

const SVG_NS = "http://www.w3.org/2000/svg";

const ELEMENTS = new Set([
  "svg", "g", "defs", "symbol", "use", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect",
  "text", "tspan", "title", "desc", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern",
  "marker", "style", "image", "switch",
  "filter", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feDropShadow", "feFlood",
  "feFuncA", "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feMerge", "feMergeNode", "feMorphology",
  "feOffset",
]);

/** Elements whose text content is kept. */
const TEXT_ELEMENTS = new Set(["text", "tspan", "title", "desc", "style"]);

const ATTR_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const SAFE_RASTER = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/;

interface El { tag: string; attrs: Array<[string, string]>; children: Array<El | string> }

export class SvgError extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? "";
  });
}

const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const escText = (s: string) => s.replace(XML_INVALID, "").replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
const escAttr = (s: string) => escText(s).replace(/"/g, "&quot;");

/** Minimal XML parser: enough for icon SVGs. Comments, PIs, doctypes are skipped. */
function parse(src: string): El {
  const root: El = { tag: "#root", attrs: [], children: [] };
  const stack: El[] = [root];
  let i = 0;
  let count = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) { stack[stack.length - 1]!.children.push(decodeEntities(src.slice(i))); break; }
    if (lt > i) stack[stack.length - 1]!.children.push(decodeEntities(src.slice(i, lt)));
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt + 4);
      i = e < 0 ? n : e + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt + 9);
      stack[stack.length - 1]!.children.push(src.slice(lt + 9, e < 0 ? n : e));
      i = e < 0 ? n : e + 3;
    } else if (src.startsWith("<?", lt)) {
      const e = src.indexOf("?>", lt + 2);
      i = e < 0 ? n : e + 2;
    } else if (src.startsWith("<!", lt)) {
      // DOCTYPE, possibly with an internal subset [...]: skipped, entities are never expanded.
      const br = src.indexOf("[", lt);
      const gt = src.indexOf(">", lt);
      if (br >= 0 && (gt < 0 || br < gt)) {
        const e = src.indexOf("]>", br);
        i = e < 0 ? n : e + 2;
      } else i = gt < 0 ? n : gt + 1;
    } else if (src[lt + 1] === "/") {
      const gt = src.indexOf(">", lt);
      const name = src.slice(lt + 2, gt < 0 ? n : gt).trim();
      i = gt < 0 ? n : gt + 1;
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.tag === name) { stack.length = k; break; }
      }
    } else {
      // Open tag.
      let j = lt + 1;
      const m = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(src.slice(j, j + 200));
      if (!m) { stack[stack.length - 1]!.children.push("<"); i = lt + 1; continue; }
      const el: El = { tag: m[0], attrs: [], children: [] };
      j += m[0].length;
      let selfClose = false;
      for (;;) {
        while (j < n && /\s/.test(src[j]!)) j++;
        if (j >= n) break;
        if (src[j] === ">") { j++; break; }
        if (src[j] === "/" && src[j + 1] === ">") { selfClose = true; j += 2; break; }
        const am = /^[^\s=/>]+/.exec(src.slice(j, j + 200));
        if (!am) { j++; continue; }
        const name = am[0];
        j += name.length;
        while (j < n && /\s/.test(src[j]!)) j++;
        let value = "";
        if (src[j] === "=") {
          j++;
          while (j < n && /\s/.test(src[j]!)) j++;
          const q = src[j];
          if (q === '"' || q === "'") {
            const e = src.indexOf(q, j + 1);
            value = src.slice(j + 1, e < 0 ? n : e);
            j = e < 0 ? n : e + 1;
          } else {
            const vm = /^[^\s>]*/.exec(src.slice(j))!;
            value = vm[0];
            j += value.length;
          }
        }
        el.attrs.push([name, decodeEntities(value)]);
      }
      i = j;
      if (++count > 20_000) throw new SvgError("SVG has too many elements");
      stack[stack.length - 1]!.children.push(el);
      if (!selfClose) {
        if (stack.length > 64) throw new SvgError("SVG is nested too deeply");
        stack.push(el);
      }
    }
  }
  return root;
}

/**
 * CSS values that could fetch or script are dropped. Only local url(#id) references stay.
 * Any backslash is refused: CSS escapes (`\75 rl(`) could spell anything.
 */
function unsafeCss(v: string): boolean {
  if (v.includes("\\")) return true;
  const s = v.toLowerCase();
  if (/javascript:|expression\(|@import|@font-face|@namespace|behavior:|-moz-binding|image-set\(|image\(|cross-fade\(|element\(|src\(/.test(s)) return true;
  const re = /url\s*\(\s*(['"]?)\s*([^'")\s]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) if (!m[2]!.startsWith("#")) return true;
  return false;
}

function cleanAttrs(tag: string, attrs: Array<[string, string]>): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [rawName, value] of attrs) {
    const name = rawName;
    const lower = name.toLowerCase();
    if (!ATTR_NAME.test(name) || lower.startsWith("on")) continue;
    if (lower === "xmlns" || lower.startsWith("xmlns:")) continue; // re-added on output
    if (name.includes(":") && name !== "xlink:href" && name !== "xml:space") continue; // editor junk (inkscape:, sodipodi:, ...)
    if (lower === "href" || lower === "xlink:href") {
      const v = value.trim();
      if (v.startsWith("#") && /^#[A-Za-z0-9_.:-]+$/.test(v)) out.push(["href", v]);
      else if (tag === "image" && SAFE_RASTER.test(v)) out.push(["href", v.replace(/\s+/g, "")]);
      continue;
    }
    if (/^(src|action|formaction|data|ev:event|attributename|to|from|values|begin)$/.test(lower)) continue;
    if (unsafeCss(value)) continue;
    out.push([name, value.replace(XML_INVALID, "")]);
  }
  // One value per name (the first wins), so the output is well-formed XML.
  const seen = new Set<string>();
  return out.filter(([k]) => (seen.has(k) ? false : (seen.add(k), true)));
}

function cleanTree(el: El, depth: number): El | null {
  if (!ELEMENTS.has(el.tag)) return null;
  const children: Array<El | string> = [];
  for (const c of el.children) {
    if (typeof c === "string") {
      if (!TEXT_ELEMENTS.has(el.tag)) continue;
      // Canonical text: no XML-invalid chars, no empty runs, adjacent runs merged.
      const t = c.replace(XML_INVALID, "");
      if (!t) continue;
      const last = children.length - 1;
      if (last >= 0 && typeof children[last] === "string") children[last] += t;
      else children.push(t);
    } else {
      const k = cleanTree(c, depth + 1);
      if (k) children.push(k);
    }
  }
  if (el.tag === "style") {
    const css = children.filter((c): c is string => typeof c === "string").join("");
    if (unsafeCss(css)) return null;
    return { tag: "style", attrs: [], children: css ? [css] : [] };
  }
  if (el.tag === "image" && !el.attrs.some(([k]) => k === "href" || k === "xlink:href")) return null;
  const attrs = cleanAttrs(el.tag, el.attrs);
  if (el.tag === "image" && !attrs.some(([k]) => k === "href")) return null;
  return { tag: el.tag, attrs, children };
}

/** Max element instances after expanding `<use>` (and other href) references. */
export const MAX_SVG_INSTANCES = 5_000;

/**
 * Count the elements the renderer would instantiate once every `href="#id"` is expanded,
 * memoized per element, so nested `<use>` fan-out (10 x 10 x ... ) is caught without expanding.
 * Throws SvgError past MAX_SVG_INSTANCES or on a reference cycle.
 */
function checkInstances(root: El): void {
  const byId = new Map<string, El>();
  const index = (el: El) => {
    const id = el.attrs.find(([k]) => k === "id")?.[1];
    if (id !== undefined && !byId.has(id)) byId.set(id, el);
    for (const c of el.children) if (typeof c !== "string") index(c);
  };
  index(root);
  const memo = new Map<El, number>();
  const active = new Set<El>();
  const count = (el: El): number => {
    const known = memo.get(el);
    if (known !== undefined) return known;
    if (active.has(el)) throw new SvgError("SVG references form a cycle");
    active.add(el);
    let n = 1;
    for (const c of el.children) {
      if (typeof c !== "string") n += count(c);
      if (n > MAX_SVG_INSTANCES) break;
    }
    const href = el.attrs.find(([k]) => k === "href")?.[1];
    if (n <= MAX_SVG_INSTANCES && href?.startsWith("#")) {
      const target = byId.get(href.slice(1));
      if (target) n += count(target);
    }
    active.delete(el);
    if (n > MAX_SVG_INSTANCES) throw new SvgError("SVG expands to too many elements");
    memo.set(el, n);
    return n;
  };
  count(root);
}

function serialize(el: El | string): string {
  if (typeof el === "string") return escText(el);
  const a = el.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join("");
  if (!el.children.length) return `<${el.tag}${a}/>`;
  return `<${el.tag}${a}>${el.children.map(serialize).join("")}</${el.tag}>`;
}

const num = (v: string | undefined) => {
  if (!v) return NaN;
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/.exec(v);
  return m ? parseFloat(m[1]!) : NaN;
};

export interface CleanSvg {
  svg: string;
  /** Intrinsic aspect, from the viewBox (w / h). */
  width: number;
  height: number;
  /** Uses currentColor, so the board color recolors it. */
  recolorable: boolean;
}

/**
 * Parse, clean and re-serialize an SVG. Throws SvgError when the input is not a
 * usable SVG (no <svg> root, no size, or too big after cleaning).
 */
export function sanitizeSvg(input: string): CleanSvg {
  if (typeof input !== "string") throw new SvgError("SVG must be text");
  if (input.length > MAX_SVG_INPUT) throw new SvgError("SVG file is too big");
  const root = parse(input.replace(/^﻿/, ""));
  const svgEl = root.children.find((c): c is El => typeof c !== "string" && c.tag === "svg");
  if (!svgEl) throw new SvgError("Not an SVG: no <svg> element");
  const clean = cleanTree(svgEl, 0)!;
  const get = (k: string) => clean.attrs.find(([n]) => n === k)?.[1];
  let vb = get("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || vb[2]! <= 0 || vb[3]! <= 0) {
    const w = num(get("width"));
    const h = num(get("height"));
    if (!(w > 0 && h > 0)) throw new SvgError("SVG has no viewBox or size");
    vb = [0, 0, w, h];
  }
  // Root: fixed namespaces, explicit viewBox, no fixed pixel size (it scales to the shape box).
  clean.attrs = [
    ["xmlns", SVG_NS],
    ["viewBox", vb.join(" ")],
    ...clean.attrs.filter(([k]) => k !== "viewBox" && k !== "width" && k !== "height" && k !== "x" && k !== "y"),
  ];
  checkInstances(clean);
  const svg = serialize(clean);
  if (svg.length > MAX_SVG_BYTES) throw new SvgError(`SVG is over ${Math.round(MAX_SVG_BYTES / 1000)} KB after cleaning`);
  return { svg, width: vb[2]!, height: vb[3]!, recolorable: /currentColor/i.test(svg) };
}

// Recent verdicts: records are re-validated on every sync, and icons repeat a lot.
const safeCache = new Map<string, boolean>();
const SAFE_CACHE_BYTES = 4_000_000;
let safeCacheBytes = 0;

/**
 * True when `svg` is exactly what sanitizeSvg produces for it (its canonical, cleaned form).
 * Used when validating board records from peers: anything a raw-text check could miss
 * (quoting, namespaces, CSS escapes, `<use>` fan-out) is decided by the sanitizer itself.
 */
export function isSafeSvg(svg: string): boolean {
  if (typeof svg !== "string" || svg.length > MAX_SVG_BYTES) return false;
  if (!svg.startsWith(`<svg xmlns="${SVG_NS}"`)) return false;
  const hit = safeCache.get(svg);
  if (hit !== undefined) {
    safeCache.delete(svg);
    safeCache.set(svg, hit);
    return hit;
  }
  let ok: boolean;
  try {
    ok = sanitizeSvg(svg).svg === svg;
  } catch {
    ok = false;
  }
  while (safeCache.size && safeCacheBytes + svg.length > SAFE_CACHE_BYTES) {
    const oldest = safeCache.keys().next().value!;
    safeCache.delete(oldest);
    safeCacheBytes -= oldest.length;
  }
  safeCache.set(svg, ok);
  safeCacheBytes += svg.length;
  return ok;
}

/** Replace currentColor with a concrete color (for drawing as an image). */
export function tintSvg(svg: string, color: string): string {
  return svg.replace(/currentColor/gi, color);
}

/** data: URL for drawing a stored SVG as an image. */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
