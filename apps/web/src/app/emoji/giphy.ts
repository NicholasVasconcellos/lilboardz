/**
 * GIPHY search (GIFs tab). Optional: needs a GIPHY API key at build time
 * (VITE_GIPHY_API_KEY). Without one the GIFs tab explains how to turn it on.
 * Only the media id is stored on the board; see `gifMediaUrl` in the schema.
 */
import { GifId } from "@open-board/schema";

export interface GifHit { id: string; title: string; w: number; h: number; preview: string }

export const GIPHY_KEY: string = (import.meta.env.VITE_GIPHY_API_KEY as string | undefined)?.trim() ?? "";
export const gifsEnabled = () => GIPHY_KEY.length > 0;

const API = "https://api.giphy.com/v1/gifs";

/** Preview URLs come from the API response; only GIPHY's https media hosts are used. */
export function safePreviewUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" && (url.hostname === "giphy.com" || url.hostname.endsWith(".giphy.com")) ? url.href : null;
  } catch {
    return null;
  }
}

interface RawGif {
  id?: unknown;
  title?: unknown;
  images?: Record<string, { url?: unknown; webp?: unknown; width?: unknown; height?: unknown } | undefined>;
}

export function parseGiphyResponse(json: unknown): GifHit[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const out: GifHit[] = [];
  for (const g of data as RawGif[]) {
    if (typeof g?.id !== "string" || !GifId.safeParse(g.id).success) continue;
    const img = g.images?.fixed_width_downsampled ?? g.images?.fixed_width;
    const preview = safePreviewUrl(img?.webp) ?? safePreviewUrl(img?.url);
    const w = Number(img?.width), h = Number(img?.height);
    if (!preview || !(w > 0) || !(h > 0)) continue;
    out.push({ id: g.id, title: typeof g.title === "string" ? g.title.slice(0, 200) : "", w, h, preview });
  }
  return out;
}

/** Trending when the query is empty. */
export async function searchGifs(query: string, signal?: AbortSignal, limit = 24): Promise<GifHit[]> {
  if (!gifsEnabled()) return [];
  const q = query.trim().slice(0, 50);
  const params = new URLSearchParams({ api_key: GIPHY_KEY, limit: String(limit), rating: "g" });
  if (q) params.set("q", q);
  const res = await fetch(`${API}/${q ? "search" : "trending"}?${params}`, { signal, referrerPolicy: "no-referrer", credentials: "omit" });
  if (!res.ok) throw new Error(`GIPHY ${res.status}`);
  return parseGiphyResponse(await res.json());
}
