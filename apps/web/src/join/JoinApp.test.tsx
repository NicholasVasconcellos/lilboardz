import { act } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { CommonDef, registerKind, RESPONSES_MAP, type ResponseEnvelope } from "@open-board/schema/engage";
import { testKind } from "@open-board/schema/engage/testkind";
import { joinKinds } from "../engage/kinds/join";
import { testJoin } from "../engage/kinds/test/Participant";
import { readEngageIdFromHash } from "../sync/room";
import { createShapeId } from "@open-board/schema";
import { byText, click, type } from "../test/render";
import { mountJoin } from "./testing";

const fixedDef = CommonDef.extend({ kind: z.literal("testfixed") });
const fixedKind = { ...testKind, kind: "testfixed", def: fixedDef, canChange: false, defaults: () => fixedDef.parse({ kind: "testfixed", title: "Fixed" }) };

const multiDef = CommonDef.extend({ kind: z.literal("testmulti") });
const multiKind = { ...testKind, kind: "testmulti", def: multiDef, keys: "multi" as const, maxItems: () => 3, defaults: () => multiDef.parse({ kind: "testmulti", title: "Many" }) };

const anon = { kind: "test", title: "Pick one", anonymous: true, hideResults: false, presenterCanAnswer: false };
const named = { ...anon, title: "Who are you", anonymous: false };

let off: Array<() => void> = [];
let mounted: Array<{ unmount(): void }> = [];
const mount = (...a: Parameters<typeof mountJoin>) => {
  const j = mountJoin(...a);
  mounted.push(j);
  return j;
};

beforeAll(() => {
  off = [registerKind(testKind), registerKind(fixedKind), joinKinds.register(testJoin), joinKinds.register({ ...testJoin, kind: "testfixed" }), registerKind(multiKind), joinKinds.register({ ...testJoin, kind: "testmulti" })];
});
afterAll(() => off.forEach((f) => f()));
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const option = (host: HTMLElement, n: number) => byText(host, `Option ${n}`)!;
const responses = (j: ReturnType<typeof mountJoin>) =>
  [...j.doc.getMap(RESPONSES_MAP).entries()] as Array<[string, ResponseEnvelope]>;

describe("join page screens", () => {
  it("no hash: J0", () => {
    expect(readEngageIdFromHash("")).toBeNull();
    expect(readEngageIdFromHash("#short")).toBeNull();
    const j = mount({ engageId: null });
    expect(j.h1s()).toEqual(["This join link is not valid"]);
    expect(j.text()).toContain("Ask the host for a new link, or scan the QR code again.");
  });

  it("footer links the privacy policy, on a bad link too", () => {
    const j = mount({ engageId: null });
    const a = j.host.querySelector<HTMLAnchorElement>(".ob-join-foot a")!;
    expect(a.textContent).toBe("Privacy");
    expect(a.getAttribute("href")).toBe("https://github.com/NicholasVasconcellos/lilboardz/blob/main/docs/legal/PRIVACY.md");
    expect(a.rel).toContain("noopener");
  });

  it("valid hash, empty doc: J1, the slow line after 8 s, J2 after 20 s, Try again retries", () => {
    const j = mount();
    expect(j.h1()).toBe("Connecting");
    expect(j.text()).not.toContain("Still looking for the session.");
    advance(8000);
    expect(j.text()).toContain("Still looking for the session. Check your connection.");
    advance(12000);
    expect(j.h1()).toBe("Can't reach this session");
    expect(j.text()).toContain("Try another network (for example mobile data instead of office Wi-Fi) and try again.");
    const retry = vi.spyOn(j.client, "retry");
    click(byText(j.host, "Try again"));
    expect(retry).toHaveBeenCalledOnce();
    expect(j.h1()).toBe("Connecting");
  });

  it("session without a current activity: J4 with the reactions bar; reactions off hides it", () => {
    const j = mount({ session: { title: "Team sync" } });
    expect(j.h1()).toBe("You're in");
    expect(j.text()).toContain("Waiting for the host to start an activity.");
    expect(j.text()).toContain("Team sync");
    const bar = j.host.querySelector('[aria-label="Send a reaction"]')!;
    expect(bar.querySelectorAll("button")).toHaveLength(6);
    click(j.host.querySelector('[aria-label="Thumbs up"]'));
    expect(j.doc.getArray("reactions").length).toBe(1);
    j.act(() => j.engage.setReactions(false));
    expect(j.host.querySelector('[aria-label="Send a reaction"]')).toBeNull();
  });

  it("session title from the doc is cleaned at render (bidi marks, overrides, control chars)", () => {
    const j = mount({ session: { title: "Team sync" } });
    j.act(() => j.engage.session_.set("session", { ...j.engage.session()!, title: "\u200fTeam\u202e \u061csync\u200e\u0007" }));
    expect(j.host.querySelector(".ob-join-title")!.textContent).toBe("Team sync");
  });

  it("anonymous activity: J5 without a name prompt", () => {
    const j = mount({ activity: { def: anon } });
    expect(j.h1()).toBe("Pick one");
    expect(j.text()).toContain("Your answer is anonymous.");
    expect(byText(j.host, "Send")).not.toBeNull();
  });

  it("named activity without a stored name: J3, validation, cleaning, then J5", () => {
    const j = mount({ activity: { def: named } });
    expect(j.h1()).toBe("What's your name?");
    const input = j.host.querySelector("input")!;
    expect(input.getAttribute("autocomplete")).toBe("nickname");
    expect(input.getAttribute("maxlength")).toBe("32");
    expect(input.getAttribute("enterkeyhint")).toBe("done");
    expect(j.host.querySelector(`label[for="${input.id}"]`)?.textContent).toBe("Name");
    expect(j.text()).toContain("The host sees this name next to your answers.");
    click(byText(j.host, "Continue"));
    expect(j.text()).toContain("Enter a name");
    type(input, "  An\u0007a‮ ");
    click(byText(j.host, "Continue"));
    expect(j.client.getView().name).toBe("Ana");
    expect(j.h1()).toBe("Who are you");
    expect(j.text()).toContain("Answering as Ana");
    expect(byText(j.host, "Change")).not.toBeNull();
  });

  it("stored name: J3 is skipped", () => {
    const j = mount({ activity: { def: named }, name: "Bo" });
    expect(j.h1()).toBe("Who are you");
    expect(j.text()).toContain("Answering as Bo");
  });

  it("Send is disabled until the kind reports a value; Send writes the answer and shows Sent", () => {
    const j = mount({ activity: { def: anon }, name: "Bo" });
    const send = byText(j.host, "Send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    click(option(j.host, 2));
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(false);
    click(byText(j.host, "Send"));
    expect(j.h1()).toBe("Sent");
    const rs = responses(j);
    expect(rs).toHaveLength(1);
    const [key, env] = rs[0]!;
    expect(key).toBe(`${j.activityId}|${j.client.key}`);
    expect(env.rev).toBe(0);
    expect(env.data).toEqual({ pick: 1 });
    expect(env.name).toBeUndefined();
  });

  it("named answers carry the name", () => {
    const j = mount({ activity: { def: named }, name: "Bo" });
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    expect(responses(j)[0]![1].name).toBe("Bo");
  });

  it("Change answer returns to J5 with the old value; hidden when the kind can't change", () => {
    const j = mount({ activity: { def: anon } });
    click(option(j.host, 3));
    click(byText(j.host, "Send"));
    click(byText(j.host, "Change answer"));
    expect(j.h1()).toBe("Pick one");
    expect(option(j.host, 3).getAttribute("aria-pressed")).toBe("true");
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(false);
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    expect(responses(j)[0]![1].data).toEqual({ pick: 0 });

    const k = mount({ activity: { def: { ...anon, kind: "testfixed" } } });
    click(option(k.host, 1));
    click(byText(k.host, "Send"));
    expect(k.h1s()).toContain("Sent");
    expect(byText(k.host, "Change answer")).toBeNull();
  });

  it("Change answer on a multi-answer kind replaces that answer instead of adding one (#90)", () => {
    const j = mount({ activity: { def: { ...anon, kind: "testmulti" } } });
    click(option(j.host, 3));
    click(byText(j.host, "Send"));
    expect(responses(j)).toHaveLength(1);
    const key = responses(j)[0]![0];
    click(byText(j.host, "Change answer"));
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    expect(responses(j)).toHaveLength(1);
    expect(responses(j)[0]![0]).toBe(key);
    expect(responses(j)[0]![1].data).toEqual({ pick: 0 });
  });

  it("results on J6 when not hidden; the hidden line when hidden; toggling switches live", () => {
    const j = mount({ activity: { def: anon } });
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    advance(1000);
    const list = () => j.host.querySelector('[aria-label="Results"]');
    expect(list()?.textContent).toContain("Option 1 1");
    j.act(() => j.engage.setHidden(j.activityId, true));
    expect(list()).toBeNull();
    expect(j.text()).toContain("The host will show the results.");
    j.act(() => j.engage.setHidden(j.activityId, false));
    expect(list()).not.toBeNull();
    expect(j.text()).not.toContain("The host will show the results.");
  });

  it("host closes: J7, Send is gone", () => {
    const j = mount({ activity: { def: anon } });
    j.act(() => j.engage.close(j.activityId));
    expect(j.h1()).toBe("Pick one");
    expect(j.text()).toContain("This activity is closed.");
    expect(byText(j.host, "Send")).toBeNull();
  });

  it("host resets: toast and back to J5; the old answer is not shown as mine", () => {
    const j = mount({ activity: { def: anon } });
    click(option(j.host, 2));
    click(byText(j.host, "Send"));
    j.act(() => {
      j.engage.close(j.activityId);
      j.engage.reset(j.activityId);
      j.engage.open(j.activityId, anon);
    });
    expect(j.text()).toContain("The host restarted this activity. Please answer again.");
    expect(j.h1()).toBe("Pick one");
    expect(option(j.host, 2).getAttribute("aria-pressed")).toBe("false");
    expect(j.client.getView().mine).toEqual([]);
    advance(6000);
    expect(j.text()).not.toContain("The host restarted this activity.");
  });

  it("the next activity opens live", () => {
    const j = mount({ activity: { def: anon } });
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    j.act(() => void j.engage.open(createShapeId(), { ...anon, title: "Second question" }));
    expect(j.h1()).toBe("Second question");
    expect(byText(j.host, "Send")).not.toBeNull();
  });

  it("session ends: J8", () => {
    const j = mount({ activity: { def: anon } });
    j.act(() => j.engage.endSession());
    expect(j.h1s()).toEqual(["This session has ended"]);
    expect(j.text()).toContain("Thanks for joining.");
  });

  it("offline: banner, Send still works, and a close before reconnecting adds the warning", () => {
    const j = mount({ activity: { def: anon } });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(j.text()).toContain("You're offline. Your answer is saved and will be sent when you're back online.");
    click(option(j.host, 1));
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(false);
    click(byText(j.host, "Send"));
    expect(j.h1()).toBe("Sent");
    expect(j.client.getView().pendingOffline).toBe(true);
    j.act(() => j.engage.close(j.activityId));
    expect(j.text()).toContain("This activity closed while you were offline. Your answer may not be counted.");
    // The warning survives a reload (#92).
    j.reload();
    expect(j.text()).toContain("This activity closed while you were offline. Your answer may not be counted.");
  });

  it("focus moves to the single h1 on each screen change", () => {
    const j = mount({ session: true });
    const check = () => {
      expect(j.host.querySelectorAll("h1")).toHaveLength(1);
      expect(document.activeElement).toBe(j.host.querySelector("h1"));
    };
    check();
    j.act(() => void j.engage.open(j.activityId, anon));
    check();
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    check();
    j.act(() => j.engage.close(j.activityId));
    check();
    j.act(() => j.engage.endSession());
    check();
    expect(j.host.querySelector('[aria-live="polite"]')).not.toBeNull();
  });

  it("reload returns to J6", () => {
    const j = mount({ activity: { def: anon } });
    click(option(j.host, 1));
    click(byText(j.host, "Send"));
    const key = j.client.key;
    j.reload();
    expect(j.client.key).toBe(key);
    expect(j.h1()).toBe("Sent");
  });

  it("unknown kind: a waiting-style screen asking to reload", () => {
    const j = mount({ activity: { def: { kind: "future", title: "New thing" } } });
    expect(j.h1()).toBe("You're in");
    expect(j.text()).toContain("This activity needs a newer version. Reload the page.");
  });

  it("the name button edits and removes the name", () => {
    const j = mount({ activity: { def: named }, name: "Bo" });
    click(j.host.querySelector('[aria-label="Your name"]'));
    expect(j.h1()).toBe("Your name");
    click(byText(j.host, "Remove name"));
    expect(j.client.getView().name).toBeNull();
    expect(j.h1()).toBe("What's your name?");
  });
});
