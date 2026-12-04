/** Only these link protocols may be rendered or opened from board content. */
const ALLOWED = new Set(["http:", "https:", "mailto:"]);

/** Returns a safe absolute URL string, or null if the link must not be used. */
export function safeLinkHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  return ALLOWED.has(url.protocol) ? url.href : null;
}

/** Attributes for any <a> built from board content. */
export const EXTERNAL_LINK_ATTRS = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;
