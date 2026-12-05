import { afterEach, describe, expect, it, vi } from "vitest";
import { removeBoard, touchBoard } from "@open-board/schema";
import { library } from "../store/library";
import { forgetOpenBoard } from "./Sidebar";

const ID = "deletedBoard123";
const listed = () => library().get().boards.some((b) => b.id === ID);

describe("deleting the open board", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps it out of the library until it has been left, then tracks normally again", () => {
    vi.useFakeTimers();
    location.hash = ID;
    library().update((l) => touchBoard(l, ID, { name: "Doomed" }));
    forgetOpenBoard(ID);
    library().update((l) => removeBoard(l, ID));
    // Late meta sync from the still-open board must not list it again.
    library().update((l) => touchBoard(l, ID, { name: "Doomed", touch: true }));
    expect(listed()).toBe(false);

    location.hash = "someOtherBoard1";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    library().update((l) => touchBoard(l, ID, { name: "Doomed" }));
    expect(listed()).toBe(false);
    vi.advanceTimersByTime(2500);
    library().update((l) => touchBoard(l, ID, { name: "Back" }));
    expect(listed()).toBe(true);
  });
});
