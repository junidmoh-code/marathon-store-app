// Per-division TV photo libraries (30 Nov 2026).
import { describe, it, expect, vi } from "vitest";
import {
  tvBackgroundsPath, tvBackgroundsStorageDir, tvBackgroundMaxEdge, tvDivisionOf, TV_BACKGROUNDS_PATH,
  normalizeTvBackgrounds, nextTvBackground, pickTvBackground,
} from "./tvBackgrounds";
import { uploadTvBackground, fullPathFor } from "./tvBackgroundOps";

describe("each division has its own list; Marathon's is the original node", () => {
  it("paths", () => {
    expect(tvBackgroundsPath("marathon")).toBe("settings/tvBackgrounds");
    expect(TV_BACKGROUNDS_PATH).toBe("settings/tvBackgrounds");          // the existing node, unmoved
    expect(tvBackgroundsPath("concrete")).toBe("settings/tvBackgroundsConcrete");
    expect(tvBackgroundsStorageDir("marathon")).toBe("products/tv-backgrounds");
    expect(tvBackgroundsStorageDir("concrete")).toBe("products/tv-backgrounds/concrete");
  });
  it("anything that is not 'concrete' is Marathon's (old callers never land on Concrete's list)", () => {
    for (const d of [undefined, null, "", "marathon", "Concrete", "pine", 1]) {
      expect(tvDivisionOf(d)).toBe("marathon");
      expect(tvBackgroundsPath(d)).toBe("settings/tvBackgrounds");
    }
    expect(tvBackgroundsPath("concrete")).not.toBe(tvBackgroundsPath("marathon"));
  });
  it("Concrete photos keep 4K; Marathon's stay at 1920", () => {
    expect(tvBackgroundMaxEdge("marathon")).toBe(1920);
    expect(tvBackgroundMaxEdge("concrete")).toBe(3840);
  });
});

describe("no cap on photos, for either division", () => {
  it("40 photos all survive normalisation and all rotate", () => {
    const photos = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`p${i}`, { url: `https://x/${i}.jpg`, order: i }]));
    const cfg = normalizeTvBackgrounds({ photos, mode: "rotate", rotateSeconds: 10 });
    expect(cfg.photos).toHaveLength(40);
    const seen = new Set();
    for (let s = 0; s < 40; s++) seen.add(pickTvBackground(cfg, s * 10_000).id);
    expect(seen.size).toBe(40);
  });
});

describe("the TV fetches only the photo on screen and the next one", () => {
  const cfg = normalizeTvBackgrounds({ mode: "rotate", rotateSeconds: 60, photos: {
    a: { url: "https://x/a.jpg", order: 1 }, b: { url: "https://x/b.jpg", order: 2 }, c: { url: "https://x/c.jpg", order: 3 },
  } });
  it("next is the following slot's photo", () => {
    const t = 7 * 60_000;
    const cur = pickTvBackground(cfg, t);
    const next = nextTvBackground(cfg, t);
    expect(next.url).not.toBe(cur.url);
    expect(next.url).toBe(pickTvBackground(cfg, t + 60_000).url);
  });
  it("nothing to fetch ahead when the board does not rotate", () => {
    expect(nextTvBackground({ ...cfg, mode: "default" }, 0)).toBeNull();
    expect(nextTvBackground(null, 0)).toBeNull();
  });
});

describe("a Concrete upload lands in Concrete's folder at 4K", () => {
  it("dir + maxEdge", async () => {
    const puts = [];
    const io = {
      newId: () => "NEW1", nowMs: () => 1234, who: () => "junid",
      encode: vi.fn(async (_f, edge) => ({ edge })),
      putFile: async (path) => { puts.push(path); return `https://x/${path}`; },
      update: vi.fn(async () => {}),
    };
    await uploadTvBackground(io, { name: "shop.jpg" }, { dir: tvBackgroundsStorageDir("concrete"), maxEdge: tvBackgroundMaxEdge("concrete") });
    expect(puts).toEqual(["products/tv-backgrounds/concrete/NEW1.jpg", "products/tv-backgrounds/concrete/NEW1_thumb.jpg"]);
    expect(io.encode.mock.calls.map((c) => c[1])).toEqual([3840, 320]);
    expect(io.update).toHaveBeenCalledWith("photos/NEW1", expect.objectContaining({ uploadedAt: 1234, path: "products/tv-backgrounds/concrete/NEW1.jpg" }));
  });
  it("Marathon's default is unchanged", () => {
    expect(fullPathFor("x")).toBe("products/tv-backgrounds/x.jpg");
  });
});
