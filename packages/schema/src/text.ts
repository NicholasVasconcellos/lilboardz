/**
 * Small yjs-free helpers shared by collab, comments and engage:
 * text cleaning, key and color patterns, the author shape.
 */
import { z } from "zod";

z.config({ jitless: true });

/** Stable per-browser (or per-agent) keys, voter keys, participant keys. Never contains "|". */
export const KEY = /^[A-Za-z0-9_:-]{1,64}$/;
export const HEX = /^#[0-9a-f]{6}$/i;
/** Wall-clock milliseconds. */
export const time = z.number().int().min(0).max(8.64e15);

/** Strip control, bidi-override and bidi-mark (LRM, RLM, ALM) characters, trim, cut by code points. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  const clean = v.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f‪-‮⁦-⁩]/g, "").trim();
  return [...clean].slice(0, max).join("").trim();
}

export const Author = z.object({
  /** Stable per-browser (or per-agent) key; not secret, only for "is this mine". */
  key: z.string().regex(KEY),
  name: z.string().min(1).max(64),
  color: z.string().regex(HEX),
  isAgent: z.boolean().optional(),
});
export type Author = z.infer<typeof Author>;
