import { describe, it, expect } from "vitest";
import { decide, effectivePick, publishedPick } from "./approvedPhoto.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const u = (p) => `${B}${encodeURIComponent(p)}?alt=media&token=t`;
const PID = "p1777974590262";
const STUDIO = u(`products/${PID}/shopify/gen_1792444609039_6az6w.jpg`);
const ORIG = u(`products/${PID}/photo.jpg`);
const live = (path, extra = {}) => ({ state: "live", liveState: "on", liveAt: 1000, media: [{ path, id: "a" }], ...extra });
const product = (extra = {}) => ({ photoUrl: ORIG, studioPhotoUrl: STUDIO, photoUpdatedAt: 500, photoSource: { from: "photokeep_restore", at: 2000, url: ORIG }, ...extra });

describe("published counts as approved (Junid, 10 Dec reopen)", () => {
  it("a live listing whose main image is the studio photo approves it", () => {
    const pick = publishedPick(product(), live(`products/${PID}/shopify/gen_1792444609039_6az6w.jpg`));
    expect(pick).toMatchObject({ state: "approved", shown: STUDIO, approvedAt: 1000, via: "shopify" });
    const d = decide(PID, product(), pick, { at: 5000 });
    expect(d.action).toBe("switch");
    expect(d.patch.photoUrl).toBe(STUDIO);
    expect(d.patch.photoUrlOriginal).toBe(ORIG);
    expect(d.patch.photoSource.via).toBe("shopify");
  });
  it("not when the main image is another photo, the listing is off, or the studio photo is not generated", () => {
    expect(publishedPick(product(), live(`products/${PID}/photo.jpg`))).toBeNull();
    expect(publishedPick(product(), live(`products/${PID}/shopify/gen_1792444609039_6az6w.jpg`, { liveState: "off" }))).toBeNull();
    expect(publishedPick(product(), { ...live("x"), state: "awaiting" })).toBeNull();
    expect(publishedPick(product({ studioPhotoUrl: ORIG }), live(`products/${PID}/photo.jpg`))).toBeNull();
  });
  it("a video first is skipped: the first IMAGE counts", () => {
    const pub = { ...live("x"), media: [{ type: "video", path: "v.mp4" }, { path: `products/${PID}/shopify/gen_1792444609039_6az6w.jpg` }] };
    expect(publishedPick(product(), pub)?.shown).toBe(STUDIO);
  });
  it("a re-shoot after the listing went live wins", () => {
    const pick = publishedPick(product(), live(`products/${PID}/shopify/gen_1792444609039_6az6w.jpg`));
    expect(decide(PID, product({ photoUpdatedAt: 1500 }), pick, { at: 5000 }).action).toBe("none");
  });
  it("an approved card pick decides first; otherwise the published one", () => {
    const card = { state: "approved", shown: ORIG };
    const pub = { state: "approved", shown: STUDIO, via: "shopify" };
    expect(effectivePick(card, pub)).toBe(card);
    expect(effectivePick({ state: "rejected" }, pub)).toBe(pub);
    expect(effectivePick({ state: "rejected", shown: STUDIO }, pub)).toEqual({ state: "rejected", shown: STUDIO });
    expect(effectivePick({ state: "rejected", shown: ORIG }, pub)).toBe(pub);
    expect(effectivePick({ state: "rejected" }, null)).toEqual({ state: "rejected" });
    expect(effectivePick(null, null)).toBeNull();
  });
  it("a published switch stays when the listing goes off (sold out): only a person changes it back", () => {
    const switched = product({ photoUrl: STUDIO, photoUrlOriginal: ORIG, photoSource: { from: "approved", at: 5000, url: STUDIO, via: "shopify" } });
    expect(decide(PID, switched, null, { at: 9000 })).toMatchObject({ action: "none", reason: "published-kept" });
    // a card approval's switch still reverts when the approval goes
    const cardSwitch = product({ photoUrl: STUDIO, photoUrlOriginal: ORIG, photoSource: { from: "approved", at: 5000, url: STUDIO } });
    expect(decide(PID, cardSwitch, null, { at: 9000 }).action).toBe("revert");
  });
});
