import { describe, it, expect, vi, afterEach } from "vitest";
const setMeta = vi.fn(async () => {});
vi.mock("../mirrorDbHandle", () => ({ getMirrorDbHandle: async () => ({ setMeta }) }));
import { clearTileCache, TILE_CACHE_NAME, TILE_INDEX_META_KEY } from "../tilePhotoCache";
afterEach(() => { vi.unstubAllGlobals(); setMeta.mockClear(); });

describe("the old full-photo cache is given back", () => {
  it("drops the cache and its index when the phone has one", async () => {
    const del = vi.fn(async () => true); vi.stubGlobal("caches", { delete: del });
    expect(await clearTileCache()).toBe(true);
    expect(del).toHaveBeenCalledWith(TILE_CACHE_NAME);
    expect(setMeta).toHaveBeenCalledWith(TILE_INDEX_META_KEY, {});
  });
  it("writes nothing when there is none, and never throws", async () => {
    vi.stubGlobal("caches", { delete: async () => false });
    expect(await clearTileCache()).toBe(false);
    vi.stubGlobal("caches", { delete: async () => { throw new Error("x"); } });
    expect(await clearTileCache()).toBe(false);
    expect(setMeta).not.toHaveBeenCalled();
  });
});
