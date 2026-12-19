/**
 * The no-op `test` kind: proves the framework end to end and is the reference
 * implementation for kind authors. Not registered by itself: tests register it,
 * and the web app registers it only in `vite dev`.
 */
import { z } from "zod";
import { MAX_RESPONDENTS } from "./constants";
import type { ActivityKind } from "./registry";
import { CommonDef } from "./types";

export const TEST_OPTIONS = 3;
export const TestDef = CommonDef.extend({ kind: z.literal("test") });
export type TestDef = z.infer<typeof TestDef>;
export const TestResponse = z.object({ pick: z.number().int().min(0).max(TEST_OPTIONS - 1) });
export type TestResponse = z.infer<typeof TestResponse>;
export const TestResults = z.object({
  counts: z.array(z.number().int().min(0).max(MAX_RESPONDENTS)).length(TEST_OPTIONS),
});
export type TestResults = z.infer<typeof TestResults>;

export const testKind: ActivityKind<TestDef, TestResponse, TestResults> = {
  kind: "test",
  label: "Test activity",
  def: TestDef,
  response: TestResponse,
  results: TestResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "anonymous", "hideResults", "presenterCanAnswer"],
  defaults: () => TestDef.parse({ kind: "test", title: "Test question" }),
  aggregate: (_def, rs) => {
    const counts = Array.from({ length: TEST_OPTIONS }, () => 0);
    for (const r of rs) counts[r.env.data.pick]!++;
    return { counts };
  },
  exportRows: (_def, s) => s.counts.map((n, i) => ({ text: `Option ${i + 1}`, value: n })),
  examples: {
    def: { kind: "test", title: "Pick one", anonymous: true, hideResults: false, presenterCanAnswer: false },
    responses: [{ pick: 0 }, { pick: 2 }],
  },
};
