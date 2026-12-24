// THE APPROVED PHOTO IS THE DISPLAY PHOTO (Junid, 10 Dec 2026, S65-PHOTOSYNC).
import { describe, it, expect } from "vitest";
import { decide, originalPhotoOf, approvedUrlOf, samePhoto, isApprovedSwitch } from "./approvedPhoto.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const u = (path, tok = "t1") => `${B}${encodeURIComponent(path)}?alt=media&token=${tok}`;
const PID = "p1790000000000";
const STAFF = u(`products/${PID}/photo.jpg`);
const GEN = u(`products/${PID}/new_arrivals/gen_1.jpg`);
const GEN2 = u(`products/${PID}/black_friday/gen_2.jpg`);
const UPLOAD = u(`products/${PID}/black_friday/src_9.jpg`);
const AT = 1797000000000;
const pick = (over = {}) => ({ state: "approved", shown: GEN, approvedAt: AT - 1000, at: AT - 1000, ...over });

describe("decide — the approval decides the display photo", () => {
  it("switches an approved generated photo in, keeps the original and the studio photo", () => {
    const r = decide(PID, { photoUrl: STAFF }, pick(), { at: AT });
    expect(r.action).toBe("switch");
    expect(r.patch.photoUrl).toBe(GEN);
    expect(r.patch.photoUrlOriginal).toBe(STAFF);
    expect(r.patch.studioPhotoUrl).toBe(GEN);
    expect(r.patch.photoSource).toMatchObject({ from: "approved", url: GEN, approvedAt: AT - 1000 });
    expect(r.patch[`photoHistory/${AT}`]).toMatchObject({ url: STAFF, replacedWith: GEN, source: "approved" });
  });
  it("never overwrites an original already kept", () => {
    const r = decide(PID, { photoUrl: STAFF, photoUrlOriginal: u(`products/${PID}/old.jpg`) }, pick(), { at: AT });
    expect(r.patch).not.toHaveProperty("photoUrlOriginal");
  });
  it("an approved own upload (not AI) switches too, without touching studioPhotoUrl", () => {
    const r = decide(PID, { photoUrl: STAFF }, pick({ shown: UPLOAD }), { at: AT });
    expect(r.action).toBe("switch");
    expect(r.patch).not.toHaveProperty("studioPhotoUrl");
  });
  it("does nothing without an approval, and for the photo already shown (new token = same photo)", () => {
    expect(decide(PID, { photoUrl: STAFF }, null, { at: AT }).action).toBe("none");
    expect(decide(PID, { photoUrl: STAFF }, { state: "rejected" }, { at: AT }).action).toBe("none");
    expect(decide(PID, { photoUrl: STAFF }, pick({ shown: u(`products/${PID}/photo.jpg`, "t2") }), { at: AT }).reason).toBe("already-shown");
  });
  it("a re-shoot or a hand edit after the approval wins", () => {
    expect(decide(PID, { photoUrl: STAFF, photoUpdatedAt: AT - 10 }, pick(), { at: AT }).reason).toBe("reshot-after-approval");
    expect(decide(PID, { photoUrl: STAFF, photoSource: { from: "undo", at: AT - 10 } }, pick(), { at: AT }).reason).toMatch(/changed-after-approval/);
  });
  it("S36's restore after the approval does not count as a human change", () => {
    expect(decide(PID, { photoUrl: STAFF, photoSource: { from: "photokeep_restore", at: AT - 10 } }, pick(), { at: AT }).action).toBe("switch");
  });
  it("a newer approval of another photo replaces an earlier switch; the original stays", () => {
    const p = { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", at: AT - 5000, url: GEN } };
    const r = decide(PID, p, pick({ shown: GEN2 }), { at: AT });
    expect(r.action).toBe("switch");
    expect(r.patch.photoUrl).toBe(GEN2);
    expect(r.patch).not.toHaveProperty("photoUrlOriginal");
  });
  it("approval taken back → the original comes back (only for a switch this rule made)", () => {
    const p = { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", at: AT - 5000, url: GEN } };
    const r = decide(PID, p, null, { at: AT });
    expect(r.action).toBe("revert");
    expect(r.patch.photoUrl).toBe(STAFF);
    // Not ours (e.g. an AI Studio approve): left alone.
    expect(decide(PID, { ...p, photoSource: { from: "ai_studio", at: 1 } }, null, { at: AT }).action).toBe("none");
  });
  it("approving the original after a switch brings the original back", () => {
    const p = { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", at: AT - 5000, url: GEN } };
    expect(decide(PID, p, pick({ shown: STAFF, approvedAt: AT - 100 }), { at: AT }).action).toBe("revert");
  });
  it("refuses bad input and merged products", () => {
    expect(decide("../x", { photoUrl: STAFF }, pick(), { at: AT }).action).toBe("none");
    expect(decide(PID, { photoUrl: STAFF }, pick(), { at: 0 }).action).toBe("none");
    expect(decide(PID, { photoUrl: STAFF, mergedInto: "p1" }, pick(), { at: AT }).action).toBe("none");
  });
});

describe("originalPhotoOf / helpers", () => {
  it("the original is photoUrlOriginal only while the display photo is an approved switch", () => {
    expect(originalPhotoOf({ photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "approved", url: GEN } })).toBe(STAFF);
    expect(originalPhotoOf({ photoUrl: STAFF, photoUrlOriginal: u("x") })).toBe(STAFF);
    expect(originalPhotoOf({ photoUrl: UPLOAD, photoUrlOriginal: STAFF, photoSource: { from: "approved", url: GEN } })).toBe(UPLOAD);
  });
  it("approvedUrlOf, samePhoto, isApprovedSwitch", () => {
    expect(approvedUrlOf(pick())).toBe(GEN);
    expect(approvedUrlOf({ state: "approved" })).toBe(null);
    expect(samePhoto(STAFF, u(`products/${PID}/photo.jpg`, "zz"))).toBe(true);
    expect(isApprovedSwitch({ photoUrl: GEN, photoSource: { from: "approved", url: GEN } })).toBe(true);
  });
});

import { primaryPhotoPatch } from "./primaryPhoto.js";
describe("primaryPhotoPatch approved:true (AI Studio's Approve)", () => {
  it("an approved generated photo becomes photoUrl, history keeps the original, studioPhotoUrl recorded", () => {
    const p = primaryPhotoPatch(PID, { photoUrl: STAFF }, GEN, { at: AT, source: "ai_studio", approved: true });
    expect(p.photoUrl).toBe(GEN);
    expect(p.studioPhotoUrl).toBe(GEN);
    expect(p[`photoHistory/${AT}`]).toMatchObject({ url: STAFF, replacedWith: GEN });
  });
  it("without approved, a generated photo still goes to studioPhotoUrl only", () => {
    expect(primaryPhotoPatch(PID, { photoUrl: STAFF }, GEN, { at: AT, source: "ai_studio" })).not.toHaveProperty("photoUrl");
  });
});

describe("review fixes (S65 architect)", () => {
  it("a photoHistory entry newer than the approval by a human writer wins, even with no stamp", () => {
    const p = { photoUrl: STAFF, photoHistory: { [AT - 10]: { url: "x", source: "shopify_publish" } } };
    expect(decide(PID, p, pick(), { at: AT }).reason).toMatch(/changed-after-approval:history/);
    const q = { photoUrl: STAFF, photoHistory: { [AT - 10]: { url: "x", source: "photokeep_restore" } } };
    expect(decide(PID, q, pick(), { at: AT }).action).toBe("switch");
  });
  it("this rule's own revert is not a human change", () => {
    const p = { photoUrl: STAFF, photoUrlOriginal: STAFF, photoSource: { from: "approved_revert", at: AT - 10, url: STAFF } };
    expect(decide(PID, p, pick(), { at: AT }).action).toBe("switch");
  });
});

describe("history guard ignores automatic moves to a generated photo", () => {
  it("the old chain's shopify_publish → AI entry does not block; a human edit to a real photo does", () => {
    const auto = { photoUrl: STAFF, photoHistory: { [AT - 10]: { url: STAFF, source: "shopify_publish", replacedWith: GEN } } };
    expect(decide(PID, auto, pick(), { at: AT }).action).toBe("switch");
    const human = { photoUrl: STAFF, photoHistory: { [AT - 10]: { url: GEN, source: "edit", replacedWith: STAFF } } };
    expect(decide(PID, human, pick(), { at: AT }).action).toBe("none");
  });
});
