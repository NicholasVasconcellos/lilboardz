import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { wordcloudKind, type WordCloudDef } from "@open-board/schema/engage";
import { mountJoin } from "../../../join/testing";
import { byText, click, type } from "../../../test/render";

let mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
  mounted.forEach((m) => m.unmount());
  mounted = [];
});
const mount = (over: Partial<WordCloudDef> = {}) => {
  const j = mountJoin({ activity: { def: { ...wordcloudKind.defaults(), ...over } as never } });
  mounted.push(j);
  return j;
};
const input = (j: ReturnType<typeof mount>) => j.host.querySelector<HTMLInputElement>(".ob-wc-input")!;
const add = (j: ReturnType<typeof mount>, text: string) => {
  type(input(j), text);
  act(() => input(j).form!.requestSubmit());
};
const chips = (j: ReturnType<typeof mount>) => [...j.host.querySelectorAll(".ob-wc-chip span")].map((s) => s.textContent);
const mine = (j: ReturnType<typeof mount>) => j.engage.myResponses(j.activityId, j.client.key)[0]?.env.data as { words: string[] } | undefined;

describe("word cloud join page", () => {
  it("question, helper line, labeled input and counter", () => {
    const j = mount();
    expect(j.h1()).toBe("What word comes to mind?");
    expect(j.text()).toContain("Up to 3 words");
    expect(input(j).getAttribute("aria-label")).toBe("What word comes to mind?");
    type(input(j), "hello");
    expect(j.text()).toContain("5/30");
    const one = mount({ maxPerPerson: 1 });
    expect(one.text()).toContain("One word");
  });

  it("add, chips, announce; Send writes the words; Sent", () => {
    const j = mount();
    expect((byText(j.host, "Send") as HTMLButtonElement).disabled).toBe(true);
    add(j, "Teamwork");
    expect(chips(j)).toEqual(["Teamwork"]);
    expect(input(j).value).toBe("");
    expect(j.host.querySelector('[role="status"]')!.textContent).toBe("Added: Teamwork. 2 left.");
    click(byText(j.host, "Send"));
    expect(mine(j)).toEqual({ words: ["Teamwork"] });
    expect(j.h1()).toBe("Sent");
  });

  it("empty, duplicate, comma paste with overflow, limit and remove", () => {
    const j = mount();
    add(j, "  ...  ");
    expect(j.host.querySelector('[role="alert"]')!.textContent).toBe("Type a word first.");
    add(j, "fast");
    add(j, "FAST!");
    expect(j.host.querySelector('[role="alert"]')!.textContent).toBe("You already sent that.");
    add(j, "fun, free, extra");
    expect(chips(j)).toEqual(["fast", "fun", "free"]);
    expect(j.host.querySelector('[role="alert"]')!.textContent).toBe("Only 2 more fit, so the rest were left out.");
    expect(input(j)).toBeNull();
    expect(j.text()).toContain("That's all 3.");
    click(j.host.querySelector('button[aria-label="Remove fun"]'));
    expect(chips(j)).toEqual(["fast", "free"]);
    expect(input(j)).not.toBeNull();
  });

  it("too long without separators shows the length message", () => {
    const j = mount();
    add(j, "x".repeat(31));
    expect(j.host.querySelector('[role="alert"]')!.textContent).toBe("Keep it under 30 characters.");
    add(j, "ok, " + "y".repeat(40));
    expect(chips(j)).toEqual(["ok", "y".repeat(30)]);
    expect(j.host.querySelector('[role="alert"]')!.textContent).toBe("Long words were cut to 30 characters.");
  });

  it("Change answer brings the chips back", () => {
    const j = mount();
    add(j, "a");
    click(byText(j.host, "Send"));
    click(byText(j.host, "Change answer"));
    expect(chips(j)).toEqual(["a"]);
  });

  it("results: cloud with role img and label, list with counts, words as text", () => {
    const j = mount();
    add(j, "<img src=x onerror=alert(1)>");
    click(byText(j.host, "Send"));
    j.act(() => j.engage.respond(j.activityId, "other", { words: ["<img src=x onerror=alert(1)>", "b"] }));
    // results throttle: reopen a fresh client
    j.reload();
    const svg = j.host.querySelector('svg[role="img"]');
    expect(svg?.getAttribute("aria-label")).toMatch(/^Word cloud, 2 words$/);
    const list = [...j.host.querySelectorAll('ol[aria-label="Words"] li')].map((l) => l.textContent);
    expect(list[0]).toBe("<img src=x onerror=alert(1)> (2)");
    expect(j.host.querySelector("img")).toBeNull();
    click(byText(j.host, "List"));
    expect(j.host.querySelector('svg[role="img"]')).toBeNull();
  });

  it("hidden results: host message", () => {
    const j = mount({ hideResults: true });
    j.act(() => j.engage.setHidden(j.activityId, true));
    add(j, "a");
    click(byText(j.host, "Send"));
    expect(j.text()).toContain("The host will show the results.");
    expect(j.host.querySelector('svg[role="img"]')).toBeNull();
  });

  it("closed: closed message", () => {
    const j = mount();
    j.act(() => j.engage.close(j.activityId));
    expect(j.text()).toContain("This activity is closed.");
    expect(input(j)).toBeNull();
  });
});
