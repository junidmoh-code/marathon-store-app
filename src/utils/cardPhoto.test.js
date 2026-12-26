import { describe, it, expect, beforeEach } from "vitest";
import { cardPhotoTag } from "./cardPhotoPath.js";
import { setCardList, _resetCardListForTests } from "./cardList.js";
import { cardPhotoIdentity, cardPhotoSteps, noteLiveProducts, noteShown, photoWrittenOver, productOfPhotoUrl, shownSmallOf, wasShown, HOLD_MAX, _resetCardPhotoForTests } from "./cardPhoto.js";
import { primaryThumbUrl } from "./primaryPhoto.js";
import { setPrimaryPhoto, undoPrimaryPhoto } from "./setPrimaryPhoto.js";
import { decide } from "./approvedPhoto.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const photo = (pid, tok) => `${B}products%2F${pid}%2Fphoto.jpg?alt=media&token=${tok}`;
const P = { id: "p1", photoUrl: photo("p1", "abc"), photoUpdatedAt: 5 };
const CARD = "/cards/p1.115e7ca.webp";
const list = () => setCardList({ v: 1, cards: { p1: cardPhotoTag(P.photoUrl), p2: cardPhotoTag(P.photoUrl) } });
beforeEach(() => { _resetCardPhotoForTests(); _resetCardListForTests(); });

describe("what to try, in order", () => {
  it("with no list: the till thumbnail with its marker, then the full photo", () => {
    expect(cardPhotoSteps(P)).toEqual([primaryThumbUrl(P), P.photoUrl]);
    expect(cardPhotoSteps(P)[0]).toMatch(/thumb_300\.webp\?alt=media&v=/);
  });
  it("listed: the preview's small copy first", () => {
    list();
    expect(cardPhotoSteps(P)).toEqual([CARD, primaryThumbUrl(P), P.photoUrl]);
  });
  it("a changed photo leaves its old small copy at once and has a new thumbnail address", () => {
    list();
    const next = { ...P, photoUrl: photo("p1", "new"), photoUpdatedAt: 9 };
    expect(cardPhotoSteps(next)).toEqual([primaryThumbUrl(next), next.photoUrl]);
    expect(primaryThumbUrl(next)).not.toBe(primaryThumbUrl(P));
  });
  it("only an address: no till thumbnail, it may be of a newer photo", () => {
    expect(cardPhotoSteps(null, { snapshot: P.photoUrl })).toEqual([P.photoUrl]);
    list();
    expect(cardPhotoSteps(null, { snapshot: P.photoUrl })).toEqual([CARD, P.photoUrl]);
    expect(productOfPhotoUrl("https://x/a.jpg")).toBeNull();
  });
  it("a photo borrowed from another product: no till thumbnail, its own listed copy if there is one", () => {
    const twin = { id: "p2", photoUrl: P.photoUrl };
    expect(cardPhotoSteps(twin)).toEqual([twin.photoUrl]);
    list();
    expect(cardPhotoSteps(twin)).toEqual(["/cards/p2.115e7ca.webp", twin.photoUrl]);
  });
  it("no photo: nothing to try", () => { expect(cardPhotoSteps({ id: "p1" })).toEqual([]); });
  it("it is the same photo when only other fields change; a repaired thumbnail is not", () => {
    expect(cardPhotoIdentity({ ...P, name: "x", retailPrice: 1 })).toBe(cardPhotoIdentity(P));
    expect(cardPhotoIdentity({ ...P, thumbAt: 77 })).not.toBe(cardPhotoIdentity(P));
  });
});

describe("what the session remembers", () => {
  it("a missing thumbnail is skipped from then on, for that photo only", () => {
    const [thumb, full] = cardPhotoSteps(P);
    noteShown(full, full, [thumb]);
    expect(cardPhotoSteps(P)).toEqual([full]);
    expect(cardPhotoSteps({ ...P, photoUrl: photo("p1", "new"), photoUpdatedAt: 9 })).toHaveLength(2);
  });
  it("knows which small copy an opened photo can start from", () => {
    const [thumb, full] = cardPhotoSteps(P);
    expect(shownSmallOf(full)).toBeNull();
    noteShown(thumb, full);
    expect(shownSmallOf(full)).toBe(thumb);
    expect(wasShown(thumb)).toBe(true); expect(wasShown(full)).toBe(false);
  });
  it("holds on to a set number of small photos; the oldest let go counts as new again", () => {
    for (let i = 0; i <= HOLD_MAX; i++) noteShown(`s${i}`, `f${i}`, [], {});
    expect(wasShown("s0")).toBe(false);
    expect(wasShown("s1")).toBe(true); expect(wasShown(`s${HOLD_MAX}`)).toBe(true);
  });
});

// The app's own photo code on a product in memory: what a re-shoot, Undo, and an approval put on and take back really write.
describe("a card never outlives its photo", () => {
  const PATH = "products/p1/photo.jpg", GEN = `${B}products%2Fp1%2Fnew_arrivals%2Fgen_1.jpg?alt=media&token=g`;
  let rec, clock;
  const write = (patch) => { rec = structuredClone(rec); for (const [k, v] of Object.entries(patch)) { const ks = k.split("/"), last = ks.pop(); let o = rec; for (const x of ks) o = o[x] ||= {}; if (v === null) delete o[last]; else o[last] = v; } };
  const deps = {
    now: () => clock, readProduct: async () => rec, writeProduct: async (_, patch) => write(patch), rebuildThumb: async () => ({ ok: true }),
    archiveObject: async (pid, _, at) => `${B}products%2F${pid}%2Fhistory%2F${at}.jpg?alt=media&token=h`,
  };
  // the token stays, as Storage can do; the phone's clock is a little behind the server's
  const reshoot = async (at) => { clock = at; const r = await setPrimaryPhoto("p1", { product: rec, overwrites: PATH, source: "edit", produce: async () => `${photo("p1", "abc")}&v=${at - 40000}`, extra: { photoUpdatedAt: at } }, deps); expect(r.changed).toBe(true); };
  const approval = (pick, at) => { const d = decide("p1", rec, pick, { at }); write(d.patch); return d.action; };
  const cardOf = (p) => { setCardList({ v: 1, cards: { p1: cardPhotoTag(p.photoUrl) } }); return cardPhotoSteps(p)[0].startsWith("/cards/"); };
  const T = 1798250000000;
  beforeEach(() => { rec = { ...P, photoUpdatedAt: T - 9e6 }; clock = T; });

  it("a re-shot photo gets a card of its own, the first time and the next", async () => {
    await reshoot(T); expect(cardOf(rec)).toBe(true);
    await reshoot(T + 1e6); expect(cardOf(rec)).toBe(true);
  });
  it("Undo after a re-shoot goes to the kept copy, never back to the old address", async () => {
    await reshoot(T); clock = T + 1e6; await undoPrimaryPhoto("p1", { product: rec }, deps);
    expect(rec.photoUrl).toContain("history"); expect(rec.photoUrl).not.toBe(P.photoUrl);
  });
  it("approved, re-shot, approved again, taken back: the old address returns with a new picture behind it, and no card", async () => {
    list(); const old = rec.photoUrl;
    expect(approval({ state: "approved", shown: GEN, approvedAt: T, at: T }, T + 1)).toBe("switch");
    await reshoot(T + 1e6);
    expect(approval({ state: "approved", shown: GEN, approvedAt: T + 2e6, at: T + 2e6 }, T + 2e6 + 1)).toBe("switch");
    expect(approval(null, T + 3e6)).toBe("revert");
    expect(rec.photoUrl).toBe(old);                              // the address the old card belongs to
    expect(photoWrittenOver(rec, old)).toBe(true);
    expect(cardPhotoSteps(rec)).toEqual([primaryThumbUrl(rec), old]);
  });
  it("approved and taken back with no re-shoot between: the card is still right", () => {
    list(); approval({ state: "approved", shown: GEN, approvedAt: T, at: T }, T + 1); approval(null, T + 2);
    expect(rec.photoUrl).toBe(P.photoUrl); expect(cardPhotoSteps(rec)[0]).toBe(CARD);
  });
  it("a row that only carries the old address: no card once the product has another photo", () => {
    list(); const row = { snapshot: P.photoUrl }, before = cardPhotoIdentity(null, row);
    expect(cardPhotoSteps(null, row)[0]).toBe(CARD);
    noteLiveProducts({ p1: rec }); expect(cardPhotoSteps(null, row)[0]).toBe(CARD); expect(cardPhotoIdentity(null, row)).toBe(before);
    noteLiveProducts({ p1: { ...rec, photoUrl: photo("p1", "new") } });
    expect(cardPhotoSteps(null, row)).toEqual([P.photoUrl]);
    expect(cardPhotoIdentity(null, row)).not.toBe(before);        // one already drawn is settled again
    expect(cardPhotoSteps({ id: "p1", photoUrl: P.photoUrl }).some((u) => u.startsWith("/cards/"))).toBe(false);
  });
});
