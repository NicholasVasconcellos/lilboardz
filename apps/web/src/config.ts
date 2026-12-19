/** Product name lives here only, so a rename is one edit. */
export const APP_NAME = "Lil Boardz";
export const REPO_URL = "https://github.com/NicholasVasconcellos/lilboardz";
export const LICENSE = "MIT";
/** Sent to Figma as `embed-host` (their embed API requires an id for the embedding site). */
export const EMBED_HOST_ID = "lilboardz";
/** false = only built-in providers open live; other links open in a new tab. Must match the CSP switch in vite.config.ts. */
// `env` is undefined outside Vite (tsx scripts import this file).
export const EMBED_ANY_URL = import.meta.env?.VITE_EMBED_ANY_URL !== "false";
