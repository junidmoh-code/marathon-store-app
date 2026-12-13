// The first publish of a product with no list of its own: the studio photo alone on Marathon, never on Concrete (6 Dec 2026).
import { describe, it, expect } from "vitest";
import { buildMediaPlan } from "./media.mjs";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const STAFF = `${B}products%2Fp1%2Fphoto.jpg?alt=media`;
const GAL = `${B}products%2Fp1%2Fgallery_1.jpg?alt=media`;
const GEN = `${B}products%2Fp1%2Fnew_arrivals%2Fgen_1.jpg?alt=media`;

describe("buildMediaPlan and the studio photo", () => {
  it("Marathon: the studio photo is the only photo", () => {
    expect(JSON.stringify(buildMediaPlan({ photoUrl: STAFF, gallery: [GAL], studioPhotoUrl: GEN }, "Shoe"))).toContain("gen_1.jpg");
    expect(JSON.stringify(buildMediaPlan({ photoUrl: STAFF, gallery: [GAL], studioPhotoUrl: GEN }, "Shoe"))).not.toContain("photo.jpg");
  });
  it("Concrete (studio: false), or no studio photo: the record's photos as before", () => {
    const c = JSON.stringify(buildMediaPlan({ photoUrl: STAFF, gallery: [GAL], studioPhotoUrl: GEN }, "Shoe", null, { studio: false }));
    expect(c).toContain("photo.jpg");
    expect(c).not.toContain("gen_1.jpg");
    expect(JSON.stringify(buildMediaPlan({ photoUrl: STAFF }, "Shoe"))).toContain("photo.jpg");
  });
});

// S33-PHOTOMAIN (8 Dec 2026): an approved generated photo is the app's main photo; a listing that does not take
// the studio photo (Concrete) still leads with the original, and Marathon still shows the generated photo alone.
import { listingHeroOf as heroS33, buildMediaPlan as planS33 } from "./media.mjs";
describe("S33-PHOTOMAIN listing hero", () => {
  const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
  const orig = `${B}products%2Fp1%2Fphoto.jpg?alt=media`;
  const gen = `${B}products%2Fp1%2Fblack_friday%2Fgen_1.jpg?alt=media`;
  const p = { photoUrl: gen, photoUrlOriginal: orig, gallery: [orig], studioPhotoUrl: gen };
  it("Concrete leads with the original, once", () => {
    expect(heroS33(p)).toBe(orig);
    expect(planS33(p, "T", null, { studio: false }).map((m) => m.originalSource)).toEqual([orig]);
  });
  it("Marathon shows the generated photo alone", () => {
    expect(planS33(p, "T", null, { studio: true }).map((m) => m.originalSource)).toEqual([gen]);
  });
});
