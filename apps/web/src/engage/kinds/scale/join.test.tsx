import { afterEach, describe, expect, it } from "vitest";
import { RESPONSES_MAP, SCALE_PRESETS, type ResponseEnvelope } from "@open-board/schema/engage";
import { mountJoin } from "../../../join/testing";
import { byText, click } from "../../../test/render";

const def = {
  kind: "scale", title: "How was it?", anonymous: true, hideResults: false, presenterCanAnswer: false,
  statements: [{ id: "a", text: "Pace" }, { id: "b", text: "Content" }], ...SCALE_PRESETS.agree,
};
const mounted: Array<{ unmount(): void }> = [];
afterEach(() => mounted.splice(0).forEach((m) => m.unmount()));
const mount = (...a: Parameters<typeof mountJoin>) => {
  const j = mountJoin(...a);
  mounted.push(j);
  return j;
};
const radios = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>("input[type=radio]")];
const send = (host: HTMLElement) => byText(host, "Send") as HTMLButtonElement;

describe("scale on the join page", () => {
  it("Send waits for a rating, sends only rated statements; change answer; results; reset", () => {
    const j = mount({ activity: { def } });
    expect(j.h1()).toBe("How was it?");
    expect(send(j.host).disabled).toBe(true);
    click(radios(j.host)[3]!);
    expect(send(j.host).disabled).toBe(false);
    click(send(j.host));
    expect(j.h1()).toBe("Sent");
    const stored = [...j.doc.getMap(RESPONSES_MAP).values()] as ResponseEnvelope[];
    expect(stored.map((e) => e.data)).toEqual([{ ratings: { a: 4 } }]);

    // change: the form comes back with the sent value
    click(byText(j.host, "Change answer"));
    expect(radios(j.host)[3]!.checked).toBe(true);
    click(radios(j.host)[6]!);
    click(send(j.host));
    expect(([...j.doc.getMap(RESPONSES_MAP).values()] as ResponseEnvelope[]).map((e) => e.data)).toEqual([{ ratings: { a: 4, b: 2 } }]);

    // reset: a fresh form
    j.act(() => {
      j.engage.close(j.activityId);
      j.engage.reset(j.activityId);
      j.engage.open(j.activityId, def as never);
    });
    expect(j.h1()).toBe("How was it?");
    expect(radios(j.host).some((r) => r.checked)).toBe(false);
  });

  it("closed: the activity-closed screen", () => {
    const j = mount({ activity: { def } });
    j.act(() => j.engage.close(j.activityId));
    expect(j.text()).toContain("This activity is closed.");
  });
});
