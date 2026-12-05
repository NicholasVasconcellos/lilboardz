/**
 * "What is a new node": the layered default for double-click, the tool a board
 * opens with, fast build / text commands / arrow "+", and agents' `type:'node'`.
 *
 * Layers (later wins per key): theme < board default style < device default
 * style < session last-used. Only the theme layer exists today; default-styles
 * (board/device `geo.geo`) plugs in as extra layers. Paper or any future theme
 * joins by setting `defaults.node` / `defaults.geo.geo` in its theme file.
 */
import type { BoardTheme } from "./theme";

export type DefaultNodeType = "sticky" | "geo";
export const DEFAULT_GEO_KIND = "rectangle";
export type DefaultNode = { type: "sticky" } | { type: "geo"; geo: string };

/** One layer of "what is a new node". Missing/null keys fall through to the layer below. */
export interface NodeDefaultsLayer { node?: DefaultNodeType | null; geo?: string | null }
export interface ResolvedNodeDefaults { node: DefaultNodeType | null; geo: string }

/** The theme's layer. */
export function themeNodeLayer(theme: Pick<BoardTheme, "defaults">): NodeDefaultsLayer {
  const d = theme.defaults as Partial<BoardTheme["defaults"]> | undefined;
  return { node: d?.node ?? null, geo: d?.geo?.geo ?? null };
}

const okNode = (v: unknown): v is DefaultNodeType => v === "sticky" || v === "geo";
const okGeo = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 80;

/**
 * Later layers win per key. Order callers must use:
 * theme < board default style < device default style < session last-used.
 * Bad values (wrong type, empty, > 80 chars) are skipped. Base: { node: null, geo: "rectangle" }.
 */
export function resolveNodeDefaults(...layers: Array<NodeDefaultsLayer | null | undefined>): ResolvedNodeDefaults {
  const r: ResolvedNodeDefaults = { node: null, geo: DEFAULT_GEO_KIND };
  for (const l of layers) {
    if (!l || typeof l !== "object") continue;
    if (okNode(l.node)) r.node = l.node;
    if (okGeo(l.geo)) r.geo = l.geo;
  }
  return r;
}

/** The node to create. `fallback` is used when no layer names a type. `known` rejects kinds that aren't loaded. */
export function defaultNodeOf(r: ResolvedNodeDefaults, fallback: DefaultNodeType, known?: (geo: string) => boolean): DefaultNode {
  const type = r.node ?? fallback;
  if (type === "sticky") return { type };
  return { type, geo: known && !known(r.geo) ? DEFAULT_GEO_KIND : r.geo };
}
