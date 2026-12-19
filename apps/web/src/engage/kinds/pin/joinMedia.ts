/**
 * A pin picture from the engage doc as a `blob:` URL, for participants (plan 11, 7). The bytes are
 * checked with `checkMedia` (size, type, dimensions, hash) before a Blob is made; the URL is
 * revoked on unmount or when the picture changes. No import from the app or the canvas.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { checkMedia } from "@open-board/schema/engage/media";
import { type PinImageRef } from "@open-board/schema/engage/pin";
import type { EngageMediaSource } from "../types";

export const SLOW_PICTURE_MS = 15_000;
export type PictureState = { state: "loading" | "slow" | "bad" | "none" } | { state: "ready"; url: string };

const noop = () => () => {};

export function usePicture(media: EngageMediaSource | undefined, ref: PinImageRef | null): PictureState {
  const raw = useSyncExternalStore(media?.subscribe ?? noop, () => (ref && media ? media.get(ref.id) : undefined));
  const [slow, setSlow] = useState(false);
  const ok = !!ref && raw !== undefined && checkMedia(ref, raw);
  const [url, setUrl] = useState<{ id: string; bytes: unknown; url: string } | null>(null);

  useEffect(() => {
    if (!ref || !ok) return;
    const u = URL.createObjectURL(new Blob([raw as BlobPart], { type: ref.mime }));
    setUrl({ id: ref.id, bytes: raw, url: u });
    return () => URL.revokeObjectURL(u);
  }, [ref?.id, ref?.mime, ok, raw]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSlow(false);
    if (!ref) return;
    const t = setTimeout(() => setSlow(true), SLOW_PICTURE_MS);
    return () => clearTimeout(t);
  }, [ref?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ref) return { state: "none" };
  if (raw !== undefined && !ok) return { state: "bad" };
  if (ok && url && url.id === ref.id && url.bytes === raw) return { state: "ready", url: url.url };
  return { state: slow ? "slow" : "loading" };
}
