// The board fetches only the photo on screen and the next one — Marathon's
// board too (a deliberate change, 30 Nov 2026: it used to download the whole
// day's pool) — and prunes only its own division's cached photos.
import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { create, act } from "react-test-renderer";

const listeners = [];
vi.mock("../../firebase", () => ({ database: {} }));
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  onValue: (r, cb) => { listeners.push({ path: r.path, cb }); return () => {}; },
}));
const NOW = 7 * 60_000 + 5_000; // slot 7 of a 60 s rotation
vi.mock("../../utils/serverTime", () => ({ serverNowMs: () => NOW }));
const cacheCalls = { prefetch: [], prune: [] };
vi.mock("./tvBackgroundCache", () => ({
  tvBackgroundCache: () => ({
    prefetch: async (urls) => { cacheCalls.prefetch.push(urls); },
    prune: async (keep, owns) => { cacheCalls.prune.push({ keep, owns }); return []; },
    resolve: async (u) => u,
  }),
}));

import { useBoardBackground } from "./boardShared";

const enc = (p) => `https://f/o/${encodeURIComponent(p)}`;
const LIST = (dir) => ({ mode: "rotate", rotateSeconds: 60, photos: Object.fromEntries(
  ["a", "b", "c", "d", "e"].map((k, i) => [k, { url: enc(`${dir}/${k}.jpg`), order: i }])) });

function Probe({ division }) { useBoardBackground(division, "fallback.jpg"); return null; }

beforeEach(() => { listeners.length = 0; cacheCalls.prefetch.length = 0; cacheCalls.prune.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); });

for (const [division, path, dir, other] of [
  ["marathon", "settings/tvBackgrounds", "products/tv-backgrounds", "products/tv-backgrounds/concrete"],
  ["concrete", "settings/tvBackgroundsConcrete", "products/tv-backgrounds/concrete", "products/tv-backgrounds"],
]) {
  test(`${division}: prefetches exactly the current and next photo, and prunes only its own`, async () => {
    let tree;
    act(() => { tree = create(<Probe division={division} />); });
    expect(listeners.map((l) => l.path)).toEqual([path]);
    act(() => { listeners[0].cb({ val: () => LIST(dir) }); });
    await act(async () => {});
    // slot 7 of 5 photos → index 2 ("c") on screen, "d" next
    expect(cacheCalls.prefetch.at(-1)).toEqual([enc(`${dir}/c.jpg`), enc(`${dir}/d.jpg`)]);
    const { owns } = cacheCalls.prune.at(-1);
    expect(owns(enc(`${dir}/x.jpg`))).toBe(true);
    expect(owns(enc(`${other}/x.jpg`))).toBe(false);
    act(() => { tree.unmount(); });
  });
}
