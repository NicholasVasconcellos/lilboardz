/**
 * Q&A reads and participant writes on an engage doc (plan 09, 5). Used by the join page,
 * the board's Questions panel and the MCP server. Facilitator writes go through
 * `EngageDoc.kindAction` (`QaOp`).
 */
import { randomId } from "../ids";
import { KEY } from "../text";
import type { EngageDoc } from "./doc";
import { DENY_SEAL, type StampAuth } from "./stampAuth";
import { parseDef } from "./registry";
import { QA_UP, canAsk, cleanQuestion, qaCollect, qaKeys, type QaAskCheck, type QaDef, type QaState } from "./qa";
import type { PublishedActivity, ResponseEnvelope } from "./types";

export interface QaLive extends QaState {
  def: QaDef;
  pub: PublishedActivity;
  open: boolean;
}

/**
 * Live Q&A state of a published `qa` activity, or null. `boardDef` wins over the published def.
 * Bridges pass `auth`: then only signed moderation entries count. With `auth` but no valid
 * session (a participant can delete or corrupt it) nothing can be verified: no `mod` entry counts.
 */
export function qaLive(engage: EngageDoc, id: string, boardDef?: unknown, auth?: StampAuth): QaLive | null {
  const pub = engage.activity(id);
  if (!pub) return null;
  const bd = boardDef === undefined ? null : parseDef(boardDef);
  const pd = parseDef(pub.def);
  const def = (bd?.kind === "qa" ? bd : pd?.kind === "qa" ? pd : null) as QaDef | null;
  if (!def) return null;
  const c = engage.collect(id, { def });
  if (!c) return null;
  const sess = auth ? engage.session() : null;
  const seal = !auth ? undefined : sess ? auth.seal(sess.id, id) : DENY_SEAL;
  const s = qaCollect(def, c.responses, c.extra, { revision: pub.revision, closedAt: pub.closedAt, seal });
  return { ...s, def, pub, open: pub.state === "open" };
}

/** Does this participant's vote key exist (current revision)? */
export function qaVoted(engage: EngageDoc, id: string, qid: string, pk: string): boolean {
  const pub = engage.activity(id);
  const v = engage.responses.get(qaKeys.vote(id, qid, pk)) as Partial<ResponseEnvelope> | undefined;
  return !!pub && !!v && v.rev === pub.revision;
}

/** Every question entry this participant has (any status), for the item cap. */
export const qaItemCount = (engage: EngageDoc, id: string, pk: string) => engage.myResponses(id, pk).length;

export class QaError extends Error {
  constructor(readonly code: QaAskCheck | "not_open" | "unknown" | "own" | "upvotes_off" | "not_live" | "not_yours", message: string) {
    super(message);
  }
}

/** Long enough to tell "too long" from "fits" without cutting first. */
const QA_MAX_RAW = 100_000;

const ASK_MSG: Record<Exclude<QaAskCheck, "ok">, string> = {
  closed: "the Q&A is not open",
  empty: "question is empty",
  duplicate: "you already asked this",
  limit: "per-person question limit reached; answered ones free a slot",
  full: "this Q&A is full",
  wait: "wait a moment before asking again",
};

/** Ask a question. Returns the new id and its status. Throws QaError. */
export function qaAsk(
  engage: EngageDoc,
  id: string,
  pk: string,
  text: string,
  who: { name?: string; color?: string } | undefined,
  o: { anonymous?: boolean; now?: number; lastAskAt?: number | null } = {},
): { questionId: string; status: "live" | "pending" } {
  const s = qaLive(engage, id);
  if (!s) throw new QaError("not_open", "the Q&A is not open");
  const now = o.now ?? Date.now();
  if ([...cleanQuestion(text, QA_MAX_RAW)].length > s.def.maxLength) throw new QaError("limit", `question is longer than ${s.def.maxLength} characters`);
  const c = canAsk(s.def, s, { open: s.open, participantKey: pk, text, now, lastAskAt: o.lastAskAt, allItems: qaItemCount(engage, id, pk) });
  if (c !== "ok") throw new QaError(c, ASK_MSG[c]);
  const questionId = randomId();
  engage.respond(id, pk, { t: "q", text: cleanQuestion(text, s.def.maxLength) }, o.anonymous ? undefined : who, { itemId: questionId, now });
  return { questionId, status: s.def.moderation ? "pending" : "live" };
}
/** Add or remove this participant's upvote. Returns the new count. Throws QaError. */
export function qaVote(engage: EngageDoc, id: string, pk: string, qid: string, on: boolean, now = Date.now()): { votes: number; upvoted: boolean } {
  const s = qaLive(engage, id);
  if (!s || !s.open) throw new QaError("not_open", "the Q&A is not open");
  if (!s.def.upvotes) throw new QaError("upvotes_off", "upvotes are off for this Q&A");
  if (!KEY.test(pk) || !KEY.test(qid)) throw new QaError("unknown", "unknown question");
  const q = s.questions.find((x) => x.id === qid);
  if (!q) throw new QaError("unknown", "unknown question");
  if (q.author === pk) throw new QaError("own", "you can't upvote your own question");
  if (q.status !== "live") throw new QaError("not_live", "only live questions can be upvoted");
  const k = qaKeys.vote(id, qid, pk);
  const had = qaVoted(engage, id, qid, pk);
  if (on !== had) {
    const env: ResponseEnvelope = { rev: s.pub.revision, at: now, data: { t: QA_UP } };
    engage.doc.transact(() => (on ? engage.responses.set(k, env) : engage.responses.delete(k)), engage.origin);
  }
  const voters = new Set(s.votersOf.get(qid) ?? []);
  if (on) voters.add(pk);
  else voters.delete(pk);
  return { votes: voters.size, upvoted: on };
}

/** Withdraw one's own question (deletes the key; votes and status become ignored orphans). */
export function qaWithdraw(engage: EngageDoc, id: string, pk: string, qid: string): void {
  const s = qaLive(engage, id);
  if (!s) throw new QaError("not_open", "the Q&A is not published");
  const q = s.questions.find((x) => x.id === qid);
  const mine = engage.myResponses(id, pk).some((e) => e.key === `${pk}|${qid}`);
  if (!mine) throw new QaError(q ? "not_yours" : "unknown", q ? "you can only withdraw your own question" : "unknown question");
  engage.retract(id, pk, qid);
}
