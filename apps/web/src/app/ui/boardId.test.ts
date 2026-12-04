import { afterEach, describe, expect, it } from "vitest";
import { createBoardId } from "@open-board/schema";
import { readBoardId } from "./App";

const setHash = (h: string) => history.replaceState(null, "", `/app/${h}`);

describe("readBoardId", () => {
  afterEach(() => setHash(""));

  it("keeps a valid board id", () => {
    const id = createBoardId();
    setHash(`#${id}`);
    expect(readBoardId()).toBe(id);
    expect(location.hash).toBe(`#${id}`);
  });

  it.each(["", "#", "#%E0%A4%A", "#%", "#<script>", "#short", `#${"a".repeat(23)}`, "#abc%20def%20ghi%20jklmn"])(
    "replaces %s with a new board id",
    (hash) => {
      setHash(hash);
      const id = readBoardId();
      expect(id).toMatch(/^[A-Za-z0-9]{22}$/);
      expect(location.hash).toBe(`#${id}`);
    },
  );
});
