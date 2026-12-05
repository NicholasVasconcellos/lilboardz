/** Color math and recent-colors storage for the full color picker. Pure, no DOM. */

export interface Hsv { h: number; s: number; v: number }

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** `#rrggbb` (lowercase) from loose input: "#abc", "abc", "AABBCC", "rgb(1, 2, 3)". Null if not a color. */
export function normalizeHex(input: string): string | null {
  const t = input.trim().toLowerCase();
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(t);
  if (rgb) {
    const c = rgb.slice(1, 4).map(Number);
    return c.every((n) => n <= 255) ? rgbToHex(c[0]!, c[1]!, c[2]!) : null;
  }
  const h = t.startsWith("#") ? t.slice(1) : t;
  if (/^[0-9a-f]{3}$/.test(h)) return `#${[...h].map((c) => c + c).join("")}`;
  if (/^[0-9a-f]{6}$/.test(h)) return `#${h}`;
  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** h in degrees [0, 360), s and v in [0, 1]. */
export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = hexToRgb(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const hh = (((h % 360) + 360) % 360) / 60;
  const sv = clamp01(s);
  const vv = clamp01(v);
  const c = vv * sv;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r, g, b] =
    hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = vv - c;
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * Hue and saturation for a point on the color wheel, relative to its center.
 * Hue 0 (red) points up and runs clockwise; saturation grows from the center to the rim.
 */
export function wheelToHs(dx: number, dy: number, radius: number): { h: number; s: number } {
  let h = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { h, s: clamp01(Math.hypot(dx, dy) / radius) };
}

/** Point on the color wheel (relative to its center) for a hue and saturation. */
export function hsToWheel(h: number, s: number, radius: number): { x: number; y: number } {
  const a = (h * Math.PI) / 180;
  return { x: Math.sin(a) * s * radius, y: -Math.cos(a) * s * radius };
}

export const MAX_RECENT = 12;

/** Recent custom colors with `hex` first (deduped, capped). */
export function pushRecent(list: readonly string[], hex: string): string[] {
  const h = normalizeHex(hex);
  if (!h) return [...list];
  return [h, ...list.filter((c) => c !== h)].slice(0, MAX_RECENT);
}

const RECENT_KEY = "ob.recentColors";

export function loadRecent(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): string[] {
  try {
    const raw = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    for (const v of raw) {
      const h = typeof v === "string" ? normalizeHex(v) : null;
      if (h && !out.includes(h)) out.push(h);
    }
    return out.slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function saveRecent(list: readonly string[], storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {
    /* private mode / quota: recents stay in memory */
  }
}
