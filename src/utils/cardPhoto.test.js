import { describe, it, expect, beforeEach } from "vitest";
import { cardPhotoPath, cardPhotoTag, CARD_PHOTO_CACHE_CONTROL } from "./cardPhotoPath.js";
import { cardPhotoSteps, cardPhotoUrl, noteShown, productOfPhotoUrl, shownSmallOf, wasShown, _resetCardPhotoForTests } from "./cardPhoto.js";
import { primaryThumbUrl } from "./primaryPhoto.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const photo = (pid, tok) => `${B}products%2F${pid}%2Fphoto.jpg?alt=media&token=${tok}`;
const P = { id: "p1", photoUrl: photo("p1", "abc"), photoUpdatedAt: 5 };
beforeEach(_resetCardPhotoForTests);

describe("the card photo's address", () => {
  it("is pinned: the files on Storage carry these exact names", () => {
    expect(cardPhotoPath("p1", photo("p1", "abc"))).toBe("products/p1/card_115e7ca.webp");
    expect(cardPhotoPath("p1", photo("p1", "abd"))).toBe("products/p1/card_zrg6vf.webp");
    expect(CARD_PHOTO_CACHE_CONTROL).toBe("public, max-age=31536000, immutable");
  });
  it("needs only the id and photoUrl, and is a public address with no token", () => {
    expect(cardPhotoUrl("p1", P.photoUrl)).toBe(`${B}products%2Fp1%2Fcard_115e7ca.webp?alt=media`);
  });
  it("changes when the photo changes, and with nothing else on the product", () => {
    expect(cardPhotoSteps({ ...P, name: "x", photoUpdatedAt: 9, retailPrice: 1 })[0]).toBe(cardPhotoSteps(P)[0]);
    expect(cardPhotoSteps({ ...P, photoUrl: photo("p1", "new") })[0]).not.toBe(cardPhotoSteps(P)[0]);
    expect(cardPhotoTag("a")).not.toBe(cardPhotoTag("b"));
  });
  it("is never built for a photo outside our bucket, a data: picture, or an unsafe id", () => {
    expect(cardPhotoUrl("p1", "https://x/a.jpg")).toBeNull();
    expect(cardPhotoUrl("p1", "data:image/png;base64,AA")).toBeNull();
    expect(cardPhotoUrl("../p1", P.photoUrl)).toBeNull();
  });
});

describe("what to try, in order", () => {
  it("own small copy, the till thumbnail, the full photo", () => {
    expect(cardPhotoSteps(P)).toEqual([cardPhotoUrl("p1", P.photoUrl), primaryThumbUrl(P), P.photoUrl]);
  });
  it("only an address: no till thumbnail, it may be of a newer photo", () => {
    expect(cardPhotoSteps(null, { snapshot: P.photoUrl })).toEqual([cardPhotoUrl("p1", P.photoUrl), P.photoUrl]);
    expect(productOfPhotoUrl("https://x/a.jpg")).toBeNull();
  });
  it("a photo borrowed from another product gets no till thumbnail either", () => {
    const twin = { id: "p2", photoUrl: photo("p1", "abc") };
    expect(cardPhotoSteps(twin).some((u) => u.includes("thumb_300"))).toBe(false);
  });
  it("no photo: nothing to try", () => { expect(cardPhotoSteps({ id: "p1" })).toEqual([]); });
});

describe("what the session remembers", () => {
  it("a missing small file is skipped from then on, for that photo only", () => {
    const [card, thumb, full] = cardPhotoSteps(P);
    noteShown(thumb, full, [card]);
    expect(cardPhotoSteps(P)).toEqual([thumb, full]);
    const next = { ...P, photoUrl: photo("p1", "new") };
    expect(cardPhotoSteps(next)).toHaveLength(3);
  });
  it("the full photo is always left, and always last", () => {
    const [card, thumb, full] = cardPhotoSteps(P);
    noteShown(full, full, [card, thumb]);
    expect(cardPhotoSteps(P)).toEqual([full]);
  });
  it("knows which small copy an opened photo can start from", () => {
    const [card, , full] = cardPhotoSteps(P);
    expect(shownSmallOf(full)).toBeNull();
    noteShown(card, full);
    expect(shownSmallOf(full)).toBe(card);
    expect(wasShown(card)).toBe(true); expect(wasShown(full)).toBe(false);
  });
});
