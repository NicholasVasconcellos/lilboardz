const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function randomId(len = 16): string {
  // Rejection sampling: 256 % 62 != 0, so plain modulo would bias the first 8 chars.
  const limit = 256 - (256 % ID_ALPHABET.length); // 248
  let s = "";
  while (s.length < len) {
    const bytes = new Uint8Array(len * 2);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit) s += ID_ALPHABET[b % ID_ALPHABET.length];
      if (s.length === len) break;
    }
  }
  return s;
}
