import { describe, it, expect } from "vitest";
import { runPerCell } from "./perCellParallel";

const defer = () => { let resolve; const p = new Promise((r) => { resolve = r; }); return { p, resolve }; };
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe("runPerCell", () => {
  it("different cells are written at the same time; results in input order", async () => {
    const gates = { M: defer(), L: defer(), XL: defer() };
    const started = [];
    const out = runPerCell(["M", "L", "XL"], (s) => s, async (s) => { started.push(s); await gates[s].p; return { ok: true, size: s }; });
    await tick();
    expect(started).toEqual(["M", "L", "XL"]);           // all three on the wire at once
    gates.XL.resolve(); gates.M.resolve(); gates.L.resolve();
    expect((await out).map((r) => r.size)).toEqual(["M", "L", "XL"]);
  });

  it("the same cell twice runs one after the other, in order", async () => {
    const g1 = defer();
    const started = [];
    const out = runPerCell([{ k: "a", n: 1 }, { k: "a", n: 2 }], (x) => x.k, async (x) => { started.push(x.n); if (x.n === 1) await g1.p; return { ok: true, n: x.n }; });
    await tick();
    expect(started).toEqual([1]);
    g1.resolve();
    expect((await out).map((r) => r.n)).toEqual([1, 2]);
    expect(started).toEqual([1, 2]);
  });

  it("never more than the limit at once", async () => {
    let live = 0, peak = 0;
    await runPerCell([1, 2, 3, 4, 5, 6, 7, 8, 9], (n) => n, async () => { live++; peak = Math.max(peak, live); await tick(); live--; return { ok: true }; }, { concurrency: 3 });
    expect(peak).toBe(3);
  });

  it("a thrown write is a failed result, never a lost one", async () => {
    const out = await runPerCell(["M", "L"], (s) => s, async (s) => { if (s === "L") throw new Error("offline"); return { ok: true }; });
    expect(out).toEqual([{ ok: true }, { ok: false, reason: "write_failed", error: "offline" }]);
  });

  it("nothing to do", async () => {
    expect(await runPerCell([], (x) => x, async () => ({ ok: true }))).toEqual([]);
  });
});
