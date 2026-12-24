// The Workshop writes each division's photos under that division's node only.
import { describe, it, expect, vi } from "vitest";

const calls = [];
vi.mock("../firebase", () => ({ database: {}, storage: {}, auth: { currentUser: { email: "junid@x" } } }));
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  push: (r) => ({ key: "NEWKEY", path: `${r.path}/NEWKEY` }),
  update: async (r, patch) => { calls.push(["update", r.path, patch]); },
  remove: async (r) => { calls.push(["remove", r.path]); },
  runTransaction: async (r) => { calls.push(["txn", r.path]); return { committed: true }; },
}));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytes: async () => {}, getDownloadURL: async () => "u", deleteObject: async () => {}, getBlob: async () => null }));
vi.mock("../utils/serverTime", () => ({ serverNowMs: () => 42 }));

const { makeTvBackgroundsIo } = await import("./TvBackgroundsSection.jsx");

describe("makeTvBackgroundsIo", () => {
  it("Concrete writes land under /settings/tvBackgroundsConcrete, Marathon's under /settings/tvBackgrounds", async () => {
    calls.length = 0;
    const c = makeTvBackgroundsIo("concrete");
    const m = makeTvBackgroundsIo("marathon");
    await c.update("photos/a", { x: 1 });
    await c.remove("photos/a");
    await c.claimThumb("a", {});
    await m.update("", { mode: "rotate" });
    expect(c.newId()).toBe("NEWKEY");
    expect(calls.map((x) => x[1])).toEqual([
      "settings/tvBackgroundsConcrete/photos/a",
      "settings/tvBackgroundsConcrete/photos/a",
      "settings/tvBackgroundsConcrete/photos/a",
      "settings/tvBackgrounds",
    ]);
    expect(c.nowMs()).toBe(42);   // server time, not the device clock
  });
});
