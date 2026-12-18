import { describe, expect, it } from "vitest";
import { listKinds } from "@open-board/schema/engage";
import { joinKinds } from "./join";
import { LAZY_JOIN_KINDS } from "./lazyJoin";

describe("lazyJoin loaders", () => {
  it("cover every production kind and every join UI (else the join page says 'needs a newer version')", () => {
    const prod = listKinds().map((k) => k.kind).filter((k) => k !== "test");
    expect([...LAZY_JOIN_KINDS].sort()).toEqual([...prod].sort());
    expect(joinKinds.list().map((u) => u.kind).filter((k) => k !== "test").sort()).toEqual([...prod].sort());
  });
});
