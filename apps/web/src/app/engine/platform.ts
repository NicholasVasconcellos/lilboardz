import { detectPlatform, type KeyPlatform } from "@open-board/schema/keymap";

let forced: KeyPlatform | null = null;

/** Tests force a platform; null goes back to detection. */
export function setPlatformForTests(p: KeyPlatform | null): void {
  forced = p;
}

/** "mac" on Mac/iPhone/iPad, "other" elsewhere. */
export function platform(): KeyPlatform {
  return forced ?? (typeof navigator === "undefined" ? "other" : detectPlatform(navigator));
}

export function isMac(): boolean {
  return platform() === "mac";
}
