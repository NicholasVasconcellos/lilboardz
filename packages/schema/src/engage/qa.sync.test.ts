import { describe, expect, it, vi } from "vitest";
import "./kinds";
import { registerKind } from "./registry";
import { testKind } from "./testkind";
import { QaError, qaAsk, qaLive, qaVote, qaWithdraw, qaVoted } from "./qaDoc";
import { QaVoteData, qaKeys, qaKind, qaList, type QaResults } from "./qa";
import { ResponseEnvelope } from "./types";
import { createRig, recordIsValid } from "./testing";
import { bridgeOnce } from "./bridge";
import { RESPONSES_MAP } from "./constants";
import { stampAuth } from "./stampAuth";

const baseDef = { ...qaKind.defaults(), title: "Ask us" };

function live(over: Record<string, unknown> = {}) {
  const rig = createRig({ participants: 3, def: { ...baseDef, ...over } });
  rig.startSession();
  rig.open();
  return rig;
}
const snap = (rig: ReturnType<typeof createRig>) => (rig.record()!.results as { data: QaResults } | null)?.data ?? null;
const op = (rig: ReturnType<typeof createRig>, payload: Record<string, unknown>, host: "A" | "B" = "A") =>
  (host === "A" ? rig.hostA : rig.hostB).kindAction(rig.cardId, payload, rig.def());

describe("qa two-doc sync", () => {
  it("publish: participants see the open activity; it is a background activity (current stays null)", () => {
    const rig = live();
    for (const p of rig.parts) expect(p.activity(rig.cardId)?.state).toBe("open");
    expect(rig.hostA.session()!.current).toBeNull();
  });

  it("ask: all docs show it; the board snapshot has it after a bridge tick; record stays valid", () => {
    const rig = live();
    const { questionId, status } = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "When do we ship?", undefined);
    expect(status).toBe("live");
    for (const p of rig.parts) expect(qaLive(p, rig.cardId)!.questions.map((q) => q.id)).toEqual([questionId]);
    rig.bridge();
    expect(snap(rig)!.live[0]).toMatchObject({ id: questionId, text: "When do we ship?", votes: 0 });
    expect(recordIsValid(rig.record())).toBe(true);
  });

  it("concurrent upvotes while disconnected both count; toggling removes one", () => {
    const rig = live();
    const { questionId } = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Q1", undefined);
    rig.pause(1);
    rig.pause(2);
    qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, questionId, true);
    qaVote(rig.parts[2]!, rig.cardId, rig.keys[2]!, questionId, true);
    rig.resume(1);
    rig.resume(2);
    for (const p of [...rig.parts, rig.hostA]) expect(qaLive(p, rig.cardId)!.questions[0]!.votes).toBe(2);
    expect(qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, questionId, false)).toEqual({ votes: 1, upvoted: false });
    expect(qaVoted(rig.parts[1]!, rig.cardId, questionId, rig.keys[1]!)).toBe(false);
    rig.bridge();
    expect(snap(rig)!.live[0]!.votes).toBe(1);
  });

  it("concurrent asks and votes give the same order everywhere", () => {
    const rig = live();
    rig.parts.forEach((_, i) => rig.pause(i));
    const ids = rig.parts.map((p, i) => qaAsk(p, rig.cardId, rig.keys[i]!, `Question ${i}`, undefined, { now: 1000 + (i % 2) }).questionId);
    rig.parts.forEach((_, i) => rig.resume(i));
    qaVote(rig.parts[0]!, rig.cardId, rig.keys[0]!, ids[2]!, true);
    const orders = rig.parts.map((p) => qaList(qaLive(p, rig.cardId)!, "live", "top").map((q) => q.id));
    expect(new Set(orders.map((o) => o.join())).size).toBe(1);
    rig.bridge();
    expect(snap(rig)!.live.map((r) => r.id)).toEqual(orders[0]);
  });

  it("moderation: pending until approved; snapshot has the count only", () => {
    const rig = live({ moderation: true });
    const { questionId, status } = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Secret?", undefined);
    expect(status).toBe("pending");
    expect(qaList(qaLive(rig.parts[1]!, rig.cardId)!, "live", "top")).toHaveLength(0);
    expect(() => qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, questionId, true)).toThrow(QaError);
    rig.bridge();
    expect(snap(rig)!.counts.pending).toBe(1);
    expect(JSON.stringify(rig.record()!.results)).not.toContain("Secret");
    op(rig, { op: "approve", questionId });
    expect(qaList(qaLive(rig.parts[1]!, rig.cardId)!, "live", "top")).toHaveLength(1);
  });

  it("highlight, answer, hide, restore reach participants and the snapshot", () => {
    const rig = live();
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined, { now: 1 }).questionId;
    const b = qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "B", undefined, { now: 2 }).questionId;
    op(rig, { op: "highlight", questionId: a });
    expect(qaLive(rig.parts[2]!, rig.cardId)!.current).toBe(a);
    rig.bridge();
    expect(snap(rig)!.current!.id).toBe(a);
    op(rig, { op: "answer_next" });
    expect(qaLive(rig.parts[2]!, rig.cardId)!.current).toBe(b);
    op(rig, { op: "hide", questionId: b });
    rig.bridge();
    expect(snap(rig)).toMatchObject({ current: null, counts: { answered: 1, hidden: 1, live: 0 } });
    op(rig, { op: "restore", questionId: b });
    op(rig, { op: "restore", questionId: a });
    rig.bridge();
    expect(snap(rig)!.counts.live).toBe(2);
    expect(() => op(rig, { op: "highlight", questionId: "nope" })).toThrow(/unknown question/);
    op(rig, { op: "hide", questionId: a });
    expect(() => op(rig, { op: "highlight", questionId: a })).toThrow(/live/);
  });

  it("two facilitators set different statuses while apart: they converge", () => {
    const rig = live();
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    // hostA and hostB are docs 0 and 1 in the rig; pause/resume work on participants only, so
    // apply both writes and check every doc agrees.
    op(rig, { op: "answer", questionId: a }, "A");
    op(rig, { op: "hide", questionId: a }, "B");
    const st = rig.parts.map((p) => qaLive(p, rig.cardId)!.questions[0]!.status);
    expect(new Set([...st, qaLive(rig.hostA, rig.cardId)!.questions[0]!.status]).size).toBe(1);
  });

  it("withdraw removes the question and its votes; only the asker can", () => {
    const rig = live();
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, a, true);
    expect(() => qaWithdraw(rig.parts[1]!, rig.cardId, rig.keys[1]!, a)).toThrow(/own question/);
    qaWithdraw(rig.parts[0]!, rig.cardId, rig.keys[0]!, a);
    rig.bridge();
    expect(snap(rig)!.counts).toMatchObject({ total: 0, votes: 0 });
  });

  it("another foreground activity starting leaves the Q&A open; a second Q&A closes the first", () => {
    const un = registerKind(testKind);
    try {
      const rig = live();
      const poll = rig.addCard({ kind: "test", title: "Poll" });
      rig.hostA.open(poll, rig.def(poll) as never);
      expect(rig.parts[0]!.session()!.current).toBe(poll);
      expect(rig.parts[0]!.activity(rig.cardId)!.state).toBe("open");
      qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Still open?", undefined);
      const second = rig.addCard({ ...baseDef, title: "Second" });
      rig.hostA.open(second, rig.def(second) as never);
      expect(rig.parts[0]!.activity(rig.cardId)!.state).toBe("closed");
      expect(rig.parts[0]!.activity(poll)!.state).toBe("open");
    } finally {
      un();
    }
  });

  it("stop: asking is closed; answering after stop still reaches the snapshot", () => {
    const rig = live();
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    rig.hostA.close(rig.cardId);
    rig.bridge();
    expect(() => qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "Late", undefined)).toThrow(/not open/);
    expect(() => qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, a, true)).toThrow(/not open/);
    op(rig, { op: "answer", questionId: a });
    rig.bridge();
    expect(snap(rig)!.counts.answered).toBe(1);
    expect((rig.record()!.results as { state: string }).state).toBe("closed");
  });

  it("ops after stop see what the snapshot sees: a question written long after Stop can't be shown", () => {
    const rig = live();
    rig.hostA.close(rig.cardId);
    const closedAt = rig.hostA.activity(rig.cardId)!.closedAt!;
    // A peer writing directly to the doc, well after Stop.
    rig.parts[1]!.responses.set(`${rig.cardId}|${rig.keys[1]}|LateQuestion0001`, { rev: 0, at: closedAt + 60_000, data: { t: "q", text: "Sneaky" } });
    expect(() => op(rig, { op: "highlight", questionId: "LateQuestion0001" })).toThrow(/unknown question/);
    expect(() => op(rig, { op: "next" })).toThrow(/no live question/);
  });

  it("reset: revision bumps; an offline participant's old question is ignored", () => {
    const rig = live();
    qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Before", undefined);
    rig.pause(2);
    rig.hostA.close(rig.cardId);
    rig.bridge();
    rig.hostA.reset(rig.cardId);
    // the offline phone writes with the old revision
    rig.parts[2]!.responses.set(`${rig.cardId}|${rig.keys[2]}|old1`, { rev: 0, at: Date.now(), data: { t: "q", text: "Old" } });
    rig.resume(2);
    rig.open();
    rig.bridge();
    expect(snap(rig)!.counts.total).toBe(0);
  });

  it("hide results: the snapshot is unchanged; hidden flag set", () => {
    const rig = live();
    qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined);
    rig.bridge();
    const before = snap(rig);
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(snap(rig)).toEqual(before);
    expect((rig.record()!.results as { hidden: boolean }).hidden).toBe(true);
  });

  it("turning moderation on mid-session keeps live questions live (stamp); later ones wait", () => {
    const rig = live();
    qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Early", undefined);
    op(rig, { op: "stamp_live" });
    rig.setDef(rig.cardId, { ...rig.def(), moderation: true });
    rig.bridge();
    const later = qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "Later", undefined);
    expect(later.status).toBe("pending");
    rig.bridge();
    expect(snap(rig)!.counts).toMatchObject({ live: 1, pending: 1 });
  });

  it("ask errors: limit, duplicate, own upvote, upvotes off", () => {
    const rig = live({ maxPerPerson: 1 });
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Only one", undefined).questionId;
    expect(() => qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "only ONE", undefined)).toThrow(/already asked/);
    expect(() => qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Second", undefined)).toThrow(/limit/);
    expect(() => qaVote(rig.parts[0]!, rig.cardId, rig.keys[0]!, a, true)).toThrow(/own/);
    expect(() => qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "x".repeat(201), undefined)).toThrow(/longer than 200/);
    rig.setDef(rig.cardId, { ...rig.def(), upvotes: false });
    rig.bridge();
    expect(() => qaVote(rig.parts[1]!, rig.cardId, rig.keys[1]!, a, true)).toThrow(/upvotes are off/);
  });

  it("named def: name written unless asked anonymously", () => {
    const rig = live({ anonymous: false });
    qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Named", { name: "Ann", color: "#112233" });
    qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "Anon", { name: "Bob" }, { anonymous: true });
    const qs = qaLive(rig.hostA, rig.cardId)!.questions;
    expect(qs.find((q) => q.text === "Named")!.name).toBe("Ann");
    expect(qs.find((q) => q.text === "Anon")!.name).toBeUndefined();
  });
});

describe("qa signed moderation (#138)", () => {
  const auth = stampAuth("board-1");
  const sop = (rig: ReturnType<typeof createRig>, payload: Record<string, unknown>, now = Date.now()) =>
    rig.hostA.kindAction(rig.cardId, payload, rig.def(), now, auth);
  const statusOf = (s: ReturnType<typeof qaLive>, id: string) => s!.questions.find((q) => q.id === id)?.status;

  it("bridges trust only host-signed status and highlight entries; phones still read all", () => {
    const rig = live({ moderation: true });
    const mine = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Approve me", undefined).questionId;
    const other = qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "Good one", undefined).questionId;
    sop(rig, { op: "approve", questionId: other });
    const responses = rig.parts[0]!.doc.getMap<unknown>(RESPONSES_MAP);
    // Participant 0 approves their own question, hides another's and highlights their own.
    responses.set(`${rig.cardId}|mod|q|${mine}`, { rev: 0, at: Date.now(), data: { t: "mod", status: "live" } });
    responses.set(`${rig.cardId}|mod|q|${other}`, { rev: 0, at: Date.now(), data: { t: "mod", status: "hidden" } });
    responses.set(`${rig.cardId}|mod|hl|current`, { rev: 0, at: Date.now(), data: { t: "hl", id: mine } });
    // Phones (no key) see the forgery; the host does not.
    expect(statusOf(qaLive(rig.parts[2]!, rig.cardId), mine)).toBe("live");
    const host = qaLive(rig.hostA, rig.cardId, rig.def(), auth)!;
    expect(statusOf(host, mine)).toBe("pending");
    expect(statusOf(host, other)).toBe("pending"); // forged "hidden" replaced the signed "live": back to default
    expect(host.current).toBeNull();
    bridgeOnce(rig.board, rig.hostA, { auth });
    expect(snap(rig)!.counts).toMatchObject({ pending: 2, live: 0, hidden: 0 });
    expect(snap(rig)!.current).toBeNull();
    // Host ops write signed entries the bridge counts.
    sop(rig, { op: "approve", questionId: other });
    sop(rig, { op: "highlight", questionId: other });
    bridgeOnce(rig.board, rig.hostA, { auth });
    expect(snap(rig)!.counts).toMatchObject({ pending: 1, live: 1 });
    expect(snap(rig)!.current?.id).toBe(other);
  });

  it("a signed entry copied to another question, or edited, doesn't count", () => {
    const rig = live({ moderation: true });
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    const b = qaAsk(rig.parts[1]!, rig.cardId, rig.keys[1]!, "B", undefined).questionId;
    sop(rig, { op: "approve", questionId: a });
    const responses = rig.parts[1]!.doc.getMap<any>(RESPONSES_MAP);
    const signed = responses.get(`${rig.cardId}|mod|q|${a}`);
    expect(signed.data.sig).toMatch(/^[0-9a-f]{32}$/);
    responses.set(`${rig.cardId}|mod|q|${b}`, signed);
    responses.set(`${rig.cardId}|mod|q|${a}`, { ...signed, data: { ...signed.data, status: "answered" } });
    const host = qaLive(rig.hostA, rig.cardId, rig.def(), auth)!;
    expect(statusOf(host, a)).toBe("pending");
    expect(statusOf(host, b)).toBe("pending");
    // Another board's key accepts none.
    sop(rig, { op: "approve", questionId: a });
    expect(statusOf(qaLive(rig.hostA, rig.cardId, rig.def(), stampAuth("board-2")), a)).toBe("pending");
    expect(statusOf(qaLive(rig.hostA, rig.cardId, rig.def(), auth), a)).toBe("live");
  });

  it("fails closed when a participant deletes or corrupts the session", () => {
    const rig = live({ moderation: true });
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    const p0 = rig.parts[0]!;
    p0.doc.getMap<unknown>(RESPONSES_MAP).set(`${rig.cardId}|mod|q|${a}`, { rev: 0, at: 1, data: { t: "mod", status: "live" } });
    p0.doc.getMap<unknown>(RESPONSES_MAP).set(`${rig.cardId}|mod|hl|current`, { rev: 0, at: 1, data: { t: "hl", id: a } });
    for (const kill of [() => p0.doc.getMap("engage").delete("session"), () => p0.doc.getMap("engage").set("session", { id: "x|y" })]) {
      p0.doc.transact(kill);
      expect(rig.hostA.session()).toBeNull();
      const host = qaLive(rig.hostA, rig.cardId, rig.def(), auth)!;
      expect(statusOf(host, a)).toBe("pending");
      expect(host.current).toBeNull();
      expect(() => sop(rig, { op: "approve", questionId: a })).toThrow("no live session");
      expect((rig.hostA.responses.get(`${rig.cardId}|mod|q|${a}`) as any).data.sig).toBeUndefined();
    }
  });

  it("stamp_live signs live questions whose only status entry is forged", () => {
    const rig = live();
    const a = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "A", undefined).questionId;
    rig.parts[0]!.doc.getMap<unknown>(RESPONSES_MAP).set(`${rig.cardId}|mod|q|${a}`, { rev: 0, at: 1, data: { t: "mod", status: "live" } });
    sop(rig, { op: "stamp_live" });
    expect((rig.hostA.responses.get(`${rig.cardId}|mod|q|${a}`) as any).data.sig).toMatch(/^[0-9a-f]{32}$/);
    rig.setDef(rig.cardId, { ...rig.def(), moderation: true });
    expect(statusOf(qaLive(rig.hostA, rig.cardId, rig.def(), auth), a)).toBe("live");
  });
});

describe("qa read cost (#171)", () => {
  it("repeat reads reuse parsed envelopes per stored value; votes skip zod", () => {
    const rig = live();
    const pub = rig.hostA.activity(rig.cardId)!;
    rig.hostA.doc.transact(() => {
      for (let i = 0; i < 200; i++) {
        rig.hostA.responses.set(`${rig.cardId}|asker${i}|q${i}`, { rev: pub.revision, at: 1000 + i, data: { t: "q", text: `Question ${i}` } });
        for (let v = 0; v < 20; v++) rig.hostA.responses.set(qaKeys.vote(rig.cardId, `q${i}`, `voter${v}`), { rev: pub.revision, at: 2000, data: { t: "up" } });
      }
    });
    const phone = rig.parts[0]!; // remote doc: values arrive decoded from Yjs updates
    const first = qaLive(phone, rig.cardId)!;
    expect(first.questions).toHaveLength(200);
    expect(first.questions.every((q) => q.votes === 20)).toBe(true);

    const env = vi.spyOn(ResponseEnvelope, "safeParse");
    const vote = vi.spyOn(QaVoteData, "safeParse");
    try {
      expect(qaLive(phone, rig.cardId)).toEqual(first);
      expect(env).not.toHaveBeenCalled();
      expect(vote).not.toHaveBeenCalled();
      // A new write is a new stored value: only that one is parsed.
      rig.hostA.responses.set(qaKeys.vote(rig.cardId, "q0", "voterX"), { rev: pub.revision, at: 2001, data: { t: "up" } });
      expect(qaLive(phone, rig.cardId)!.questions.find((q) => q.id === "q0")!.votes).toBe(21);
      expect(env).toHaveBeenCalledTimes(1);
      expect(vote).not.toHaveBeenCalled();
    } finally {
      env.mockRestore();
      vote.mockRestore();
    }
  });

  it("the structural vote check rejects what QaVoteData rejects", () => {
    const rig = live();
    const { questionId } = qaAsk(rig.parts[0]!, rig.cardId, rig.keys[0]!, "Q1", undefined);
    const rev = rig.hostA.activity(rig.cardId)!.revision;
    const bad: unknown[] = [{ t: "down" }, ["up"], "up", null, {}];
    bad.forEach((data, i) => rig.parts[1]!.responses.set(qaKeys.vote(rig.cardId, questionId, `bad${i}`), { rev, at: 1, data }));
    rig.parts[1]!.responses.set(qaKeys.vote(rig.cardId, questionId, "good"), { rev, at: 1, data: { t: "up" } });
    for (const d of bad) expect(QaVoteData.safeParse(d).success).toBe(false);
    expect(qaLive(rig.hostA, rig.cardId)!.questions[0]!.votes).toBe(1);
  });
});
