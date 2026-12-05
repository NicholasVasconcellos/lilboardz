/** Engage (audience activities) limits and doc keys. Pure; no yjs. */
export const ENGAGE_MAP = "engage"; // engage doc: session info
export const ACTIVITIES_MAP = "activities"; // engage doc: published activities
export const RESPONSES_MAP = "responses"; // engage doc: responses
// reactions: REACTIONS_ARRAY ("reactions") from collab.ts, same schema and MAX_REACTIONS cap

export const MAX_ACTIVITY_TITLE = 200;
export const MAX_SESSION_TITLE = 80;
export const MAX_PARTICIPANT_NAME = 32; // same as MAX_USER_NAME
export const MAX_ACTIVITIES = 50; // published activities read per session
export const MAX_ACTIVITY_KEYS_READ = 1000; // activity entries checked per read, invalid ones included
export const MAX_RESPONDENTS = 200; // participants counted per activity
export const MAX_ITEMS_PER_PARTICIPANT = 20; // upper bound for multi-item kinds
export const MAX_RESPONSE_BYTES = 4096; // JSON length of one envelope
export const MAX_DEF_BYTES = 16_384; // JSON length of a def
export const MAX_RESULTS_BYTES = 65_536; // JSON length of snapshot.data
export const MAX_RESPONSE_KEYS_READ = 50_000; // keys of one activity read (sorted by key, first ones kept)
export const MAX_REVISION = 1_000_000;
export const MAX_ENGAGE_DOC_BYTES = 5_000_000; // host warns above this
export const MAX_EXPORT_STICKIES = 200;
export const BRIDGE_INTERVAL_MS = 1000;
export const CLOSE_SETTLE_MS = 400; // wait before the final snapshot after close
export const KIND_RE = /^[a-z][a-z0-9]{1,23}$/;
export const ACTIVITY_MIN_W = 280;
export const ACTIVITY_MIN_H = 200;
export const ACTIVITY_DEFAULT_W = 480;
export const ACTIVITY_DEFAULT_H = 360;
export const JOINCARD_MIN = 200;
export const JOINCARD_DEFAULT_W = 360;
export const JOINCARD_DEFAULT_H = 420;
/** Extra entries (facilitator state, stamps, Q&A upvotes) read per activity besides responses. */
export const MAX_EXTRA_ENTRIES = 20_000;
/**
 * Reserved first key segment for facilitator state: `${activityId}|mod|...` (00, 5.4).
 * Never counted as a participant. Kinds may reserve more segments (`reservedKeys`).
 */
export const MOD_SEGMENT = "mod";
