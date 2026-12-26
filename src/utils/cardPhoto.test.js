import { describe, it, expect, beforeEach } from "vitest";
import { cardPhotoTag } from "./cardPhotoPath.js";
import { setCardList, _resetCardListForTests } from "./cardList.js";
import { cardPhotoIdentity, cardPhotoSteps, noteShown, productOfPhotoUrl, shownSmallOf, wasShown, HOLD_MAX, _resetCardPhotoForTests } from "./cardPhoto.js";
import { primaryThumbUrl } from "./primaryPhoto.js";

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
