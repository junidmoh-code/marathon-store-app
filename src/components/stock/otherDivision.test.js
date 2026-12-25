import { describe, it, expect } from "vitest";
import { otherDivisionOf, readOtherDivision } from "./otherDivision.js";
import { DEFAULT_NETWORK } from "../../utils/networkRegistry";

describe("the other division", () => {
  it("Marathon sees Concrete and Concrete sees Marathon; Central is in neither", () => {
    const fromPe = otherDivisionOf(DEFAULT_NETWORK, "marathon-pe"), fromConcrete = otherDivisionOf(DEFAULT_NETWORK, "concrete");
    expect(fromPe.n).toBe(1); expect(fromConcrete.n).toBe(2);
    for (const d of [fromPe, fromConcrete]) expect(d.locations.map((l) => l.id)).not.toContain("central");
    expect(fromPe.locations.some((l) => fromConcrete.locations.find((x) => x.id === l.id))).toBe(false);
    expect(otherDivisionOf(DEFAULT_NETWORK, "nowhere")).toBeNull();
  });
  it("reads one cell per location, for that product and size only, and shows who has it", async () => {
    const d = { n: 1, locations: [{ id: "concrete", name: "Concrete" }, { id: "hub3", name: "Hub 3" }, { id: "marathon-pine", name: "Pine" }] }, asked = [];
    const r = await readOtherDivision(d, "p1", "8", async (p) => { asked.push(p); if (p.includes("hub3")) throw new Error("denied"); return p.includes("concrete") ? { qty: 3 } : { qty: -2 }; });
    expect(asked).toHaveLength(3);
    expect(asked.every((p) => p.split("/").length === 4 && p.includes("/p1/"))).toBe(true);
    expect(r).toEqual({ total: 3, places: [{ id: "concrete", name: "Concrete", qty: 3 }] });
  });
  it("nothing asked, nothing read", async () => {
    let n = 0; const read = async () => { n += 1; return null; };
    expect((await readOtherDivision(null, "p", "8", read)).total).toBe(0);
    expect((await readOtherDivision({ locations: [{ id: "a" }] }, "p", null, read)).total).toBe(0);
    expect(n).toBe(0);
  });
});
