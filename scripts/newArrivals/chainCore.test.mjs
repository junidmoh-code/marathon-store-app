// The post-approval chain against the fake RTDB (cold-null transactions, RTDB
// delete semantics). Every step is the button's own mutator; these pin what
// the chain does with their answers.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { advance, blockedReasonText, DUPLICATE, EXCELLENT } from "./chainCore.mjs";

const require = createRequire(import.meta.url);
const { makeFakeDb } = require("../../functions/test/helpers/fake-rtdb.cjs");

const PID = "p1790944425749";
const GEN = `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2F${PID}%2Fnew_arrivals%2Fgen_1.jpg?alt=media&token=t`;
const ORIG = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2Fp%2Fphoto.jpg?alt=media";
const T = 1790950000000;

function world({ item = {}, product = {}, node = {} } = {}) {
  return makeFakeDb({
    new_arrivals: {
      items: { [PID]: { pid: PID, status: "approved", enqueuedAt: T - 9, statusAt: T - 5, generatedUrl: GEN, originalUrl: ORIG, nameProposedAt: 111, ...item } },
      by_status: { [item.status || "approved"]: { [PID]: T - 9 } },
    },
    products: { [PID]: { id: PID, name: "Nike Air zoom mercurial vapor purple soccer boots", photoUrl: ORIG, retailPrice: 950, sizes: ["6", "7"], ...product } },
    shopify_publish: { [PID]: { state: "awaiting", nameProposal: { status: "pending", name: "Low-top football boot in lilac", proposedAt: 111, source: "vision" }, ...node } },
  });
}

function deps(db, over = {}) {
  const thumbs = [];
  let n = 0;
  return {
    thumbs,
    d: {
      db, now: async () => T + (n++), log: () => {},
      download: async () => Buffer.from("img"), uploadThumb: async (p) => { thumbs.push(p); }, removeObject: async () => {},
      encodeThumb: async (b) => b,
      claimPublish: () => true,
      ...over,
    },
  };
}
const read = async (db, p) => (await db.ref(p).once()).val();

describe("advance — the happy path, step by step", () => {
  it("does (a)–(d) through the buttons' mutators, then waits for the reconciler", async () => {
    const db = world();
    const { d, thumbs } = deps(db);
    const r = await advance(PID, d);
    expect(r).toEqual({ pid: PID, outcome: "waiting", step: "shopify" });
    // (a) THE ORIGINAL IS KEPT (Junid, 6 Dec 2026): the app photo stays; the generated one is studioPhotoUrl.
    const p = await read(db, `products/${PID}`);
    expect(p.photoUrl).toBe(ORIG);
    expect(p.studioPhotoUrl).toBe(GEN);
    expect(thumbs).toHaveLength(0);
    // (a)–(d) on the publisher node.
    const n = await read(db, `shopify_publish/${PID}`);
    expect(n.photos).toEqual([GEN]);
    expect(n.cleanName).toBe("Low-top football boot in lilac");
    expect(n.cleanNameSource).toBe("ai");
    expect(n.nameProposal.status).toBe("applied");
    expect(n.condition).toBe(EXCELLENT);
    expect(n.desiredState).toBe("on");
    expect(n.updatedBy).toBe("new-arrivals-agent");
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    expect(it2.status).toBe("chaining");
    expect(Object.keys(it2.chain).sort()).toEqual(["condition", "name", "photo", "publish"]);
    expect(await read(db, `new_arrivals/by_status/approved`)).toBeNull();
  });

  it("Use current photo: lists the app's own photo on Shopify and leaves the app photo exactly as it is", async () => {
    const db = world({ item: { generatedUrl: ORIG, useCurrentPhoto: true } });
    const before = await read(db, `products/${PID}`);
    const { d, thumbs } = deps(db);
    const r = await advance(PID, d);
    expect(r).toEqual({ pid: PID, outcome: "waiting", step: "shopify" });
    const p = await read(db, `products/${PID}`);
    expect(p.photoUrl).toBe(before.photoUrl);
    expect(p.photoUrlOriginal).toBeUndefined();
    expect(thumbs).toHaveLength(0);
    expect((await read(db, `shopify_publish/${PID}`)).photos).toEqual([ORIG]);
    expect((await read(db, `new_arrivals/items/${PID}/chain/photo`)).current).toBe(true);
  });

  it("finishes to Done when the reconciler confirms live, with where and when", async () => {
    const db = world();
    const { d } = deps(db);
    await advance(PID, d);
    await db.ref(`shopify_publish/${PID}`).update({ state: "live", liveState: "on", liveAt: T + 100, adminUrl: "https://admin/x" });
    expect((await advance(PID, d)).outcome).toBe("done");
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    expect(it2.status).toBe("done");
    expect(it2.destinations.shopify).toEqual({ at: T + 100, title: "Low-top football boot in lilac", adminUrl: "https://admin/x" });
    expect(await read(db, `new_arrivals/by_status/done/${PID}`)).toBe(T - 9);
  });
});

describe("refusals are noted in plain words, never forced — and NEVER move an approved item back (4 Oct)", () => {
  it("the reconciler's duplicate title/handle block: never moved back; a distinct name is asked for (30 Nov 2026)", async () => {
    const db = world();
    const { d } = deps(db);
    await advance(PID, d);
    await db.ref(`shopify_publish/${PID}`).update({ state: "blocked", desiredState: "off",
      blockedReason: 'the web address this name would use ("sneaker-black") already belongs to another listing on the shop: "Sneaker Black"' });
    const r = await advance(PID, d);
    expect(r).toMatchObject({ outcome: "waiting", step: "name-pending", renaming: true });
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    // JUNID'S APPROVE IS FINAL (4 Oct): never moved back.
    expect(it2.status).toBe("chaining");
    // Nothing suffixed by code: the name stays the proposal until the namer gives a new one.
    expect((await read(db, `shopify_publish/${PID}`)).cleanName).toBe("Low-top football boot in lilac");
  });

  it("a newer name suggestion than the one Junid saw", async () => {
    const db = world({ node: { nameProposal: { status: "pending", name: "Something else", proposedAt: 222 } } });
    const r = await advance(PID, deps(db).d);
    expect(r).toMatchObject({ outcome: "stuck", step: "name" });
    expect(r.reason).toMatch(/newer suggestion arrived/);
    expect((await read(db, `shopify_publish/${PID}`)).cleanName).toBeUndefined();
  });

  it("no name yet (approved from a card that never named it) → the namer is asked, never applied blind, never refused", async () => {
    const db = world({ item: { nameProposedAt: null } });
    const r = await advance(PID, deps(db).d);
    expect(r).toEqual({ pid: PID, outcome: "waiting", step: "name-pending" });
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    expect(it2.status).toBe("approved");
    expect(it2.naming.status).toBe("pending");
    expect((await read(db, `shopify_publish/${PID}`)).cleanName).toBeUndefined();
  });

  it("no retail price → photo, name and condition still done; Shopify WAITS (not rejected), and resumes once retail exists", async () => {
    const db = world({ product: { retailPrice: null, stockPrice: 550 } });
    let claimed = 0;
    const r = await advance(PID, deps(db, { claimPublish: () => { claimed++; return true; } }).d);
    expect(r).toEqual({ pid: PID, outcome: "waiting", step: "retail-price" });
    // (a)–(c) ran without a retail price.
    expect((await read(db, `products/${PID}`)).studioPhotoUrl).toBe(GEN);
    const n = await read(db, `shopify_publish/${PID}`);
    expect(n.photos).toEqual([GEN]);
    expect(n.cleanName).toBe("Low-top football boot in lilac");
    expect(n.condition).toBe(EXCELLENT);
    // (d) never attempted: not claimed, not switched on.
    expect(claimed).toBe(0);
    expect(n.desiredState).not.toBe("on");
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    expect(Object.keys(it2.chain).sort()).toEqual(["condition", "name", "photo", "waiting"]);
    expect(it2.chain.waiting.for).toBe("retail price");
    expect(it2.status).not.toBe("rejected");
    expect(it2.rejection).toBeFalsy();
    // Retail price set → the next pass publishes and clears the wait.
    await db.ref(`products/${PID}/retailPrice`).set(650);
    await advance(PID, deps(db, { claimPublish: () => { claimed++; return true; } }).d);
    expect(claimed).toBe(1);
    expect((await read(db, `new_arrivals/items/${PID}`)).chain.waiting).toBeFalsy();
  });

  it("a price that looks wrong waits, says why, and publishes by itself once it is fixed", async () => {
    const db = world({ product: { categoryKey: "t-shirts", stockPrice: 650, retailPrice: 750 } });
    const { d } = deps(db);
    expect((await advance(PID, d)).outcome).toBe("waiting");
    expect((await read(db, `new_arrivals/items/${PID}/chain/waiting`)).for).toMatch(/price looks wrong/);
    expect((await read(db, `shopify_publish/${PID}`)).desiredState).not.toBe("on");
    await db.ref(`products/${PID}`).update({ stockPrice: 300, retailPrice: 350 });
    await advance(PID, d);
    expect((await read(db, `shopify_publish/${PID}`)).desiredState).toBe("on");
  });
  it("a zero or junk retail price waits the same way", async () => {
    for (const retailPrice of [0, "abc"]) {
      const db = world({ product: { retailPrice } });
      const r = await advance(PID, deps(db).d);
      expect(r).toMatchObject({ outcome: "waiting", step: "retail-price" });
    }
  });

  it("a listing already ON refuses the photo change", async () => {
    const db = world({ node: { state: "live", liveState: "on", condition: EXCELLENT } });
    const r = await advance(PID, deps(db).d);
    expect(r).toMatchObject({ outcome: "stuck", step: "photo" });
    expect(r.reason).toMatch(/Listing is ON the storefront/);
    expect((await read(db, `products/${PID}`)).photoUrl).toBe(ORIG); // app photo untouched by a refused step
  });

  it("blockedReasonText", () => {
    expect(blockedReasonText("another listing on the shop already carries this exact title. A new name…")).toBe(DUPLICATE);
    expect(blockedReasonText("catalogue sizes with no Shopify variant: S")).toBe("Shopify refused it — catalogue sizes with no Shopify variant: S");
  });
});

describe("the original photo, resume, and publish-once", () => {
  it("never overwrites an existing photoUrlOriginal", async () => {
    const db = world({ product: { photoUrl: "https://x/ai-earlier.jpg", photoUrlOriginal: "https://x/the-real-original.jpg" } });
    await advance(PID, deps(db).d);
    expect((await read(db, `products/${PID}`)).photoUrlOriginal).toBe("https://x/the-real-original.jpg");
  });

  it("resumes without repeating a finished step", async () => {
    const db = world({ item: { status: "chaining", chain: { photo: { at: 1 } } } });
    const r = await advance(PID, deps(db).d);
    expect(r.outcome).toBe("waiting");
    expect((await read(db, `products/${PID}`)).photoUrl).toBe(ORIG); // photo step not re-run
  });

  it("a lost publish claim stops unless the intent is visibly there", async () => {
    const db = world();
    const r = await advance(PID, deps(db, { claimPublish: () => false }).d);
    expect(r).toMatchObject({ outcome: "stuck", step: "publish" });
    const db2 = world({ item: { status: "chaining", chain: { photo: { at: 1 }, name: { at: 1 }, condition: { at: 1 } } },
      node: { desiredState: "on", condition: EXCELLENT, cleanName: "x" } });
    expect((await advance(PID, deps(db2, { claimPublish: () => false }).d)).outcome).toBe("waiting");
  });

  it("resumes the name step when the apply landed but its stamp did not", async () => {
    const db = world({ item: { status: "chaining", chain: { photo: { at: 1, url: GEN } } },
      node: { photos: [GEN], cleanName: "Low-top football boot in lilac", cleanNameSource: "ai",
        nameProposal: { status: "applied", name: "Low-top football boot in lilac", proposedAt: 111 } } });
    expect((await advance(PID, deps(db).d)).outcome).toBe("waiting");
  });

  it("a chain stamp from an older generation is redone with the new photo", async () => {
    const db = world({ item: { status: "chaining", chain: { photo: { at: 1, url: "https://old" } } } });
    await advance(PID, deps(db).d);
    expect((await read(db, `products/${PID}`)).studioPhotoUrl).toBe(GEN);
  });

  it("a publish the button would refuse releases its claim", async () => {
    // Steps a–c done; the stored name fails the button's own trigger check.
    const db = world({ item: { status: "chaining", chain: { photo: { at: 1, url: GEN }, name: { at: 1 }, condition: { at: 1 } } },
      node: { condition: EXCELLENT, cleanName: "9" } });
    const released = [];
    const r = await advance(PID, deps(db, { releasePublish: (p) => released.push(p) }).d);
    expect(r).toMatchObject({ outcome: "stuck", step: "publish" });
    expect(released).toEqual([PID]);
    expect((await read(db, `shopify_publish/${PID}`)).desiredState).toBeUndefined();
  });

  it("an approved item whose name is pending is NOT started — nothing written", async () => {
    const db = world({ item: { naming: { status: "pending", since: 1 }, nameProposedAt: null } });
    expect(await advance(PID, deps(db).d)).toEqual({ pid: PID, outcome: "waiting", step: "name-pending" });
    expect((await read(db, `new_arrivals/items/${PID}`)).status).toBe("approved");
    expect((await read(db, `products/${PID}`)).photoUrl).toBe(ORIG);
  });

  it("starts by itself once the name lands", async () => {
    const db = world({ item: { naming: { status: "pending", since: 1 } } });
    await advance(PID, deps(db).d);
    await db.ref(`new_arrivals/items/${PID}/naming`).set({ status: "done", since: 1, at: 2 });
    expect((await advance(PID, deps(db).d)).outcome).toBe("waiting");
    expect((await read(db, `shopify_publish/${PID}`)).desiredState).toBe("on");
  });

  it("a failed name refuses the Shopify leg in the namer's words", async () => {
    const db = world({ item: { naming: { status: "failed", reason: "duplicate name — needs a distinct name" } } });
    const r = await advance(PID, deps(db).d);
    expect(r).toMatchObject({ outcome: "stuck", step: "name", reason: "duplicate name — needs a distinct name" });
    // Nothing of the Shopify leg was written.
    expect((await read(db, `products/${PID}`)).photoUrl).toBe(ORIG);
    expect((await read(db, `shopify_publish/${PID}`)).photos).toBeUndefined();
    const it2 = await read(db, `new_arrivals/items/${PID}`);
    expect(it2.status).toBe("chaining");
    expect(it2.chain.stuck).toMatchObject({ step: "name" });
  });

  it("an item that is not approved/chaining is left alone", async () => {
    const db = world({ item: { status: "ready" } });
    expect((await advance(PID, deps(db).d)).outcome).toBe("skipped");
  });
});

// ── THE ORIGINAL THE CHAIN KEEPS IS THE PRODUCT'S CURRENT STAFF PHOTO ────────
describe("the original kept at approval is the product's current photo — never the item's old copy", () => {
  const staff = (token) => `https://firebasestorage.googleapis.com/v0/b/b/o/products%2F${PID}%2Fphoto.jpg?alt=media&token=${token}`;

  // THE ORIGINAL IS KEPT (Junid, 6 Dec 2026): whatever the product shows stays its app photo; the generated
  // photo is kept apart (studioPhotoUrl) and nothing about the kept original changes.
  it("staff re-shot the photo after the item entered New: the NEW photo stays the app photo; the generated one is the studio photo", async () => {
    const db = world({ product: { photoUrl: staff("new") }, item: { originalUrl: staff("old") } });
    await advance(PID, deps(db).d);
    const p = await read(db, `products/${PID}`);
    expect(p.photoUrl).toBe(staff("new"));
    expect(p.studioPhotoUrl).toBe(GEN);
  });

  it("staff re-shot AFTER an earlier approval: the app photo and its kept original are left exactly as they are", async () => {
    const db = world({ product: { photoUrl: staff("new"), photoUrlOriginal: staff("old") } });
    await advance(PID, deps(db).d);
    const p = await read(db, `products/${PID}`);
    expect(p.photoUrl).toBe(staff("new"));
    expect(p.photoUrlOriginal).toBe(staff("old"));
    expect(p.studioPhotoUrl).toBe(GEN);
  });

  it("the product's photo is an older non-storage photo: it stays; the generated photo never replaces it", async () => {
    const db = world({ product: { photoUrl: "https://x/ai-earlier.jpg", photoUrlOriginal: staff("first") }, item: { originalUrl: staff("stale-copy") } });
    await advance(PID, deps(db).d);
    const p = await read(db, `products/${PID}`);
    expect(p.photoUrl).toBe("https://x/ai-earlier.jpg");
    expect(p.photoUrlOriginal).toBe(staff("first"));
    expect(p.studioPhotoUrl).toBe(GEN);
  });
});

describe("a taken web address fixes itself (Junid, 30 Nov 2026)", () => {
  const block = (db, handle, title) => db.ref(`shopify_publish/${PID}`).update({ state: "blocked", desiredState: "off", blockedHandle: handle,
    blockedReason: `the web address this name would use ("${handle}") already belongs to another listing on the shop: "${title}" — it is on sale on the storefront right now. A new name has been asked for automatically.` });
  // The namer answering the request: a new pending proposal, and the item's naming done (as naming.mjs writes).
  const named = async (db, name, at) => {
    await db.ref(`shopify_publish/${PID}/nameProposal`).set({ status: "pending", name, proposedAt: at, source: "vision" });
    await db.ref(`new_arrivals/items/${PID}`).update({ suggestedName: name, nameProposedAt: at, naming: { status: "done", at } });
  };
  it("asks the namer for a distinct name, applies it, logs old → new and publishes again (no second claim needed)", async () => {
    const db = world();
    let claims = 0;
    const { d } = deps(db, { claimPublish: () => (++claims === 1) });
    await advance(PID, d);
    await block(db, "low-top-football-boot-in-lilac", "Low-top football boot in lilac");
    const r = await advance(PID, d);
    expect(r).toMatchObject({ outcome: "waiting", step: "name-pending", renaming: true });
    const it = await read(db, `new_arrivals/items/${PID}`);
    expect(it.naming).toMatchObject({ status: "pending", distinct: true });
    expect(it.chain.renameAsk).toMatchObject({ from: "Low-top football boot in lilac", n: 1 });
    expect(it.chain.stuck == null).toBe(true);
    expect((await read(db, `shopify_publish/${PID}`)).nameRerunRequestedAt).toBeGreaterThan(0);
    // While the namer works, nothing moves.
    expect(await advance(PID, d)).toMatchObject({ outcome: "waiting", step: "name-pending" });
    await named(db, "Low-top football boot in lilac and white", 333);
    const r2 = await advance(PID, d);
    expect(r2).toEqual({ pid: PID, outcome: "waiting", step: "shopify" });
    const n = await read(db, `shopify_publish/${PID}`);
    expect(n.cleanName).toBe("Low-top football boot in lilac and white");
    expect(n.desiredState).toBe("on");
    expect(n.state).not.toBe("blocked");
    const log = Object.values((await read(db, `new_arrivals/items/${PID}/renames`)) || {});
    expect(log).toEqual([expect.objectContaining({ from: "Low-top football boot in lilac", to: "Low-top football boot in lilac and white" })]);
    expect(await read(db, `products/${PID}/styleCodeNormalised`)).toBe(null); // the product record's codes are never touched
  });
  it("after two new names still taken: the plain reason stays on the card", async () => {
    const db = world();
    const { d } = deps(db);
    await advance(PID, d);
    await block(db, "a", "A");
    await advance(PID, d);
    await named(db, "Boot in lilac and white", 333);
    await advance(PID, d);
    await block(db, "b", "B");
    await advance(PID, d);
    await named(db, "Boot in lilac with gum sole", 444);
    await advance(PID, d);
    await block(db, "c", "C");
    const r = await advance(PID, d);
    expect(r).toMatchObject({ outcome: "stuck", step: "shopify" });
    expect(r.reason).toMatch(/^duplicate name — needs a distinct name: the web address is still taken after 2 new names — the web address this name would use \("c"\) already belongs to another listing on the shop: "C"/);
    expect(r.reason).not.toMatch(/A new name has been asked for/);
    expect(Object.keys((await read(db, `new_arrivals/items/${PID}/renames`)) || {})).toHaveLength(2);
  });
  it("the namer giving the same name again is refused in plain words (never logged as a rename)", async () => {
    const db = world();
    const { d } = deps(db);
    await advance(PID, d);
    await block(db, "low-top-football-boot-in-lilac", "Low-top football boot in lilac");
    await advance(PID, d);
    await named(db, "Low-top Football Boot in Lilac", 333);
    const r = await advance(PID, d);
    expect(r).toMatchObject({ outcome: "stuck", step: "name" });
    expect(r.reason).toMatch(/^duplicate name — needs a distinct name — the namer gave the same name again/);
    expect(await read(db, `new_arrivals/items/${PID}/renames`)).toBe(null);
  });
  it("an exact-title refusal (no handle recorded) also asks for a distinct name", async () => {
    const db = world();
    const { d } = deps(db);
    await advance(PID, d);
    await db.ref(`shopify_publish/${PID}`).update({ state: "blocked", desiredState: "off", blockedReason: "another listing on the shop already carries this exact title" });
    expect(await advance(PID, d)).toMatchObject({ outcome: "waiting", step: "name-pending", renaming: true });
  });
  it("a crash after the name was applied still publishes the new name (the rename is recorded first)", async () => {
    const db = world();
    let claims = 0;
    const { d } = deps(db, { claimPublish: () => (++claims === 1) });
    await advance(PID, d);
    await block(db, "low-top-football-boot-in-lilac", "Low-top football boot in lilac");
    await advance(PID, d);
    await named(db, "Low-top football boot in lilac and white", 333);
    // Simulate the crash window: rename logged + name stamped, renameAsk still set, publish not done.
    await db.ref(`new_arrivals/items/${PID}/chain/name`).set({ at: 1, name: "Low-top football boot in lilac and white" });
    await db.ref(`shopify_publish/${PID}`).update({ cleanName: "Low-top football boot in lilac and white", "nameProposal/status": "applied" });
    expect(await advance(PID, d)).toEqual({ pid: PID, outcome: "waiting", step: "shopify" });
    expect((await read(db, `shopify_publish/${PID}`)).desiredState).toBe("on");
  });
});
