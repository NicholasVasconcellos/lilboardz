import { describe, expect, it } from "vitest";
import { exitUrl, openTour, readTourParam, tourUrl } from "./route";

const known = (id: string) => id === "move-around";

describe("tutorial route", () => {
  it("reads ?tour=, unknown id becomes menu, absent is null", () => {
    expect(readTourParam("?tour=move-around", known)).toBe("move-around");
    expect(readTourParam("?tour=menu", known)).toBe("menu");
    expect(readTourParam("?tour=nope", known)).toBe("menu");
    expect(readTourParam("?tour=%3Cb%3E", known)).toBe("menu");
    expect(readTourParam("?tour=", known)).toBe("menu");
    expect(readTourParam("", known)).toBeNull();
    expect(readTourParam("?item=shape:abc", known)).toBeNull();
  });

  it("keeps the hash in tour and exit URLs", () => {
    const loc = { pathname: "/app/", search: "", hash: "#board123" };
    expect(tourUrl("menu", loc)).toBe("/app/?tour=menu#board123");
    expect(exitUrl({ ...loc, search: "?tour=menu" })).toBe("/app/#board123");
    expect(exitUrl({ pathname: "/app/", search: "?tour=menu", hash: "" })).toBe("/app/");
  });

  it("does not eat ?item=", () => {
    const loc = { pathname: "/app/", search: "?item=shape%3Aabc", hash: "#b" };
    expect(tourUrl("move-around", loc)).toBe("/app/?item=shape%3Aabc&tour=move-around#b");
    expect(exitUrl({ ...loc, search: "?item=shape%3Aabc&tour=menu" })).toBe("/app/?item=shape%3Aabc#b");
  });

  it("openTour to the page already shown adds no history entry", () => {
    history.replaceState(null, "", "/app/#b");
    const n = history.length;
    openTour("menu");
    expect(location.search).toBe("?tour=menu");
    expect(history.length).toBe(n + 1);
    openTour("menu");
    expect(history.length).toBe(n + 1);
    openTour("move-around");
    expect(history.length).toBe(n + 2);
    expect(location.hash).toBe("#b");
  });
});
