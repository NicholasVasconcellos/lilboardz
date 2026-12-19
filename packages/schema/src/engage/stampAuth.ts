/**
 * Bridge stamp authentication (plan 08 review). Participants can write any key of the engage
 * doc, so a bridge stamp (quiz answer time) carries an HMAC that only board members can make:
 * the key is derived from the board id, which the audience never gets (00, 3.1). Bridges (web
 * host, MCP) sign and verify; phones have no key and read stamps for display only.
 */
import { digest } from "lib0/hash/sha256";

/** Hex chars kept from the HMAC-SHA256 (128 bits). */
export const STAMP_SIG_HEX = 32;
export const STAMP_SIG_RE = /^[0-9a-f]{32}$/;

/** Signs and checks stamp fields for one activity of one session. */
export interface StampSeal {
  sign(parts: ReadonlyArray<string | number>): string;
  verify(parts: ReadonlyArray<string | number>, sig: unknown): boolean;
}

/** Verifies nothing, signs nothing: for a bridge read with no session to bind a seal to. */
export const DENY_SEAL: StampSeal = {
  sign() {
    throw new Error("no live session");
  },
  verify: () => false,
};

/** A bridge's stamp key (one per board). */
export interface StampAuth {
  seal(sessionId: string, activityId: string): StampSeal;
}

const BLOCK = 64;
const enc = new TextEncoder();

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function hmac(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const k = new Uint8Array(BLOCK);
  k.set(key.length > BLOCK ? digest(key) : key);
  const ipad = k.map((b) => b ^ 0x36);
  const opad = k.map((b) => b ^ 0x5c);
  return digest(concat(opad, digest(concat(ipad, msg))));
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Exposed for tests: HMAC-SHA256 as hex. */
export const hmacSha256Hex = (key: Uint8Array, msg: string) => hex(hmac(key, enc.encode(msg)));

/** The stamp key for a board. Same derivation in every bridge, so co-hosts verify each other. */
export function stampAuth(boardId: string): StampAuth {
  const key = digest(enc.encode("open-board:engage-stamp:v1:" + boardId));
  return {
    seal(sessionId, activityId) {
      const sign = (parts: ReadonlyArray<string | number>) =>
        hmacSha256Hex(key, JSON.stringify([sessionId, activityId, ...parts])).slice(0, STAMP_SIG_HEX);
      return {
        sign,
        verify(parts, sig) {
          if (typeof sig !== "string" || !STAMP_SIG_RE.test(sig)) return false;
          const want = sign(parts);
          let diff = 0;
          for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
          return diff === 0;
        },
      };
    },
  };
}
