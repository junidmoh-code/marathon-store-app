import { readFileSync } from "node:fs"; import { describe, expect, it, vi } from "vitest";
import { mayPair, refusePairing } from "./till";
import { consumePairingHash } from "../btHandoff/handoff.js";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const page = (hash) => { const location = { hash, pathname: "/", search: "?a=1" }; return { location, history: { replaceState: vi.fn(() => { location.hash = ""; }) }, setTimeout: (f) => f(), alert: vi.fn() }; };

describe("the new app and the till", () => {
  it("a pairing link is refused, said so, and nothing is stored", () => {
    const w = page("#bt-pair=abc&shop=marathon-pe"), storage = { setItem: vi.fn(), getItem: () => null };
    expect(mayPair()).toBe(false); expect(refusePairing(w)).toBe(true);
    expect(w.history.replaceState).toHaveBeenCalledWith(null, "", "/?a=1"); expect(w.alert).toHaveBeenCalledTimes(1);
    expect(w.alert.mock.calls[0][0]).toContain("Nothing was changed on this tablet");   // true for a tablet that is already paired too
    expect(consumePairingHash(w.location, w.history, storage)).toBe(null); expect(storage.setItem).not.toHaveBeenCalled();
  });
  it("other links are left alone, and so is pairing once it has passed", () => {
    const other = page("#card-assign=1"), later = page("#bt-pair=abc");
    expect(refusePairing(other)).toBe(false); expect(other.location.hash).toBe("#card-assign=1");
    expect(refusePairing(later, true)).toBe(false); expect(later.location.hash).toBe("#bt-pair=abc");
  });
  it("it runs before the start, and the order screen sends nothing by opening", () => {
    const first = read("./main.jsx").match(/^import .*$/m)[0];
    expect(first).toBe('import "./till.js";');
    const shop = read("./screens/shop.jsx");
    expect(shop).toContain('{mayPair() && <BtHandoffStatus />}'); expect(shop.match(/<BtHandoffStatus/g)).toHaveLength(1);
  });
  it("a tablet paired in today's app is still told that an order did not arrive: one note, never two", () => {
    const app = read("./App.jsx");
    expect(app.match(/<BtHandoffStatus/g)).toHaveLength(1); expect(app).toMatch(/\{!mayPair\(\) && [^{}]*<BtHandoffStatus \/>\}/);
  });
});
