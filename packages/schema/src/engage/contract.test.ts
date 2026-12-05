import { afterAll, beforeAll } from "vitest";
import { registerKind } from "./registry";
import { kindContract } from "./testing";
import { testKind } from "./testkind";

let un = () => {};
beforeAll(() => {
  un = registerKind(testKind);
});
afterAll(() => un());
kindContract(testKind);
