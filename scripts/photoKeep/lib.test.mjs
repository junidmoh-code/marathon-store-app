// The restore of the original app photo (S36-PHOTOKEEP, 6 Dec 2026).
import { describe, it, expect } from "vitest";
import { originalOf, planRestore, restoreRollbackEntry, undoRestorePatch, bfKeepApprovedPatch } from "./lib.mjs";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const url = (path) => `${B}${encodeURIComponent(path)}?alt=media&token=t`;
const PID = "p1";
const STAFF = url(`products/${PID}/photo.jpg`);
const OWN = url(`products/${PID}/black_friday/src_1.jpg`);
const GEN = url(`products/${PID}/new_arrivals/gen_2.jpg`);
const GEN0 = url(`products/${PID}/shopify/gen_1_abc12.jpg`);

describe("originalOf", () => {
  it("the photo the app showed just before a generated one replaced it (history), first", () => {
    const p = { photoUrl: GEN, photoUrlOriginal: STAFF, photoHistory: { 100: { url: STAFF, replacedWith: OWN }, 200: { url: OWN, replacedWith: GEN } } };
    expect(originalOf(PID, p)).toEqual({ url: OWN, from: "photoHistory/200" });
  });
  it("skips history entries that are themselves generated", () => {
    const p = { photoUrl: GEN, photoHistory: { 100: { url: STAFF, replacedWith: GEN0 }, 200: { url: GEN0, replacedWith: GEN } } };
    expect(originalOf(PID, p)).toEqual({ url: STAFF, from: "photoHistory/100" });
  });
  it("then photoUrlOriginal, then the staff photo still in Storage; else null", () => {
    expect(originalOf(PID, { photoUrl: GEN, photoUrlOriginal: STAFF })).toEqual({ url: STAFF, from: "photoUrlOriginal" });
    expect(originalOf(PID, { photoUrl: GEN, photoUrlOriginal: GEN0 }, new Set([`products/${PID}/photo.jpg`])).from).toBe(`products/${PID}/photo.jpg`);
    expect(originalOf(PID, { photoUrl: GEN })).toBeNull();
  });
});

describe("planRestore", () => {
  it("a generated app photo: the original back, the generated kept as studioPhotoUrl, history recorded", () => {
    const product = { photoUrl: GEN, photoUrlOriginal: STAFF };
    const plan = planRestore({ pid: PID, product, at: 50 });
    expect(plan.action).toBe("restore");
    expect(plan.patch).toMatchObject({ photoUrl: STAFF, studioPhotoUrl: GEN, photoSource: { from: "photokeep_restore", at: 50 } });
    expect(plan.patch["photoHistory/50"]).toMatchObject({ url: GEN, replacedWith: STAFF, by: "script:s36-photokeep" });
    expect(plan.patch.photoUrlOriginal).toBeUndefined(); // a good one is kept as it is
  });
  it("a generated photoUrlOriginal is corrected to the original found", () => {
    const plan = planRestore({ pid: PID, product: { photoUrl: GEN, photoUrlOriginal: GEN0, photoHistory: { 1: { url: STAFF, replacedWith: GEN } } }, at: 50 });
    expect(plan.patch.photoUrlOriginal).toBe(STAFF);
  });
  it("not generated / no photo / no original", () => {
    expect(planRestore({ pid: PID, product: { photoUrl: STAFF }, at: 1 }).action).toBe("not-ai");
    expect(planRestore({ pid: PID, product: {}, at: 1 }).action).toBe("no-photo");
    expect(planRestore({ pid: PID, product: { photoUrl: GEN }, at: 1 })).toEqual({ action: "no-original", generated: GEN });
  });
  it("rollback entry and undo: undone only while the photo is still the one we set", () => {
    const product = { photoUrl: GEN, photoUrlOriginal: STAFF, photoSource: { from: "generated_main", at: 1 } };
    const plan = planRestore({ pid: PID, product, at: 50 });
    const e = restoreRollbackEntry(PID, product, plan);
    expect(e).toMatchObject({ pid: PID, at: 50, setPhotoUrl: STAFF, prev: { photoUrl: GEN, photoUrlOriginal: STAFF, studioPhotoUrl: null } });
    expect(undoRestorePatch(e, { photoUrl: OWN })).toEqual({ skip: "photo changed since" });
    expect(undoRestorePatch(e, { photoUrl: STAFF }).patch).toMatchObject({ photoUrl: GEN, studioPhotoUrl: null, photoSource: { from: "generated_main", at: 1 } });
  });
});

describe("bfKeepApprovedPatch — an approval made with the generated photo as 'current' keeps posting it", () => {
  const pick = { state: "approved", sig: "current", shown: GEN, kind: "sneakers" };
  it("the generated photo becomes a card photo and the approval points at it", () => {
    const k = bfKeepApprovedPatch({ pick, photos: { rev: 3, gens: { g1: { url: "x" } } }, generated: GEN, at: 1796553489628 });
    expect(k.genId).toBe("g1796553489628");
    expect(k.pickSig).toBe("g1796553489628");
    expect(k.photos).toMatchObject({ genId: "g1796553489628", use: "generated", rev: 4, gens: { g1: { url: "x" }, g1796553489628: { url: GEN, fromApp: true, kind: "sneakers" } } });
  });
  it("left alone: not approved, a New Arrivals pick, a generated sig, another photo shown, or the card already on a generated photo", () => {
    const at = 1796553489628;
    expect(bfKeepApprovedPatch({ pick: { ...pick, state: "rejected" }, photos: null, generated: GEN, at })).toBeNull();
    expect(bfKeepApprovedPatch({ pick: { ...pick, src: "na" }, photos: null, generated: GEN, at })).toBeNull();
    expect(bfKeepApprovedPatch({ pick: { ...pick, sig: "g1" }, photos: null, generated: GEN, at })).toBeNull();
    expect(bfKeepApprovedPatch({ pick: { ...pick, shown: STAFF }, photos: null, generated: GEN, at })).toBeNull();
    expect(bfKeepApprovedPatch({ pick, photos: { use: "generated" }, generated: GEN, at })).toBeNull();
  });
});
