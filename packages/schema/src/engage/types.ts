/** Shared engage types. Pure; no yjs. */
import { z } from "zod";
import { Author, HEX, KEY, time } from "../text";
import { ShapeIdRef } from "../comments";
import { BOARD_ID_RE } from "../room";
import { MAX_ACTIVITY_TITLE, MAX_PARTICIPANT_NAME, MAX_RESPONDENTS, MAX_RESULTS_BYTES, MAX_REVISION, MAX_SESSION_TITLE } from "./constants";

z.config({ jitless: true });

const key = z.string().regex(KEY);
const rev = z.number().int().min(0).max(MAX_REVISION);

/** Fields every def has. Kinds extend this object. */
export const CommonDef = z.object({
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
  anonymous: z.boolean().default(true),
  /** Initial value of the live Hide/Show toggle. */
  hideResults: z.boolean().default(false),
  presenterCanAnswer: z.boolean().default(false),
});
export type CommonDef = z.infer<typeof CommonDef>;
/** A def as stored on the board: a kind plus anything. Checked with `isStorableDef` / `parseDef`. */
export type StoredDef = { kind: string } & Record<string, unknown>;
/** A parsed def of a known kind. */
export type AnyDef = CommonDef & { kind: string } & Record<string, unknown>;

/** One participant's stored value. `data` is checked by the kind's `response` schema. */
export const ResponseEnvelope = z.object({
  rev,
  /** Participant clock: ordering only, never trusted. */
  at: time,
  name: z.string().min(1).max(MAX_PARTICIPANT_NAME).optional(),
  color: z.string().regex(HEX).optional(),
  data: z.unknown(),
});
export interface ResponseEnvelope<R = unknown> {
  rev: number;
  at: number;
  name?: string;
  color?: string;
  data: R;
}

export const EngageSession = z.object({
  /** Session id (not the engage id: snapshots carry it onto the board). */
  id: key,
  title: z.string().max(MAX_SESSION_TITLE),
  by: Author,
  startedAt: time,
  endedAt: time.nullable(),
  /** Foreground activity on devices. */
  current: ShapeIdRef.nullable(),
  reactions: z.boolean().default(true),
});
export type EngageSession = z.infer<typeof EngageSession>;

export const PublishedActivity = z.object({
  /** Checked with parseDef(). For kinds with `toPublic`, the redacted def. */
  def: z.unknown(),
  state: z.enum(["open", "closed"]),
  openedAt: time,
  closedAt: time.nullable(),
  hideResults: z.boolean(),
  revision: rev,
  /** Kinds with `toPublic`: true once the host revealed the full def (00, 5.4). */
  revealed: z.boolean().default(false),
});
export type PublishedActivity = z.infer<typeof PublishedActivity>;

/** What the bridge writes to the board record (`results` field of the activity shape). */
export const ActivitySnapshot = z.object({
  /** EngageSession.id the numbers came from. */
  session: key,
  rev,
  state: z.enum(["open", "closed"]),
  hidden: z.boolean(),
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** The kind's `results` schema, or null. Checked at use time with parseResults(). */
  data: z.unknown(),
  revealed: z.boolean().optional(),
});
export type ActivitySnapshot = z.infer<typeof ActivitySnapshot>;

/** Snapshot as stored on a board record: size-capped data. */
export const StoredSnapshot = ActivitySnapshot.refine(
  (s) => s.data === undefined || (JSON.stringify(s.data) ?? "").length <= MAX_RESULTS_BYTES,
  "results too large",
);

/** Board doc, collab map key "engage". */
export const EngageLink = z.object({
  engageId: z.string().regex(BOARD_ID_RE),
  sessionId: key,
  by: Author,
  startedAt: time,
});
export type EngageLink = z.infer<typeof EngageLink>;

/** Engage doc awareness: role and participant key only. */
export const EngageAwareness = z.object({ r: z.enum(["h", "p"]), k: key });
export type EngageAwareness = z.infer<typeof EngageAwareness>;
