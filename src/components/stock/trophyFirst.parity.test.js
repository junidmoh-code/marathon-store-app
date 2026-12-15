import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { trophyFirstSize } from "./trophyFirst";

const body = (p) => { const s = readFileSync(p, "utf8"); return s.slice(s.indexOf("// ── BEGIN SHARED BODY"), s.indexOf("// ── END SHARED BODY")); };

describe("trophyFirst — one shared body (intake pop-up + Missing Products Solve)", () => {
  it("the functions copy and the store-app copy are the same text", () => {
    const root = join(__dirname, "../../..");
    const a = body(join(root, "functions/lib/trophy-first.cjs")), b = body(join(root, "src/components/stock/trophyFirst.js"));
    expect(a.length).toBeGreaterThan(200);
    expect(a).toBe(b);
  });
  it("Junid's examples, policy 2 each: 1 → T1, 2 → T1 P1, 3 → T2 P1, 4 → T2 P2, 10 → T2 P2", () => {
    expect(trophyFirstSize(1, 2, 2)).toEqual({ trophy: 1, pine: 0 });
    expect(trophyFirstSize(2, 2, 2)).toEqual({ trophy: 1, pine: 1 });
    expect(trophyFirstSize(3, 2, 2)).toEqual({ trophy: 2, pine: 1 });
    expect(trophyFirstSize(4, 2, 2)).toEqual({ trophy: 2, pine: 2 });
    expect(trophyFirstSize(10, 2, 2)).toEqual({ trophy: 2, pine: 2 });
  });
  it("a policy that is not 2 is used as it stands; a side that wants nothing gets nothing", () => {
    expect(trophyFirstSize(15, 1, 5)).toEqual({ trophy: 1, pine: 5 });
    expect(trophyFirstSize(3, 1, 5)).toEqual({ trophy: 1, pine: 2 });
    expect(trophyFirstSize(3, 0, 2)).toEqual({ trophy: 0, pine: 2 });
    expect(trophyFirstSize(0, 2, 2)).toEqual({ trophy: 0, pine: 0 });
  });
});
