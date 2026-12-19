import { describe, expect, it } from "vitest";
import { scan } from "./scan";

describe("scan", () => {
  it("splits name and comma args with offsets", () => {
    const line = "#swimlane vertical, Design, Build";
    const s = scan(line);
    expect(s.name).toBe("swimlane");
    expect(s.nameSpan).toEqual({ start: 1, end: 9 });
    expect(s.hasSpaceAfterName).toBe(true);
    expect(s.args.map((t) => t.value)).toEqual(["vertical", "Design", "Build"]);
    for (const t of s.args) expect(line.slice(t.start, t.end)).toBe(t.raw);
    expect(line.slice(s.args[1]!.start, s.args[1]!.end)).toBe("Design");
    expect(s.errors).toEqual([]);
  });

  it("accepts / as sigil and reports the sigil span", () => {
    const s = scan("  /kanban");
    expect(s.sigil).toEqual({ start: 2, end: 3 });
    expect(s.name).toBe("kanban");
    expect(s.args).toEqual([]);
  });

  it("quoted token keeps commas and escapes", () => {
    const s = scan('#stickies "a, b", "say \\"hi\\"", "x\\ny"');
    expect(s.args.map((t) => t.value)).toEqual(["a, b", 'say "hi"', "x\ny"]);
    expect(s.args.every((t) => t.quoted)).toBe(true);
    expect(s.errors).toEqual([]);
  });

  it("backslash-comma in a bare token is a literal comma", () => {
    const s = scan("#stickies one\\, two, three");
    expect(s.args.map((t) => t.value)).toEqual(["one, two", "three"]);
  });

  it("unterminated quote is an error but still yields a token", () => {
    const line = '#stickies "abc, def';
    const s = scan(line);
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0]!.end).toBe(line.length);
    expect(s.args).toHaveLength(1);
    expect(s.args[0]!.value).toBe("abc, def");
  });

  it("trailing comma yields an empty final token", () => {
    const line = "#swimlane a, ";
    const s = scan(line);
    expect(s.args.map((t) => t.value)).toEqual(["a", ""]);
    expect(s.args[1]!.start).toBe(line.length);
  });

  it("key=value is split only for unquoted tokens", () => {
    const s = scan('#kanban title = Plan, "a=b", cards="2"');
    expect(s.args[0]!.key).toBe("title");
    expect(s.args[0]!.value).toBe("Plan");
    expect(s.args[1]!.key).toBeUndefined();
    expect(s.args[1]!.value).toBe("a=b");
    expect(s.args[2]!.key).toBe("cards");
    expect(s.args[2]!.quoted).toBe(true);
  });

  it("line over 2000 chars is one error, no tokens", () => {
    const s = scan("#stickies " + "a,".repeat(1000));
    expect(s.errors).toHaveLength(1);
    expect(s.args).toEqual([]);
  });

  it("never throws on 2000 random strings", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const chars = ['"', "\\", ",", "=", " ", "#", "/", "a", "Z", "3", "é", "😀", "\n", "-", "x"];
    for (let n = 0; n < 2000; n++) {
      let s = "";
      const len = Math.floor(rnd() * 40);
      for (let i = 0; i < len; i++) s += chars[Math.floor(rnd() * chars.length)];
      const r = scan(s);
      for (const t of r.args) {
        expect(t.start).toBeLessThanOrEqual(t.end);
        expect(t.end).toBeLessThanOrEqual(s.length);
      }
    }
  });
});
