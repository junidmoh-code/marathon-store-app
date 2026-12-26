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
/** One more post for the made-up queue, newer than every one seed.js has. */
const post = (d, n, more) => ({ kind: "single", status: "draft", media: [{ url: d.PRODUCTS[n].photoUrl, type: "image" }], products: [{ id: d.PRODUCTS[n].id, name: d.PRODUCTS[n].name }], platforms: { instagram: true, facebook: true, tiktok: false }, scheduledAt: d.NOW + 6 * d.HOUR, createdAt: d.NOW + n * 1000, updatedAt: d.NOW + n * 1000, ...more });

export const DATA = {
  // Long lists in Customers, Insights and Admin review (S161 round three, speed): 3,000 made-up orders by 1,500 made-up people
  // today, and 400 products with no category.
  "many-events": (r, d) => { const A = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz"; const key = (ms, i) => { let n = ms, o = ""; for (let k = 0; k < 8; k++) { o = A[n % 64] + o; n = Math.floor(n / 64); } return o + "qm" + String(i).padStart(10, "0"); };
    for (let i = 0; i < 3000; i++) { const p = d.PRODUCTS[i % d.PRODUCTS.length], at = d.NOW - 1000 * (i + 1); r.insights_log[key(at, i)] = { action: i % 9 ? "placed" : "out_of_stock", timestamp: new Date(at).toISOString(), orderNumber: `qm-${i}`, productId: p.id, productName: `${p.name} ${i % 300}`, size: p.sizes[i % p.sizes.length], productCategory: p.category, customerName: `Made Up Person ${i % 1500}`, customerPhone: `000${String(1000000 + (i % 1500))}`, placedAtHub: "hub1", destShop: "marathon-pe" }; }
    for (let i = 0; i < 400; i++) product(r, d, `qa-many-${i}`, 100 + i, { name: `Made Up Unsorted Item ${i}`, category: "Clothing", subcategory: "Clothing \u2014 Uncategorized", productType: "clothing" }); },
  // Sheets nobody opens by a plain tap (S161, drag tests): the intake pop-up of a product saved a minute ago (every person
  // signed in here owns it), two cards to pull at Hub 3, and a tee whose barcode carries no size (28999001).
  "intake-wait": (r, d) => { const p = d.SHOES[3], at = d.NOW - 60000; ((r.settings ||= {}).autosolve ||= {}).intake = { [p.id]: { name: p.name, photo: p.photoUrl, kind: "sneaker", status: "pending", at, by: { uid: globalThis.__qaUid || "qa-super", at }, steps: { s1: { loc: "hub2", title: "Hub 2 refill required", lines: { a: { size: "7", qty: 2 }, b: { size: "8", qty: 1 } } } } } }; },
  "hub3-cards": (r, d) => { (r.refill_engine ||= {}).hub3Pull = { open: Object.fromEntries([["a", 0, "7"], ["b", 0, "8"], ["c", 1, "9"]].map(([k, i, size]) => [k, { productId: d.SHOES[i].id, size, qty: 2, source: "hub3", dest: "hub2", target: "hub2", shop: "hub2", createdAt: new Date(d.NOW - d.HOUR).toISOString() }])) }; },
  // Size buttons (S161): one shoe size and one tee size held for website orders everywhere, and a kids' shoe.
  "sizes-all": (r, d) => { const held = { "web-1": { ref: "#QA1001", at: d.NOW - d.HOUR, locs: Object.fromEntries(["hub1", "hub2", "hub3", "central", "marathon-pe"].map((l) => [l, 9999])) } }; (r.online_reservations ||= {})[d.SHOES[0].id] = { [d.enc("8")]: held }; r.online_reservations[d.CLOTHES[0].id] = { [d.enc("M-32")]: held, [d.enc("M")]: held };
    const kid = { ...r.products[d.SHOES[0].id], id: "qa-kids-1", name: "Made Up Kids Runner", sizes: ["28", "29", "30", "31", "32", "33"], sku: "9901", barcode: "00029901" }; r.products["qa-kids-1"] = kid; for (const l of ["hub1", "hub2"]) (r.stock[l] ||= {})["qa-kids-1"] = Object.fromEntries(kid.sizes.slice(1).map((z) => [d.enc(z), { qty: 6 }])); },
  "slip-typed": (r) => { for (const t of Object.values(r.config?.cardTerminals || {})) t.capture = "typed"; },
  "tee-no-size": (r, d) => { r.barcodes["28999001"] = { productId: d.CLOTHES[0].id, at: new Date(d.NOW).toISOString() }; },
  // Categories (P21) and Share Out (P20): one product with no category at all, two with none of the new ones, one legacy
  // sneaker without a key. qa-loose-1 has stock at Central only, enough for every shop.
  uncategorised: (r, d) => {
    product(r, d, "qa-loose-1", 1, { name: "Made Up Loose Tee Plain" }, { central: 40 });
    product(r, d, "qa-loose-2", 2, { name: "Made Up Loose Cap Plain", category: "Clothing", subcategory: "Clothing — Uncategorized", productType: "clothing", sizes: ["_"] });
    product(r, d, "qa-loose-3", 3, { name: "Made Up Loose Bag Plain", category: "Accessories", subcategory: "Bags", productType: "clothing", sizes: ["_"] });
    product(r, d, "qa-loose-4", 4, { name: "Made Up Loose Runner Plain", category: "Footwear", subcategory: "Sneakers", productType: "sneaker", sizes: ["7", "8"], hubs: ["hub1"] });
  },
  // Missing Products (P16): made-up keep numbers, so a product that only Central holds has a place to go. Without them today's list leaves
  // every one out as "No policy". Shapes as in MissingProductsScreen.render.test.jsx and solveSections.render.test.jsx. Made up, for the fake backend only.
  "missing-policy": (r, d) => { const c = r.config.refillEngine, run = {};
    for (const p of d.SHOES) for (const s of p.sizes || []) run[d.enc(s)] = 2;
    c.footwearRunByLocation = { hub1: run, hub2: { ...run } }; c.categoryPolicy = {};
    // Garments: a category with sizes needs perSize, or its numbers speak for "one size" only (seatingCore.js, solvePlan.js categoryRun); Concrete is kept straight from
    // Central (missingRestock.render.test.jsx CONFIG). Two garments that only Central holds and nobody has asked for: they are the clothing cards.
    c.centralFedClothing = { concrete: 4 };
    product(r, d, "qa-missing-1", 15, { name: "Made Up Central Tee Plain", category: "Clothing", subcategory: "T-Shirts", categoryKey: "t-shirts", productType: "clothing" }, { central: 24 });
    product(r, d, "qa-missing-2", 16, { name: "Made Up Central Hoodie Plain", category: "Clothing", subcategory: "Hoodies & Sweatshirts", categoryKey: "hoodies", productType: "clothing" }, { central: 24 });
    for (const p of d.CLOTHES) if (p.categoryKey) c.categoryPolicy[p.categoryKey] = { ...((p.sizes || []).some((s) => s !== "_") ? { perSize: true } : {}), hub2: { target: 6, minQty: 2, reorderPoint: 2 }, "marathon-pe": { target: 3, minQty: 1, reorderPoint: 1 }, trophy: { target: 3, minQty: 1, reorderPoint: 1 } }; },
  // …and one of its sneakers received again yesterday (restockCore.js: settings/restocks/t{firstAt}_{pid}): only such a card has a Hide.
  "missing-restock": (r, d) => { const at = d.NOW - d.DAY, pid = d.SHOES[4].id, key = `t${String(at).padStart(13, "0")}_${pid}`;
    r.settings.restocks = { [key]: { pid, firstAt: at, at, seenAt: at, restock: true, units: 6, sizes: { 8: { size: "8", qty: 6 } }, rev: 1, key } }; },
  // Photo Replacement (P22): three products added this month by the owner, whose own photo with its master is on them, so "Use this one"
  // is offered (src/utils/photoReplacement.js: createdBy.at after 29 Nov 2026 09:20, photoMaster.forUrl the current photo, photoMaster.by the person).
  "photo-queue": (r, d) => { ["Tee", "Cap", "Hoodie"].forEach((w, i) => { const id = `qa-photo-${i + 1}`, at = d.NOW - (6 - i) * d.DAY;
    product(r, d, id, 20 + i, { name: `Made Up New ${w} Plain`, createdBy: { uid: "qa-super", at } }, { hub2: 2 });
    r.products[id].photoMaster = { path: `qa/masters/${id}.jpg`, forUrl: r.products[id].photoUrl, by: "qa-super", at }; }); },
  // Social (P28), newest in their lists: a send the platform never confirmed (scripts/social/publish.mjs holds it as failed, needsCheck),
  // a reel with its story twin (functions/lib/social-twin.cjs), a damaged record whose caption is no text, and 30 more style references.
  "social-unsure": (r, d) => { r.social_posts["qa-post-unsure"] = post(d, 1, { status: "failed", needsCheck: true, caption: "Made-up unsure post, easy colours.", results: { instagram: { state: "sending", attempts: 1, at: d.NOW - d.HOUR }, facebook: { state: "ok", attempts: 1, at: d.NOW - d.HOUR } } }); },
  "social-twins": (r, d) => { r.social_posts["qa-post-reel"] = post(d, 2, { format: "reel", caption: "Made-up reel, easy colours." }); r.social_posts["qa-post-story"] = post(d, 2, { format: "story", caption: "Made-up reel, easy colours.", twinOf: "qa-post-reel", videoFrom: "qa-post-reel" }); },
  "social-broken": (r, d) => { r.social_posts["qa-post-broken"] = post(d, 3, { caption: { text: "not a text" } }); },
  "styles-many": (r, d) => { for (let i = 0; i < 30; i++) r.social_style_refs[`qa-ref-more-${i}`] = { type: "image", url: d.PRODUCTS[i].photoUrl, note: "", tags: ["studio"], enabled: true, addedAt: d.NOW - (10 + i) * d.DAY }; },
  // Network (P30): the two division names are not registered yet. Offline copies: two rejects from a phone that is not in the list
  // (src/device/deviceRejects.js: device_rejects/{South African day}/{device}/{key}).
  "network-bare": (r) => { delete r.network.sections; },
  "phone-unlisted": (r, d) => { const day = new Date(d.NOW + 2 * d.HOUR).toISOString().slice(0, 10); ((r.device_rejects ||= {})[day] ||= {})["qa-phone-x"] = Object.fromEntries([1, 2].map((n) => [`qa-reject-${n}`, { at: d.NOW - n * d.HOUR / 2, uid: "qa-u4", kind: "sold", ref: null, hub: "hub1", pid: d.SHOES[0].id, size: "7" }])); },
  // Online shop (P23), three products on fixed ids: a name suggested from the photo and not decided yet (src/utils/visionNaming.js
  // buildNameProposal); three photos at the shop's own storage address (made-up names, there is no such file); and one that is on
  // Shopify but switched off yesterday (publishAudit.js buildOffRecord), with nothing waiting for the reconciler.
  "publish-more": (r, d) => {
    const at = d.NOW - d.DAY, good = { condition: "Excellent — no visible wear" }, set = (id, more) => { const { nameProposal, ...n } = r.shopify_publish[id]; r.shopify_publish[id] = { ...n, ...good, ...more }; };
    set("p1700000039173", { nameProposal: { name: "Black Low-Top with Flat Sole", source: "vision", previousName: "Dune Low Triple Black", identity: { brand: "Kairo", model: "Dune Low", colourway: "Triple Black", confidence: 0.82, text: "Kairo Dune Low Triple Black" }, refusedFor: null, attempts: 1, visionModel: "made-up-model", proposedAt: at, status: "pending" } });
    set("p1700000038262", { media: [1, 2, 3].map((n) => ({ id: `qa-photo-${n}`, type: "photo", url: `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/qa-made-up%2F${n}.jpg?alt=media`, path: `qa-made-up/${n}.jpg`, source: "upload", addedAt: at + n })) });
    const off = { at, actor: "qa-super", reasonCode: "switched_off", detail: "switched off with the On/Off control on the product page" };
    set("p1700000037351", { state: "live", liveState: "off", desiredState: "off", nameApprovedAt: at - d.DAY, cleanNameSource: "manual", lastOff: off, offLog: { [at]: off } });
  },
  // Layby parcels (P05): two more requests at Hub 1 whose sale is there, so the parcel's photo and size show: one item, and two items
  // (src/components/layby/laybyItems.js reads pos/sales/{saleId}/lineItems; the pull is as src/components/layby/SCHEMA.md has it).
  "layby-parcels": (r, d) => {
    const line = (p, size) => ({ productId: p.id, size, name: p.name, brand: p.brand, qty: 1, refundedQty: 0 });
    for (const [n, name, lines] of [["one", "Testing Parcel One", { L1: line(d.SHOES[5], "8") }], ["two", "Testing Parcel Two", { L1: line(d.SHOES[7], "5.5"), L2: line(d.SHOES[8], "11") }]]) {
      const id = `qa-layby-${n}`, invoiceNo = n === "one" ? "L-00091" : "L-00092", itemCount = Object.keys(lines).length, at = new Date(d.NOW - (n === "one" ? 2 : 3) * d.HOUR).toISOString(), dueDate = new Date(d.NOW + 20 * d.DAY).toISOString().slice(0, 10);
      const both = { laybyId: id, saleId: `qa-sale-${n}`, invoiceNo, storageHub: "hub1", customerName: name, customerPhone: "0710000000", itemCount, balanceRemaining: 129900, dueDate };
      r.laybys[id] = { ...both, status: "pullRequested", originStore: "marathon-pe", createdAt: at };
      r.laybyPulls[`qa-pull-${n}`] = { ...both, pullId: `qa-pull-${n}`, status: "pending", disposition: "collect", requestingStore: "marathon-pe", requestedAt: at };
      ((r.pos ||= {}).sales ||= {})[`qa-sale-${n}`] = { lineItems: lines };
    }
  },
  // Concrete (P22), newest in the lists: a tee whose brand nobody has confirmed since it was marked, with a photo at a web address (the
  // house style takes no other), and a hoodie with a made photo waiting for approval (src/utils/concreteHouseStyle.js) and a Concrete listing.
  "concrete-more": (r, d) => {
    const at = d.NOW - d.DAY, tee = "qa-concrete-1", hoodie = "qa-concrete-2", file = (n) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/qa-made-up%2F${n}.jpg?alt=media`;
    const mark = { concreteProduct: true, concreteProductSetBy: "qa-super", concreteProductSetAt: at, listOnConcrete: true, listOnConcreteSetBy: "qa-super", listOnConcreteSetAt: at };
    product(r, d, tee, 5, { name: "Made Up Concrete Tee Plain", category: "Clothing", subcategory: "T-Shirts", productType: "clothing", photoUrl: file("tee"), ...mark });
    product(r, d, hoodie, 6, { name: "Made Up Concrete Hoodie Plain", category: "Clothing", subcategory: "Hoodies", productType: "clothing", photoUrl: file("hoodie"), ...mark, brandVerifiedAt: at + 60000, brandVerifiedBy: "qa-super" });
    Object.assign(((r.settings ||= {}).concreteOnlyIndex ||= {}), { [tee]: true, [hoodie]: true });
    (r.concrete_house_style ||= {})[hoodie] = { status: "awaiting_approval", requestedAt: at + d.HOUR, requestedBy: "qa-super", attempts: 1, estimateUsd: 0.16, url: file("hoodie-studio"), path: "qa-made-up/hoodie-studio.jpg", model: "made-up-model", costUsd: 0.157, generatedAt: at + 2 * d.HOUR, subjectUrl: file("hoodie") };
    (r.shopify_publish_concrete ||= {})[hoodie] = { state: "awaiting", cleanName: "Concrete Hoodie Plain", cleanNameSource: "manual", condition: "Excellent — no visible wear", updatedAt: at };
  },
  // Restock (P07): the tee sold at Hub 2 today, already answered (restock_requests/{date}/{product}/{size}, App.jsx writeSourceResponse), and a
  // preview the engine wrote in shadow mode for Hub 1 (functions/refill-scan.cjs, SHDWrr rows).
  "source-more": (r, d) => {
    const day = Object.keys(r.restock_requests)[0], sale = Object.values(r.restock_log[day]).find((e) => e.hub === "hub2" && e.productId === d.CLOTHES[0].id) || Object.values(r.restock_log[day]).find((e) => e.hub === "hub2" && e.size !== "_");
    (r.restock_requests[day][sale.productId] ||= {})[d.enc(sale.size)] = { response: "available", respondedOn: day };
    const p = d.SHOES[4], at = new Date(d.NOW - d.HOUR).toISOString();
    r.refill_requests[`SHDWrr-hub1-${p.id}-6`] = { productId: p.id, size: "6", qty: 2, requestingLocation: "hub1", status: "open", shadow: true, requestSource: "scan", createdFrom: { engine: true, shadow: true, runId: "qa-run", source: "central" }, createdAt: at };
  },
  // Find by the tongue label (P01): one style number claimed by one shoe (/style_code_index/{code}, functions/lib/style-code-siblings.cjs).
  "code-index": (r, d) => { const p = d.SHOES[2]; r.style_code_index = { ...r.style_code_index, [p.styleCode.replace(/[^A-Z0-9]/gi, "").toUpperCase()]: { productId: p.id, claimedAt: d.NOW - 90 * d.DAY, claimedBy: "qa-super" } }; },
  // Catalogue (P19): one shoe with two extra angles, and two shoes saved without a style code, each with its reason (src/config/styleCode.js).
  "catalogue-more": (r, d) => {
    const more = (p, x) => { r.products[p.id] = { ...r.products[p.id], ...x }; }, exempt = (reason) => ({ styleCodeExempt: true, styleCodeExemptReason: reason, styleCodeExemptBy: "qa-super", styleCodeExemptAt: d.NOW - d.DAY });
    more(d.SHOES[2], { gallery: [d.SHOES[9].photoUrl, d.SHOES[10].photoUrl] });
    more(d.SHOES[12], exempt("no_code_exists")); more(d.SHOES[13], exempt("label_missing"));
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
// readStyleCodeLabel, every field the real one returns (functions/styleCode/readStyleCodeLabel.js runLabelRead). No picture is read here.
const dash = (c) => `${c.slice(0, -3)}-${c.slice(-3)}`;
const label = (candidates, more) => ({ candidates, displayCandidates: candidates.map(dash), autoPick: null, autoPickDisplay: null, layoutKey: null, preferred: null, preferredDisplay: null, tokens: ["AIRSTRIDE", "ORANGE", "SAIL", "VELO"], colorway: null, upc: null, modelName: null, source: "vision", fromCache: false, brand: null, size: null, confidence: null, tier2Used: false, errors: [], ...more });
const said = new Set(), answered = new Set();
const once = (key, code, words) => { if (!said.has(key)) { said.add(key); throw refuse(code, words); } };
const madePhoto = (at, url, code, more) => ({ code, url, path: `new_arrivals/${code}.jpg`, at, model: "made-up-model", promptVersion: "qa", method: "full", provider: "gemini", houseStyle: "marathon", layers: {}, how: { code, draftCount: 0 }, plate: "junid-shoe", kind: "shoe", costUsd: 0.1, costZar: 1.9, costEstimated: false, usdZar: 19, ...more });
const withPhotos = (it, i, d) => {
  const t1 = d.NOW - (i + 3) * d.HOUR, t2 = d.NOW - (i + 2) * d.HOUR, g1 = `qa-gen-${i + 1}a`, g2 = `qa-gen-${i + 1}b`, other = d.SHOES[i + 8].photoUrl;
  return { ...it, currentGen: g2, generations: { [g1]: madePhoto(t1, other, `G-00${i + 1}1`, i === 0 ? { loved: true, lovedAt: t1 + 60000 } : {}), [g2]: madePhoto(t2, it.generatedUrl, `G-00${i + 1}2`) } };
};
// A finished photo on a Black Friday row, as viewItem draws it (functions/blackFriday/core.cjs): the new photo shows at once.
const madeRow = (row, genId) => ({ ...row, use: "generated", genId, sig: genId, aiGenId: genId, generatedUrl: row.photo, shown: row.photo, shownFrom: "ai", houseStyle: "marathon", generations: 1, generating: false, failed: null });

let plates = null;
const BOX = { left: 0.25, top: 0.2, right: 0.75, bottom: 0.8 };
const plate = (url, which, version, at, test, more) => ({ url, sourceUrl: url, spec: which === "set" ? { items: [{ ...BOX, right: 0.48 }, { ...BOX, left: 0.52 }] } : { box: BOX }, specSource: "measured", version, madeAt: at, approvedAt: null, costZar: 3.9, test, ...more });
const plateTest = (d, at) => ({ url: d.CLOTHES[9].photoUrl, whiteUrl: null, error: null, pid: d.CLOTHES[9].id, name: d.CLOTHES[9].name, at, costZar: 3.8 });
const plateRows = (d) => {
  const at = d.NOW - 2 * d.DAY, pic = (i) => d.CLOTHES[i].photoUrl, ok = { approvedAt: at + d.HOUR };
  return {   // label, what and from: functions/newArrivals/studio/concrete.mjs PLATES
    single: { approved: plate(pic(5), "single", "v1", at, plateTest(d, at), ok), draft: plate(pic(6), "single", "v2", at + d.DAY, plateTest(d, at + d.DAY)), making: null, label: "PLATE-SINGLE", what: "the single vertical post with one wooden hanger", from: "the pink pants photo" },
    set: { approved: null, draft: plate(pic(7), "set", "v3", at + d.DAY, null), making: null, label: "PLATE-SET", what: "the T-bar with two wooden hangers", from: "the black tracksuit photo" },
    bag: { approved: plate(pic(8), "bag", "v4", at, plateTest(d, at), ok), draft: null, making: null, label: "PLATE-BAG", what: "the raw concrete cube plinth in front of the grey concrete wall", from: "the bag on the plinth photo" },
  };
};

export const ANSWERS = {
  // Black Friday (P24). bf-ticks: one tick kept on the server an hour ago (loadSelection: { at, sigs, label }). bf-made: the
  // photo queue has finished one photo (genQueue.js status), on the SECOND product to review, so bf-ticks' product keeps its photo.
  // bf-sneakers: BF Candidates' Sneakers tab holds shoes, with the category in `cat` (bfCandidates/core.cjs viewRow has no `kind`).
  "bf-ticks": { bfCampaignList: (x, d) => { const a = d.usual(x); return { ...a, selection: { at: d.NOW - d.HOUR, sigs: { [a.review[0].pid]: "current" }, label: null } }; } },
  "bf-made": { bfGenQueue: (x, d) => { if (x?.action !== "status") return undefined; const at = d.NOW - 60000, genId = `g${at - 30000}`, r = CALL(d, "bfCampaignList").review[1]; return { queued: [], review: [{ pid: r.pid, at, startId: genId, row: madeRow(r, genId), costZar: 1.2, costEstimated: false }] }; } },
  "bf-sneakers": { bfSaleList: (x, d) => { const a = d.usual(x); if (x?.tab !== "sneakers") return undefined; const rows = a.rows.slice(3, 11).map((r, i) => { const p = d.SHOES[i + 10]; return { ...r, pid: p.id, name: p.name, tab: "sneakers", cat: p.categoryKey, photo: p.photoUrl, ownPhoto: p.photoUrl, stockPrice: p.stockPrice || 200, retailPrice: p.retailPrice || 350 }; }); return { ...a, tab: "sneakers", rows, total: rows.length }; } },
  // bf-photos: the first product to review has a made photo beside the one it shows, the second shows its made photo, two are
  // posted, two rejected (functions/blackFriday/core.cjs viewItem, galleryOf, postingOf, viewSection). bfc-photos: the first
  // candidate shows a chosen made photo (bfCandidates/core.cjs viewRow photoChoice).
  // The last text boxes a phone can show (S161): the posting times, a sale whose end date has passed, a till that types its total.
  "bf-times": { bfCampaignList: (x, d) => ({ ...d.usual(x), brain: { paused: false, albumMax: 30, posted: 0, remaining: 2, todayPhotos: 40, days: { [new Date(d.NOW).toISOString().slice(0, 10)]: [{ i: 0, at: "18:00", size: 20, status: "planned" }] } } }) },
  "sale-ended": { bfSaleList: (x, d) => ({ ...d.usual(x), endPassed: true }) },
  // (its till is typed on the terminal's own row too, below in DATA)
  "slip-typed": { cardBatchCapture: (x, d) => { const a = d.usual(x); return x?.action === "slipTills" ? { ...a, tills: a.tills.map((t) => ({ ...t, typed: true })) } : a; } },
  // Find online (S161): eight made-up photos, so the sheet is longer than the screen.
  "web-photos": { bfPhotoSource: (x, d) => ({ query: "made up", candidates: d.SHOES.slice(0, 8).map((p, i) => ({ imageUrl: p.photoUrl, thumb: p.photoUrl, site: `shop-${i + 1}.example`, width: 1200, height: 1200, pageUrl: "https://shop.example/" })) }) },
  "bf-photos": { bfCampaignList: (x, d) => {
    const a = d.usual(x), [r0, r1, ...rest] = a.review, at = d.NOW - d.DAY, url = (i) => d.SHOES[i].photoUrl;
    const gen = (r, i) => ({ ...r, aiGenId: `qa-bf-${i}`, generatedUrl: url(i), generations: 1, houseStyle: null, gallery: [{ id: "app", url: r.photo, label: "Original" }, { id: `qa-bf-${i}`, url: url(i), label: "AI" }] });
    const posted = rest.slice(-2).map((r, i) => ({ ...r, tab: "posted", posted: at - i * d.HOUR, postedN: 1, postedLast: at - i * d.HOUR, repostQueued: false, postedBrain: true, sendingAt: null }));
    const rejected = d.CLOTHES.slice(20, 22).map((p, i) => ({ pid: p.id, name: p.name, section: "main", at: at - i * d.HOUR }));
    return { ...a, review: [{ ...gen(r0, 11), sig: "current" }, { ...gen(r1, 12), use: "generated", genId: "qa-bf-12", sig: "qa-bf-12", shown: url(12), shownFrom: "ai", houseStyle: "marathon" }, ...rest.slice(0, -2)], posted, rejected, totals: { ...a.totals, review: a.review.length - 2, rejected: 2 } };
  } },
  "bfc-photos": { bfSaleList: (x, d) => { const a = d.usual(x); return { ...a, rows: a.rows.map((r, i) => (i ? r : { ...r, photo: d.SHOES[13].photoUrl, photoChoice: { use: "generated", at: d.NOW - d.HOUR } })) }; } },
  // The intake pop-up (P09): the server refuses every tap, in its own words (functions/lib/intake-autosolve.cjs), so the way out is offered.
  "intake-refuse": {
    intakeAutoSolveConfirm: () => { throw refuse("failed-precondition", "This product was deactivated — nothing is raised for it."); },
    intakeAutoSolveChoose: () => { throw refuse("failed-precondition", "This product was deactivated."); },
    intakeAutoSolveCancel: () => { throw refuse("failed-precondition", "This product is not waiting for a refill."); },
  },
  // Broadcast (P27) and Team (P25): the server is out of reach or refuses, once, then answers (functions/index.js getBroadcastGroups,
  // sendBroadcast, updateStaffPassword).
  "groups-down": { getBroadcastGroups: () => { once("groups", "unavailable", "Broadcast service unreachable."); return undefined; } },
  "send-down": { sendBroadcast: () => { once("send", "unavailable", "Broadcast service unreachable."); return undefined; } },
  "pin-refused": { updateStaffPassword: () => { once("pin", "internal", "Could not update PIN."); return { success: true }; } },
  // Concrete plates (P22; functions/concretePlates/concretePlates.js viewOf): PLATE-SINGLE has a new one with its test photo beside the
  // approved one, PLATE-SET a new one without a test, PLATE-BAG an approved one. Approve, discard, make and test change them as there.
  "plates": { concretePlates: (x, d) => {
    const at = d.NOW - d.DAY, p = plates || (plates = plateRows(d)), which = String(x?.which || ""), cur = p[which], view = (k) => { const { label, what, from, ...v } = p[k]; return v; };
    if (x?.action === "get") return { ok: true, plates: JSON.parse(JSON.stringify(p)) };
    if (!cur) throw refuse("invalid-argument", "which is single, set, bag.");
    if (x.action === "approve" || x.action === "discard") {
      if (!cur.draft) throw refuse("failed-precondition", `Can't ${x.action} — there is no new plate waiting.`);
      if (x.action === "approve") cur.approved = { ...cur.draft, approvedAt: d.NOW };
      cur.draft = null;
    } else if (x.action === "make") cur.draft = plate(d.CLOTHES[7].photoUrl, which, `v${at + d.HOUR}`, at + d.HOUR, null);
    else if (x.action === "test") { const test = plateTest(d, d.NOW); cur.draft = { ...cur.draft, test }; return { ok: true, which, test, kept: true, plate: view(which) }; }
    return { ok: true, which, plate: view(which) };
  } },
  // Sale re-tag list (P01): two products whose sale has ended (functions/bfCandidates/core.cjs storeList, `back`).
  "retag-back": { bfSaleStoreList: (x, d) => { const a = d.usual(x); return { ...a, stores: a.stores.map((s, i) => (i ? s : { ...s, back: [d.SHOES[1], d.SHOES[3]].map((p, k) => ({ pid: p.id, name: p.name, was: 299 + k * 100, qty: 2 + k, photo: p.photoUrl, endedAt: d.NOW - (5 + k) * d.HOUR })) })) }; } },
  // Catalogue (P19): the words of a label filed against that shoe (functions/lib/label-identity.cjs buildIdentityMap), and a box that is
  // found while the brand has others to choose from (functions/boxFinder/core.cjs viewOf).
  "catalogue-more": {
    productIdentity: (x, d) => { const a = d.usual(x), map = a?.map || {}, id = d.SHOES[2].id; return { map: { ...map, [id]: { c: map[id]?.c || [], a: [["VELO", "TESTING", "WORDS"]] } } }; },
    boxFind: (x, d) => (x?.action === "find" && x.again !== true ? { ...d.usual(x), choices: d.usual({ ...x, again: true }).choices } : undefined),
  },
  // Central's website orders (P10): two to pull and one to put back (functions/webShelf/index.js listFor). An answered one is
  // gone from the next list, as the real record is no longer open (functions/displayChecks/completeCheck.js).
  "web-shelf": {
    webShelfList: (x, d) => {
      if (x?.loc !== "central") return undefined;
      const row = (n, kind, more) => ({ key: `qa-web-${n}`, checkId: `qa-check-${n}`, kind, productId: d.CLOTHES[n].id, productName: d.CLOTHES[n].name, size: "M", qty: 1, orderNumber: 1070 + n, ref: `#${1070 + n}`, photoUrl: d.CLOTHES[n].photoUrl, checkProperly: false, createdAt: d.NOW - (5 - n) * d.HOUR, ...more });
      const webRows = [row(1, "online_pick"), row(2, "online_pick", { qty: 2, checkProperly: true }), row(3, "online_return")].filter((w) => !answered.has(w.key));
      return { ok: true, loc: "central", saDate: "2026-12-23", on: false, webRows, checks: [], today: { found: 0, notFound: 0, counted: 0, corrected: 0, listed: 0, units: 0 }, left: 0 };
    },
    completeDisplayCheck: (x, d) => { if (!String(x?.key).startsWith("qa-web-")) return undefined; answered.add(x.key); return { ok: true, result: x.result, completedAt: d.NOW, overridden: false }; },
  },
  // Add Product's gate (P20): the code belongs to a shoe we have; to two colourways; the catalogue knows it; the lookup is down.
  "code-owned": { resolveStyleCode: (x, d) => resolved(x, claimOf(d, d.SHOES[0])) },
  "code-two": { resolveStyleCode: (x, d) => resolved(x, claimOf(d, d.SHOES[0], d.SHOES[1])) },
  "code-found": { resolveStyleCode: (x) => resolved(x, { found: true, source: "api", tier: 2, cached: true, model: { styleCode: String(x?.code || "").toUpperCase(), brand: "Velo", model: "Testing Court", name: "Velo Testing Court Plain Amber", colorwayName: "Plain Amber", productType: "sneakers", imageUrl: null, gtin: null, source: "api", fetchedAt: 1798000000000, raw: null } }) },
  "code-broken": { resolveStyleCode: (x) => resolved(x, { errors: [{ provider: "kicksdb", message: "kicksdb answered HTTP 503" }] }) },
  // Find by Label (P01): the photo shows one style number; two of them, the first one preferred; or only words.
  "label-one": { readStyleCodeLabel: () => label(["QA1000100"]) },
  "label-two": { readStyleCodeLabel: () => label(["QA1000100", "QA1001101"], { preferred: "QA1000100", preferredDisplay: "QA1000-100", source: "gemini", tier2Used: true }) },
  "label-words": { readStyleCodeLabel: () => label([], { tier2Used: true }) },
  // Still Saving (P20): the server is out of reach three times; refuses once; or keeps it with units received.
  "save-waits": { createProduct: (x) => { saves += 1; if (saves <= 3) throw refuse("unavailable", "This product is being saved right now. It will finish by itself."); return created(x); } },
  "save-refused": { createProduct: (x) => { saves += 1; if (saves === 1) throw refuse("failed-precondition", "That category is no longer available. Pick a category again."); return created(x); } },
  "save-received": { createProduct: (x) => created(x, { received: [{ size: "_", added: 4, movementId: "qa-received-1" }] }) },
  // New Arrivals (P22): every item with a photo has two made ones (functions/newArrivals/studio/record.mjs generationEntry, as
  // core.cardItem lets it through). The newer is the item's own; of the first item the earlier one is already loved.
  "arrivals-photos": { newArrivalsList: (x, d) => { const a = d.usual(x); return { ...a, items: a.items.map((it, i) => (it.status === "new" ? it : withPhotos(it, i, d))) }; }, newArrivalsHow: (x) => ({ code: x?.genId ? `G-${String(x.genId).slice(-4)}` : null, none: true }) },
  // Card Slip (P03): the server says ok but gives no receipt; the slip is then not "Sent" in either app.
  "slip-not-kept": { cardBatchCapture: (x) => (x?.action === "slip" ? { ok: true } : undefined) },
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

// ── ANSWERS THAT ARE ALWAYS ON (seed.js CALLABLES): asked for by the code typed or the action, so no job of before meets them ──
// Add Product's gate, by the code that is TYPED; every other code still gets { ok: true }. ZK5001-010 the catalogue knows,
// ZK5002-010 we have it, ZK5003-010 is two colourways of ours, ZK5004-010 the lookup is down.
const TYPED = { ZK5001010: "code-found", ZK5002010: "code-owned", ZK5003010: "code-two", ZK5004010: "code-broken" };
export const typedCode = (x, d) => { const n = TYPED[norm(x?.code)]; return n ? ANSWERS[n].resolveStyleCode(x, d) : { ok: true }; };
// Saves that need a person (functions/productSave/core.cjs findSaveIssues): newest first, between 30 minutes and 48 hours old.
export const saveIssues = (d) => ({ issues: [["Testing Gloves Plain Ruby", "1051", 2, ["photo"]], ["Testing Umbrella Plain Ruby", "1052", 5, ["photo", "barcode"]]]
  .map(([name, sku, h, missing]) => ({ productId: `p${d.NOW - h * d.HOUR}`, name, sku, savedAt: d.NOW - h * d.HOUR, missing, deviceId: null })), at: d.NOW });
// Find Box (functions/boxFinder/core.cjs boxFind; box = library.cjs boxView). The brand's box is found at once; "Search again"
// finds two to choose from. A made-up brand is no brand the server knows: known false (lib/box-brands.cjs brandOf).
export function boxAnswer(x, d) {
  const p = d.PRODUCTS.find((q) => q.id === x?.pid), brand = p?.brand || "Velo", key = String(x?.key || brand).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const pic = d.SHOES[5].photoUrl, box = { url: pic, thumb: pic, kind: "photo", from: "brand" }, of = p ? { pid: p.id } : {};
  const view = (more) => ({ brand, key, known: false, state: "none", choices: [], chosenId: null, ...more });
  const choices = [1, 2].map((n) => ({ id: `qa-box-${n}`, url: d.SHOES[n].photoUrl, thumb: d.SHOES[n].photoUrl, sourceUrl: null, pageUrl: null, title: `Made-up box ${n}`, score: 3 - n }));
  if (x?.action === "auto") return { offers: {} };
  if (x?.action === "find") return x.again === true ? { ...view({ state: "ready", choices }), ...of } : { ...view({ state: "found", box }), ...of };
  if (x?.action === "status") return p ? { ...view({ state: "found", box }), ...of } : view({ state: "ready", choices });
  if (x?.action === "choose") return { ...view({ state: "ready", choices, chosenId: x.id }), ...of };
  if (x?.action === "use") return { ok: true, key, brand, box, ...of };
  if (x?.action === "upload") return { brand, key, known: false, state: "found", box: { ...box, kind: "upload", from: "product" }, forBrand: x.forBrand === true, ...of };
  if (x?.action === "generate") return { brand, key, known: false, state: "generating", choices: [], ...of };
  return { ok: true };
}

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
