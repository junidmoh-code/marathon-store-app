// THE ORIGINAL APP PHOTO IS KEPT (Junid, 6 Dec 2026): a generated photo never becomes products/{pid}/photoUrl.
import { describe, it, expect, vi } from "vitest";
import { isAiPhotoUrl, isAiPhotoPath, studioPhotoOf, studioPhotoPatch } from "./aiPhoto.js";
import { primaryPhotoPatch } from "./primaryPhoto.js";
import { setPrimaryPhoto } from "./setPrimaryPhoto.js";
import { appPhotoPatch, setShopifyPrimaryPhoto } from "../components/shopify/primaryPhotoCore.js";
import { resolveMediaList } from "../components/shopify/publishShared.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const url = (path) => `${B}${encodeURIComponent(path)}?alt=media&token=t`;
const PID = "p1796464403219";
const STAFF = url(`products/${PID}/photo.jpg`);
const NA = url(`products/${PID}/new_arrivals/gen_1796503113621.jpg`);
const BF = url(`products/${PID}/black_friday/gen_1796490143420.jpg`);
const OWN = url(`products/${PID}/black_friday/src_1796326631602.jpg`);

describe("isAiPhotoPath — which product objects are generated", () => {
  it.each([
    [`products/${PID}/new_arrivals/gen_1.jpg`, true],
    [`products/${PID}/new_arrivals/g1-s1-ironing.jpg`, true],
    [`products/${PID}/black_friday/gen_1.png`, true],
    [`products/${PID}/black_friday/g1-draft-1.jpg`, true],
    [`products/${PID}/shopify/gen_1_ab12c.jpg`, true],
    [`products/${PID}/photo_proposal_1.jpg`, true],
    [`products/${PID}/concrete/x.jpg`, true],
    [`products/${PID}/studio.jpg`, true],
    [`products/${PID}/photo.jpg`, false],
    [`products/${PID}/source_photo.jpg`, false],
    [`products/${PID}/black_friday/src_1.jpg`, false],
    [`products/${PID}/shopify/upload_1_ab12c.jpg`, false],
    [`products/${PID}/history/1.jpg`, false],
    [null, false],
  ])("%s → %s", (p, want) => expect(isAiPhotoPath(p)).toBe(want));
  it("reads a download URL; a non-storage URL is never generated", () => {
    expect(isAiPhotoUrl(NA)).toBe(true);
    expect(isAiPhotoUrl(STAFF)).toBe(false);
    expect(isAiPhotoUrl("https://x/ai.jpg")).toBe(false);
    expect(isAiPhotoUrl(null)).toBe(false);
  });
});

describe("studioPhotoOf / studioPhotoPatch", () => {
  it("studioPhotoUrl first, else an app photo that is still generated, else none", () => {
    expect(studioPhotoOf({ photoUrl: STAFF, studioPhotoUrl: NA })).toBe(NA);
    expect(studioPhotoOf({ photoUrl: BF })).toBe(BF);
    expect(studioPhotoOf({ photoUrl: STAFF })).toBeNull();
  });
  it("only for a generated photo, and only when it changes", () => {
    expect(studioPhotoPatch({}, STAFF)).toBeNull();
    expect(studioPhotoPatch({ studioPhotoUrl: NA }, NA)).toBeNull();
    expect(studioPhotoPatch({}, NA, { at: 5, source: "ai_studio" })).toEqual({ studioPhotoUrl: NA, studioPhotoSource: { from: "ai_studio", at: 5 } });
  });
});

describe("primaryPhotoPatch never moves photoUrl to a generated photo", () => {
  it("a generated photo → studioPhotoUrl only: no photoUrl, no history, `extra` not written", () => {
    const p = primaryPhotoPatch(PID, { photoUrl: STAFF }, NA, { at: 10, source: "ai_studio", extra: { photoUrlOriginal: STAFF } });
    expect(p).toEqual({ studioPhotoUrl: NA, studioPhotoSource: { from: "ai_studio", at: 10 } });
  });
  it("a staff photo still moves it, with history", () => {
    const p = primaryPhotoPatch(PID, { photoUrl: NA }, STAFF, { at: 10, source: "photokeep_restore" });
    expect(p.photoUrl).toBe(STAFF);
    expect(p["photoHistory/10"]).toMatchObject({ url: NA, replacedWith: STAFF });
  });
});

describe("setPrimaryPhoto (the app's one write) with a generated photo", () => {
  it("writes studioPhotoUrl only — no thumbnail — and the website still follows", async () => {
    const writes = [], after = vi.fn(), rebuildThumb = vi.fn(async () => ({ ok: true }));
    const res = await setPrimaryPhoto(PID, { product: { id: PID, photoUrl: STAFF }, newUrl: NA, source: "ai_studio" },
      { now: async () => 20, writeProduct: async (pid, patch) => writes.push(patch), rebuildThumb, after });
    expect(res).toMatchObject({ ok: true, changed: true, appPhotoKept: true });
    expect(writes).toEqual([{ studioPhotoUrl: NA, studioPhotoSource: { from: "ai_studio", at: 20 } }]);
    expect(rebuildThumb).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledWith(PID, { newUrl: NA, source: "ai_studio" });
  });
});

describe("the Shopify primary → app photo write with a generated primary", () => {
  it("appPhotoPatch: studioPhotoUrl only", () => {
    expect(appPhotoPatch(PID, { photoUrl: STAFF }, STAFF, NA, { at: 7 })).toEqual({ studioPhotoUrl: NA, studioPhotoSource: { from: "shopify_publish", at: 7 } });
    expect(appPhotoPatch(PID, { photoUrl: STAFF, studioPhotoUrl: NA }, STAFF, NA, { at: 7 })).toBeNull();
    // His own photo (not generated) still becomes the app photo, as before.
    expect(appPhotoPatch(PID, { photoUrl: STAFF }, STAFF, OWN, { at: 7 })).toMatchObject({ photoUrl: OWN, photoUrlOriginal: STAFF });
  });
  it("setShopifyPrimaryPhoto: no thumbnail, no md5 check, photoUrl untouched", async () => {
    const writes = [], rebuildThumb = vi.fn(), md5Of = vi.fn();
    const res = await setShopifyPrimaryPhoto(PID, { product: { photoUrl: STAFF }, newPrimary: BF },
      { now: async () => 9, md5Of, rebuildThumb, writeProduct: async (pid, p) => writes.push(p) });
    expect(res).toMatchObject({ ok: true, changed: true, appPhotoKept: true, thumb: false });
    expect(writes).toEqual([{ studioPhotoUrl: BF, studioPhotoSource: { from: "shopify_publish", at: 9 } }]);
    expect(rebuildThumb).not.toHaveBeenCalled();
    expect(md5Of).not.toHaveBeenCalled();
  });
});

describe("the website's list from the record: the studio photo alone", () => {
  it("a product with a studio photo lists only it; one without lists the app photo and gallery as before", () => {
    expect(resolveMediaList(null, { photoUrl: STAFF, studioPhotoUrl: NA, gallery: [OWN] }).items.map((m) => m.url)).toEqual([NA]);
    expect(resolveMediaList(null, { photoUrl: STAFF, gallery: [OWN] }).items.map((m) => m.url)).toEqual([STAFF, OWN]);
  });
});

describe("review fixes (architect, PR #1129)", () => {
  it("Undo photo never brings a generated photo back as the app photo: it goes past it", async () => {
    const { undoTarget, undoPhotoPatch } = await import("./primaryPhoto.js");
    const OLD = url(`products/${PID}/history/1.jpg`);
    const p = { photoUrl: STAFF, photoHistory: { 100: { url: OLD, replacedWith: NA }, 200: { url: NA, replacedWith: STAFF } } };
    expect(undoTarget(p).url).toBe(OLD);
    expect(undoTarget({ photoUrl: STAFF, photoHistory: { 200: { url: NA, replacedWith: STAFF } } })).toBeNull();
    expect(undoPhotoPatch(PID, { photoUrl: STAFF, photoHistory: { 200: { url: NA, replacedWith: STAFF } } }, { at: 300 })).toBeNull();
  });
  it("a studio photo recorded before a staff re-shoot is stale: the website and poster use the app photo again", () => {
    expect(studioPhotoOf({ photoUrl: STAFF, studioPhotoUrl: NA, studioPhotoSource: { at: 100 }, photoUpdatedAt: 200 })).toBeNull();
    expect(studioPhotoOf({ photoUrl: STAFF, studioPhotoUrl: NA, studioPhotoSource: { at: 300 }, photoUpdatedAt: 200 })).toBe(NA);
    expect(studioPhotoOf({ photoUrl: STAFF, studioPhotoUrl: NA, photoUpdatedAt: 200 })).toBe(NA); // no time recorded: kept
  });
  it("setShopifyPrimaryPhoto reads studioPhotoUrl fresh: an already-recorded generated primary is no change", async () => {
    const writes = [];
    const res = await setShopifyPrimaryPhoto(PID, { product: { photoUrl: STAFF }, newPrimary: BF },
      { now: async () => 9, readProduct: async () => ({ photoUrl: STAFF, photoUrlOriginal: null, studioPhotoUrl: BF }), writeProduct: async (pid, p) => writes.push(p) });
    expect(res).toMatchObject({ ok: true, changed: false });
    expect(writes).toEqual([]);
  });
});

it("re-approving the same generated photo after a re-shoot refreshes its time (it is no longer stale)", () => {
  expect(studioPhotoPatch({ studioPhotoUrl: NA, studioPhotoSource: { at: 100 }, photoUpdatedAt: 200 }, NA, { at: 300, source: "ai_studio" }))
    .toEqual({ studioPhotoUrl: NA, studioPhotoSource: { from: "ai_studio", at: 300 } });
});
