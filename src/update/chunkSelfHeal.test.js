import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { healIfStale, isStaleChunkError, healAllowed, HEAL_KEY, HEAL_GAP_MS } from "./chunkSelfHeal";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const ver = (v) => vi.fn(async () => ({ ok: true, json: async () => ({ version: v }) }));
const STALE = new Error("Failed to fetch dynamically imported module: https://marathon-club.web.app/assets/bootstrap-OLD12345.js");

describe("a phone on an old build whose lazy file was replaced by a deploy", () => {
  it("recognises the browsers' wording for a missing file, and the HTML-instead-of-JS case", () => {
    for (const m of ["Failed to fetch dynamically imported module: x", "Importing a module script failed.", "Unable to preload CSS for /assets/a.css",
      "Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of \"text/html\".", "Unexpected token '<'"])
      expect(isStaleChunkError(new Error(m)), m).toBe(true);
    expect(isStaleChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
  });
  it("reloads itself ONCE onto the newer release, and not again within the guard window", async () => {
    const ls = mem(), reload = vi.fn(), f = ver("NEW"), base = { ls, reload, fetch: f, current: "OLD", busy: () => false, nav: { onLine: true } };
    expect(await healIfStale(STALE, { ...base, now: 1_000_000 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ls.m.get(HEAL_KEY)).toBe("1000000");
    expect(await healIfStale(STALE, { ...base, now: 1_000_000 + HEAL_GAP_MS - 1 })).toBe(false);   // a lying CDN cannot loop it
    expect(reload).toHaveBeenCalledTimes(1);
    expect(await healIfStale(STALE, { ...base, now: 1_000_000 + HEAL_GAP_MS + 1 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it("does nothing when: it is the current release, the line is down, something is busy, the version check fails, or it is another error", async () => {
    const mk = (o) => ({ ls: mem(), reload: vi.fn(), fetch: ver("NEW"), current: "OLD", busy: () => false, nav: { onLine: true }, now: 5, ...o });
    for (const [name, o, err] of [
      ["same version", { fetch: ver("OLD") }, STALE], ["offline", { nav: { onLine: false } }, STALE], ["busy", { busy: () => true }, STALE],
      ["fetch throws", { fetch: vi.fn(async () => { throw new Error("net"); }) }, STALE], ["fetch 404", { fetch: vi.fn(async () => ({ ok: false })) }, STALE],
      ["other error", {}, new Error("boom")],
    ]) { const io = mk(o); expect(await healIfStale(err, io), name).toBe(false); expect(io.reload, name).not.toHaveBeenCalled(); }
  });
  it("healAllowed reads the stored time", () => {
    const ls = mem(); expect(healAllowed(10, ls)).toBe(true); ls.setItem(HEAL_KEY, "10"); expect(healAllowed(11, ls)).toBe(false); expect(healAllowed(10 + HEAL_GAP_MS, ls)).toBe(true);
  });
  it("wiring: main.jsx installs the healer; MirrorGate drops the serving hint and heals when the mirror cannot start", () => {
    expect(readFileSync(new URL("../main.jsx", import.meta.url), "utf8")).toMatch(/installChunkSelfHeal\(\)/);
    const g = readFileSync(new URL("../offline/MirrorGate.jsx", import.meta.url), "utf8");
    expect(g).toMatch(/startPromiseRef\.current\.catch/); expect(g).toMatch(/clearServing\(\)/); expect(g).toMatch(/healIfStale\(err\)/);
  });
});
