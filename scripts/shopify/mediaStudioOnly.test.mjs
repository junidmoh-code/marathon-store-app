import { describe, it, expect, vi } from "vitest";
import { buildMediaPlan, dropOriginals } from "./media.mjs";
import { desiredPushItems } from "./mediaSync.mjs";

const u = (path) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media`;
const GEN = u("products/p1/black_friday/gen_1.jpg");
const SRC = u("products/p1/black_friday/src_1.png");
const UP = u("products/p1/shopify/upload_1_a.jpg");
const UP2 = u("products/p1/shopify/upload_2_b.jpg");
const ORIG = u("products/p1/photo.jpg");
const PROPOSAL = u("products/p1/photo_proposal.jpg");
const node = (urls, extra = {}) => ({ media: urls.map((url, i) => ({ id: `m${i}`, type: "photo", url })), photos: urls, ...extra });
const sent = (n, product = {}) => desiredPushItems(n, product).map((m) => m.url);

describe("studio photo alone on Marathon's website", () => {
  it("leaves the intake photo out beside a generated, BF studio or uploaded studio photo", () => {
    for (const studio of [GEN, SRC, UP]) {
      expect(sent(node([studio, ORIG]))).toEqual([studio]);
      if (studio !== UP) expect(sent(node([ORIG, studio]))).toEqual([studio]);
      expect(buildMediaPlan({}, "T", [studio, ORIG]).map((m) => m.originalSource)).toEqual([studio]);
    }
  });
  it("keeps a lone original, two studio shots, a photo_proposal pair and a held listing", () => {
    expect(sent(node([ORIG]))).toEqual([ORIG]);
    expect(sent(node([ORIG, UP]))).toEqual([ORIG, UP]); // a later upload never knocks out the main photo
    expect(sent(node([UP, UP2]))).toEqual([UP, UP2]);
    expect(sent(node([ORIG, PROPOSAL]))).toEqual([ORIG, PROPOSAL]);
    expect(sent(node([GEN, ORIG], { keepOriginalPhoto: true }))).toEqual([GEN, ORIG]);
    expect(buildMediaPlan({}, "T", [GEN, ORIG], { keepOriginal: true })).toHaveLength(2);
  });
  it("keeps videos", () => {
    expect(dropOriginals([GEN, u("products/p1/photo_1790.jpg")])).toEqual([GEN]);
    const video = { id: "v", type: "video", url: u("products/p1/video.mp4"), mime: "video/mp4", bytes: 10, durationSec: 1, width: 10, height: 10 };
    const n = node([GEN, ORIG]);
    n.media.push(video);
    expect(desiredPushItems(n, {}).map((m) => m.type)).toEqual(["photo", "video"]);
    const videoSecond = node([ORIG, GEN]);
    videoSecond.media.splice(1, 0, video);
    expect(desiredPushItems(videoSecond, {}).map((m) => m.type)).toEqual(["photo", "video"]);
  });
  it("Concrete's list goes as it is", async () => {
    expect(buildMediaPlan({}, "T", [GEN, ORIG], { studio: false })).toHaveLength(2);
    vi.resetModules();
    vi.doMock("./storeConfig.mjs", async (load) => ({ ...(await load()), IS_MARATHON: false }));
    const concrete = await import("./mediaSync.mjs");
    expect(concrete.desiredPushItems(node([GEN, ORIG]), {}).map((m) => m.url)).toEqual([GEN, ORIG]);
    vi.doUnmock("./storeConfig.mjs");
  });
});
