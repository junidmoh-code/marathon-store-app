// The functions' CommonJS copy of originalPhotoOf (functions/newArrivals/sourcePhoto.cjs) answers exactly like
// src/utils/approvedPhoto.js (S65-PHOTOSYNC).
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { originalPhotoOf } from "./approvedPhoto.js";
const cjs = createRequire(import.meta.url)("../../functions/newArrivals/sourcePhoto.cjs");

const B = "https://firebasestorage.googleapis.com/v0/b/b/o/";
const STAFF = `${B}products%2Fp1%2Fphoto.jpg?alt=media&token=a`;
const GEN = `${B}products%2Fp1%2Fnew_arrivals%2Fg.jpg?alt=media&token=b`;
const CASES = [
  {}, null, { photoUrl: STAFF },
  { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", url: GEN } },
  { photoUrl: GEN.replace("token=b", "token=c"), photoUrlOriginal: STAFF, photoSource: { from: "approved", url: GEN } },
  { photoUrl: STAFF.replace("token=a", "token=z"), photoUrlOriginal: GEN, photoSource: { from: "edit", url: STAFF } },
  { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", url: STAFF } },
  { photoUrl: GEN, photoUrlOriginal: "not-a-url", photoSource: { from: "approved", url: GEN } },
];
describe("originalPhotoOf parity (ESM ↔ functions CJS)", () => {
  it.each(CASES.map((c, i) => [i, c]))("case %i", (_i, c) => expect(cjs.originalPhotoOf(c)).toBe(originalPhotoOf(c)));
});
describe("a generated photo shown without the approved marker (AI Studio's Approve)", () => {
  it("both copies answer the kept original", () => {
    const c = { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "ai_studio" } };
    expect(originalPhotoOf(c)).toBe(STAFF);
    expect(cjs.originalPhotoOf(c)).toBe(STAFF);
  });
});
