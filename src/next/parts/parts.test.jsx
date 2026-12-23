// LongList's arithmetic, NumberField's reading, the leave guard (S145-REDESIGN).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anchorAt, drift, keepAnchor, layoutList, rowAt, visibleRange } from "./listmath";
import { editNumber, numberError, numberText, parseNumber, stepNumber } from "./number";
import { addGuard, anyDirty, currentAsk, hostAsk, mayLeave } from "./leave";
import { isUpdateBusy } from "../../update/updateChecker";

const rows = (n, p = "r") => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}` })); const id = (x) => x.id;
describe("LongList arithmetic", () => {
  it("places rows by their measured height, others by the estimate", () => {
    const m = layoutList([{ items: rows(4) }], id, new Map([["r1", 100]]), 50);
    expect(m.tops).toEqual([0, 50, 150, 200]); expect(m.total).toBe(250);
  });
  it("counts section headers, closed sections and the gap between blocks", () => {
    const m = layoutList([{ label: "A", items: rows(2, "a") }, { label: "B", open: false, items: rows(9, "b") }, { label: "C", items: rows(1, "c") }], id, new Map(), 60, 44, 10);
    expect(m.keys).toEqual(["a0", "a1", "c0"]); expect(m.secs.map((s) => [s.top, s.bottom])).toEqual([[0, 164], [174, 218], [228, 332]]); expect(m.tops[2]).toBe(272);
  });
  it("draws only what touches the glass", () => {
    const m = layoutList([{ items: rows(10000) }], id, new Map(), 50);
    expect(visibleRange(m, 1000, 1800)).toEqual([20, 36]); expect(visibleRange(m, 1001, 1801)).toEqual([20, 37]); expect(visibleRange(m, -500, 100)).toEqual([0, 2]); expect(visibleRange(m, 1e9, 2e9)).toEqual([10000, 10000]);
    expect(rowAt(m, 499999)).toBe(9999); expect(visibleRange(layoutList([{ items: [] }], id, new Map()), 0, 900)).toEqual([0, 0]);
  });
  it("two rows with one key are both there", () => { expect(layoutList([{ items: [{ id: 1 }, { id: 1 }, { id: 1 }] }], id, new Map()).keys).toEqual(["1", "1~2", "1~3"]); });
  it("what is looked at stays when rows above turn out taller", () => {
    const s = [{ items: rows(100) }], sizes = new Map(), was = layoutList(s, id, sizes, 50); const a = anchorAt(was, 1010, 1010); expect(a).toEqual({ key: "r20", offset: -10 });
    sizes.set("r3", 80); sizes.set("r30", 500); expect(drift(layoutList(s, id, sizes, 50), a, 1010)).toBe(30);   // r30 is below: it does not count
  });
  it("what is looked at stays when rows arrive, leave, or when it left itself", () => {
    const list = rows(50), was = layoutList([{ items: list }], id, new Map(), 50), a = anchorAt(was, 500, 500);
    const more = layoutList([{ items: [{ id: "new" }, ...list] }], id, new Map(), 50); expect(drift(more, keepAnchor(more, was, a), 500)).toBe(50);
    const gone = layoutList([{ items: list.filter((x) => x.id !== "r10") }], id, new Map(), 50); expect(keepAnchor(gone, was, a)).toEqual({ key: "r11", offset: 0 }); expect(drift(gone, keepAnchor(gone, was, a), 500)).toBe(0);
    const short = layoutList([{ items: list.slice(0, 5) }], id, new Map(), 50); expect(keepAnchor(short, was, a).key).toBe("r4"); expect(keepAnchor(layoutList([{ items: [] }], id, new Map()), was, a)).toBe(null);
  });
});

describe("NumberField", () => {
  const v = (t, o) => { const r = parseNumber(t, o); return r.ok ? r.value : "refused"; };
  it("empty is not zero", () => { expect(v("")).toBe(null); expect(v("  ")).toBe(null); expect(v("0")).toBe(0); expect(numberText(null)).toBe(""); expect(numberText(0)).toBe("0"); expect(v(".", { money: true })).toBe(null); });
  it("whole numbers refuse a part of one instead of dropping the point", () => { for (const t of ["1.5", "1,5", "12a", "--1", "-3", "1e3"]) expect(v(t)).toBe("refused"); expect(v("1 234")).toBe(1234); expect(v("1,234")).toBe(1234); expect(v("-3", { negative: true })).toBe(-3); expect(v("9999999999")).toBe("refused"); });
  it("reads money as people write it", () => {
    const m = { money: true }; expect(v("1 234,50", m)).toBe(1234.5); expect(v("1,234.50", m)).toBe(1234.5); expect(v("1.234,50", m)).toBe(1234.5); expect(v("R 99", m)).toBe(99); expect(v("1,234", m)).toBe(1234); expect(v("0,1", m)).toBe(0.1); expect(v(".5", m)).toBe(0.5); expect(v("12.", m)).toBe(12);
    for (const t of ["12.345", "1.2.3", "1,2,3"]) expect(v(t, m)).toBe("refused"); expect(numberText(12.5, m)).toBe("12.50");
  });
  it("typing: a comma is the point, a third decimal is refused, a paste is read whole", () => {
    const m = { money: true }; let t = ""; for (const c of "1,234") t = editNumber(t + c, t, m)?.text ?? t; expect(t).toBe("1.23");
    expect(editNumber("1.5", "")).toBe(null); expect(editNumber("1 499,90", "", m)).toEqual({ text: "1499.90", value: 1499.9 }); expect(editNumber("", "7")).toEqual({ text: "", value: null });
  });
  it("steps from empty, stays in its limits, adds cents exactly", () => {
    expect(stepNumber(null, 1)).toBe(1); expect(stepNumber(null, -1)).toBe(0); expect(stepNumber(0, -1)).toBe(0); expect(stepNumber(5, 1, { max: 5 })).toBe(5); expect(stepNumber(0.1, 1, { step: 0.2, money: true })).toBe(0.3);
    expect(numberError(null, { min: 1 })).toBe(null); expect(numberError(0, { min: 1 })).toBe("At least 1"); expect(numberError(31, { max: 30 })).toBe("At most 30");
  });
});

describe("the leave guard", () => {
  let off; const made = []; const guard = (screen, onDiscard) => { const g = addGuard({ screen, onDiscard, words: () => ({ title: "T", message: "M", leaveText: "Discard" }) }); made.push(g); return g; };
  beforeEach(() => { off = hostAsk(); }); afterEach(() => { currentAsk()?.stay(); made.splice(0).forEach((g) => g.off()); off(); });
  it("clean work goes at once; other screens' work is not asked about", () => { const go = vi.fn(); expect(mayLeave([4], go)).toBe(true); guard(7); expect(mayLeave([4], go)).toBe(true); expect(go).not.toHaveBeenCalled(); });
  it("asks once, stays on Keep Editing, and still guards", () => { const go = vi.fn(); guard(7); expect(mayLeave([7], go)).toBe(false); expect(currentAsk().title).toBe("T"); currentAsk().stay(); expect(currentAsk()).toBe(null); expect(go).not.toHaveBeenCalled(); expect(mayLeave([7], go)).toBe(false); });
  it("Discard goes, without asking again on the way, and says whose work went", () => { const drop = vi.fn(), go = vi.fn(() => { expect(mayLeave([7], () => {})).toBe(true); }); guard(7, drop); mayLeave([7], go); currentAsk().leave(); expect(go).toHaveBeenCalledWith(["7"]); expect(drop).toHaveBeenCalledTimes(1); expect(anyDirty()).toBe(false); expect(mayLeave([7], go)).toBe(true); });
  it("covers a detail beside its list, but not screen 12 for screen 1", () => { guard("12:3"); expect(mayLeave([1], () => {})).toBe(true); expect(mayLeave([12], () => {})).toBe(false); });
  it("holds back an app update until every form is clean", () => { expect(isUpdateBusy()).toBe(false); const a = guard(1), b = guard(2); expect(isUpdateBusy()).toBe(true); a.off(); expect(isUpdateBusy()).toBe(true); b.release(); expect(isUpdateBusy()).toBe(false); });
  it("after saving it goes without asking", () => { const g = guard(7); g.release(); expect(mayLeave([7], () => {})).toBe(true); });
});
