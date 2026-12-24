// MORE MADE-UP DATA, ONLY FOR THE JOB THAT ASKS FOR IT (S145T-TEST). About 700 jobs lean on seed.js as it is, so nothing
// here is on by default: a job names what it needs, store: { "qa.more": "card-again,uncategorised" }.
// DATA[name](root, d) adds rows to the made-up database, last of all, after every other row is made.
// ANSWERS[name][callable](data, d) is a fake server's answer in the shape the real one in functions/ gives; undefined = the
// usual answer, and a thrown refuse(code, words) is a refused call. All values are fixed: no random numbers, no new keys by clock.
// d: { PRODUCTS, SHOES, CLOTHES, NOW, DAY, HOUR, enc }. Made-up people, numbers and codes only.
const asked = () => { try { return String(window.localStorage.getItem("qa.more") || globalThis.__qaMore || "").split(",").map((s) => s.trim()).filter(Boolean); } catch { return String(globalThis.__qaMore || "").split(",").filter(Boolean); } };
export const refuse = (code, message) => Object.assign(new Error(message), { name: "FirebaseError", code: `functions/${code}` });

/** A product seed.js does not have: its own id, SKU and barcode, older than every other one, with stock where told. */
const product = (r, d, id, n, rec, stock = {}) => {
  const barcode = String(29000 + n).padStart(8, "0"), at = d.NOW - (400 + n) * d.DAY;
  r.products[id] = { id, brand: "Northpeak", sizes: ["S", "M", "L", "XL"], hubs: ["hub2"], sku: String(9000 + n), barcode, photo: "", photoUrl: d.CLOTHES[n % d.CLOTHES.length].photoUrl, retailPrice: 299, stockPrice: 140, createdAt: new Date(at).toISOString(), photoUpdatedAt: at, ...rec };
  r.barcodes[barcode] = { productId: id, at: r.products[id].createdAt };
  for (const [loc, qty] of Object.entries(stock)) (r.stock[loc] ||= {})[id] = Object.fromEntries(r.products[id].sizes.map((s) => [d.enc(s), { qty }]));
};

/** New Arrivals (P22, "arrivals-cards"): five made-up tees as the list callable gives them (functions/newArrivals
    newArrivals.js listLive: the item joined with its product). On New, under Clothing: qa-arrival-1 ready with two photos
    (qa-gen-1b shown, qa-gen-1a earlier: "Use this one" and ❤ on both), qa-arrival-2 with no photo and NO stock price
    (its price field is empty), qa-arrival-3 ready with one photo. On Approved: qa-arrival-4 and qa-arrival-5. Clothing on
    purpose: clothing has no Find box / Upload box (functions/lib/box-kinds.mjs), so no box work is started. Fixed values. */
const arrivalPhoto = (d, n) => d.CLOTHES[n % d.CLOTHES.length].photoUrl;
export function arrivalItems(d) {
  const at = (h) => d.NOW - h * d.HOUR;
  const gen = (n, h) => ({ url: arrivalPhoto(d, n), at: at(h), method: "full", provider: "gemini", costZar: 2.38, costEstimated: false });
  const one = (n, status, more = {}, price = {}) => {
    const name = `Made Up Arrival Tee ${n}`, photo = arrivalPhoto(d, n);
    return { pid: `qa-arrival-${n}`, status, enqueuedAt: at(48 + n), statusAt: at(n), uploadedAt: at(48 + n), name, suggestedName: name, categoryKey: "t-shirts", sourceUrl: photo, generatedUrl: null,
      product: { name, stockPrice: 140, retailPrice: 299, sizes: ["S", "M", "L"], photoUrl: photo, category: "Clothing", categoryKey: "t-shirts", ...price }, ...more };
  };
  const ready = { verdict: { pass: true, failed: [], label: "✓ passed" } };
  return {
    new: [
      one(1, "ready", { ...ready, generatedUrl: arrivalPhoto(d, 11), currentGen: "qa-gen-1b", generations: { "qa-gen-1a": gen(10, 3), "qa-gen-1b": gen(11, 1) } }),
      one(2, "new", {}, { stockPrice: null }),
      one(3, "ready", { ...ready, generatedUrl: arrivalPhoto(d, 13), currentGen: "qa-gen-3a", generations: { "qa-gen-3a": gen(13, 2) } }),
    ],
    approved: [4, 5].map((n) => one(n, "approved", { generatedUrl: arrivalPhoto(d, 10 + n), currentGen: `qa-gen-${n}a`, approvedAt: at(n), generations: { [`qa-gen-${n}a`]: gen(10 + n, 6 + n) } })),
  };
}

export const DATA = {
  // Categories (P21) and Share Out (P20): one product with no category at all, two with none of the new ones, one legacy
  // sneaker without a key. qa-loose-1 has stock at Central only, enough for every shop.
  uncategorised: (r, d) => {
    product(r, d, "qa-loose-1", 1, { name: "Made Up Loose Tee Plain" }, { central: 40 });
    product(r, d, "qa-loose-2", 2, { name: "Made Up Loose Cap Plain", category: "Clothing", subcategory: "Clothing — Uncategorized", productType: "clothing", sizes: ["_"] });
    product(r, d, "qa-loose-3", 3, { name: "Made Up Loose Bag Plain", category: "Accessories", subcategory: "Bags", productType: "clothing", sizes: ["_"] });
    product(r, d, "qa-loose-4", 4, { name: "Made Up Loose Runner Plain", category: "Footwear", subcategory: "Sneakers", productType: "sneaker", sizes: ["7", "8"], hubs: ["hub1"] });
  },
  // Concrete (P05): two asks to Hub 2, for shoes it holds.
  "hub2-concrete": (r, d) => Object.assign(r.refill_engine.pineDesigner.open, Object.fromEntries([[0, "4", 2], [6, "5", 1]].map(([i, size, qty], n) => [`qa-pd2-${n}`,
    { productId: d.SHOES[i].id, size, qty, source: "hub2", hub: "hub2", requestingLocation: "hub3", status: "open", createdAt: new Date(d.NOW - (3 - n) * d.HOUR).toISOString() }]))),
  // New Arrivals (P22): the five tees as products (Central holds 6 of each size), and as queued items under the server's
  // root (functions/newArrivals/core.cjs ROOT "new_arrivals", ITEMS "new_arrivals/items", index by_status/{status}/{pid}).
  // The app never reads that root (newArrivalsApi goes through the callables only); it is here so the made-up database
  // holds what the list answer below says.
  "arrivals-cards": (r, d) => {
    const L = arrivalItems(d), root = (r.new_arrivals ||= {}), items = (root.items ||= {}), index = (root.by_status ||= {});
    for (const it of [...L.new, ...L.approved]) {
      const { product: p, ...item } = it;
      product(r, d, it.pid, 20 + Number(it.pid.slice(-1)), { name: p.name, category: p.category, categoryKey: p.categoryKey, subcategory: "T-Shirts", productType: "clothing", sizes: p.sizes, photoUrl: p.photoUrl, stockPrice: p.stockPrice, retailPrice: p.retailPrice, hubs: ["hub2"] }, { central: 6 });
      items[it.pid] = item;
      (index[it.status] ||= {})[it.pid] = it.enqueuedAt;
    }
  },
};

// resolveStyleCode, every field the real one returns (functions/styleCode/resolveStyleCode.js runResolve).
const CALL = (d, name) => d.usual(undefined, name);
const norm = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const resolved = (x, more) => ({ normalised: norm(x?.code), displayCode: String(x?.code || "").toUpperCase(), correctedFrom: null, found: false, model: null, source: null, tier: null, fromCache: false, cached: false, cacheCorrected: false, claim: null, owners: [], claimOrphaned: false, existingProducts: [], duplicate: false, duplicatePairIds: [], errors: [], ...more });
const held = (p) => ({ id: p.id, name: p.name, photoUrl: p.photoUrl, category: p.category, productType: p.productType || null, styleCode: p.styleCode || null });
const claimOf = (d, ...ps) => ({ claim: { productId: ps[0].id, claimedAt: d.NOW - 90 * d.DAY, claimedBy: "qa-super", siblingIds: ps.slice(1).map((p) => p.id) }, owners: ps.map((p) => p.id), existingProducts: ps.map(held) });
// createProduct's answer (src/createProduct/createProductCore.js normaliseResult; functions/createProduct returns the same).
const created = (x, more) => ({ ok: true, productId: x?.productId ?? null, name: x?.form?.name ?? "", sku: "1049", barcode: "00020048", sizes: ["_"], recvLoc: x?.recvLoc ?? null, received: [], seeded: [], printedBarcode: null, barcodes: null, styleCodeNormalised: null, styleCode: null, warnings: [], createdAt: "2026-12-23T08:00:00.000Z", ...more });
let saves = 0;
// A finished photo on a Black Friday row, as viewItem draws it (functions/blackFriday/core.cjs): the new photo shows at once.
const madeRow = (row, genId) => ({ ...row, use: "generated", genId, sig: genId, aiGenId: genId, generatedUrl: row.photo, shown: row.photo, shownFrom: "ai", houseStyle: "marathon", generations: 1, generating: false, failed: null });

export const ANSWERS = {
  // Black Friday (P24). bf-ticks: one tick kept on the server an hour ago (loadSelection: { at, sigs, label }). bf-made: the
  // photo queue has finished one photo (genQueue.js status), on the SECOND product to review, so bf-ticks' product keeps its photo.
  // bf-sneakers: BF Candidates' Sneakers tab holds shoes, with the category in `cat` (bfCandidates/core.cjs viewRow has no `kind`).
  "bf-ticks": { bfCampaignList: (x, d) => { const a = d.usual(x); return { ...a, selection: { at: d.NOW - d.HOUR, sigs: { [a.review[0].pid]: "current" }, label: null } }; } },
  "bf-made": { bfGenQueue: (x, d) => { if (x?.action !== "status") return undefined; const at = d.NOW - 60000, genId = `g${at - 30000}`, r = CALL(d, "bfCampaignList").review[1]; return { queued: [], review: [{ pid: r.pid, at, startId: genId, row: madeRow(r, genId), costZar: 1.2, costEstimated: false }] }; } },
  "bf-sneakers": { bfSaleList: (x, d) => { const a = d.usual(x); if (x?.tab !== "sneakers") return undefined; const rows = a.rows.slice(3, 11).map((r, i) => { const p = d.SHOES[i + 10]; return { ...r, pid: p.id, name: p.name, tab: "sneakers", cat: p.categoryKey, photo: p.photoUrl, ownPhoto: p.photoUrl, stockPrice: p.stockPrice || 200, retailPrice: p.retailPrice || 350 }; }); return { ...a, tab: "sneakers", rows, total: rows.length }; } },
  // Add Product's gate (P20): the code belongs to a shoe we have; to two colourways; the catalogue knows it; the lookup is down.
  "code-owned": { resolveStyleCode: (x, d) => resolved(x, claimOf(d, d.SHOES[0])) },
  "code-two": { resolveStyleCode: (x, d) => resolved(x, claimOf(d, d.SHOES[0], d.SHOES[1])) },
  "code-found": { resolveStyleCode: (x) => resolved(x, { found: true, source: "api", tier: 2, cached: true, model: { styleCode: String(x?.code || "").toUpperCase(), brand: "Velo", model: "Testing Court", name: "Velo Testing Court Plain Amber", colorwayName: "Plain Amber", productType: "sneakers", imageUrl: null, gtin: null, source: "api", fetchedAt: 1798000000000, raw: null } }) },
  "code-broken": { resolveStyleCode: (x) => resolved(x, { errors: [{ provider: "kicksdb", message: "kicksdb answered HTTP 503" }] }) },
  // Still Saving (P20): the server is out of reach three times; refuses once; or keeps it with units received.
  "save-waits": { createProduct: (x) => { saves += 1; if (saves <= 3) throw refuse("unavailable", "This product is being saved right now. It will finish by itself."); return created(x); } },
  "save-refused": { createProduct: (x) => { saves += 1; if (saves === 1) throw refuse("failed-precondition", "That category is no longer available. Pick a category again."); return created(x); } },
  "save-received": { createProduct: (x) => created(x, { received: [{ size: "_", added: 4, movementId: "qa-received-1" }] }) },
  // Card Machines (P29): today's batch is already in, by photo and by hand; a replacement is taken. functions/cardBatchCapture.
  "card-again": {
    cardBatchCapture: (x) => {
      if (x?.action === "extract" && x.correction !== true) return { ok: false, reason: "Batch #41 for this terminal is already captured. If the earlier capture was wrong, resubmit as a correction — both records are kept." };
      if (x?.action === "typed" && x.correction !== true) return { ok: false, code: "typed-today", reason: "A total for this machine has already been typed in today (batch #41). If that figure was wrong, submit this one as a replacement — both are kept." };
      if (x?.action === "extract" || x?.action === "typed") return { ok: true, draftId: "qa-draft-1" };
      return undefined;
    },
  },
  // Card Terminals (P29): one SimplyBLU machine nobody has assigned.
  "card-unassigned": {
    cardTerminalAdmin: (x, d) => (x?.action === "options" ? { ...d.usual(x), unassigned: { QA000009: { tid: "QA000009", merchantNo: "000000000000009", business: "QA Shop", firstSeenAt: d.NOW - 3 * d.DAY, lastSeenAt: d.NOW - d.HOUR, days: { "2026-12-22": { cents: 129900, txns: 3 } } } } } : undefined),
  },
  // New Arrivals (P22): the list (arrivalItems above; New answers under Clothing only, as the server groups tees) and
  // every write callable in the shape functions/newArrivals/newArrivals.js returns it, so Skip lands (Undo then restores)
  // and Approve / Use current photo are taken. "Post all approved" for real (dryRun false) is REFUSED here: nothing is
  // ever posted from a test. newArrivalsStudio (Generate) is not a callable but a fetch to cloudfunctions.net, which the
  // test browser never lets out (writes.mjs aborts every request off the test server).
  "arrivals-cards": {
    newArrivalsList: (x, d) => {
      const L = arrivalItems(d), tab = x?.tab || "new";
      const items = tab === "new" ? (x?.group === "sneakers" ? [] : L.new) : tab === "approved" ? L.approved : [];
      return { ok: true, items, total: items.length, nextCursor: null, tabCounts: { new: L.new.length, approved: L.approved.length, done: 0 }, groupCounts: { sneakers: 0, clothing: L.new.length },
        pause: { generation: false, posting: false }, canPause: true, defaultMethod: "full", stats: { totalSpentZar: 9.52 }, windowDays: 20 };
    },
    newArrivalsApprove: (x) => ({ approved: x?.pids || [], skipped: [] }),
    newArrivalsUseCurrent: (x) => ({ approved: [x?.pid], skipped: [] }),
    newArrivalsUnapprove: () => ({ ok: true, status: "new", shopifyNote: null }),
    newArrivalsSkip: (x) => ({ skippedPids: x?.pids || [], skipped: [] }),
    newArrivalsRestore: (x) => ({ restored: x?.pids || [], skipped: [] }),
    newArrivalsPause: (x) => ({ ok: true, which: x?.which, paused: x?.paused === true, pause: { generation: x?.which === "generation" && x?.paused === true, posting: x?.which === "posting" && x?.paused === true } }),
    newArrivalsPostAll: (x) => {
      if (x?.dryRun === false) throw refuse("failed-precondition", "Made-up data: nothing is ever posted from a test.");
      return { dryRun: true, posts: [{ division: "clothing", price: 140, count: 2, part: 1, of: 1 }], photos: 2, skipped: [] };
    },
    newArrivalsHow: () => ({ none: true }),
  },
};

/** Called by buildSeed, last. */
export function addMore(root, d) {
  const names = asked();
  for (const n of names) { if (!DATA[n] && !ANSWERS[n]) throw new Error(`qa.more: nothing is called "${n}"`); DATA[n]?.(root, d); }
  return root;
}
/** The answer a job asked for, or undefined. */
export function moreAnswer(name, data, d) {
  for (const n of asked()) { const f = ANSWERS[n]?.[name]; if (!f) continue; const a = f(data, d); if (a !== undefined) return a; }
  return undefined;
}
