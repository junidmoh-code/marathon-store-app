import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proposeName } from "./plan.mjs";
import { holdsFor } from "./holds.mjs";
import { agrees, room, roomSoon, noteOwnCall, readBrand, MODEL } from "./localModel.mjs";
import { isClear } from "./clear.mjs";
import { firstLook, verdict, catchUp } from "./new-products.mjs";
import { renameOne, undoOne, makeUndoStore, changedFrozen } from "./rename.mjs";

const to = (n) => proposeName(n)?.to ?? null;
describe("proposeName", () => {
  it.each([
    ["Golf t-shirt lacoster brown", "Lacoste golf t-shirt brown"],
    ["Tracksuits wh4764 lacoster black green", "Lacoste tracksuits wh4764 black green"],
    ["T-shirts bs 44662 boss blue", "Boss t-shirts bs 44662 blue"],
    ["Cap Hugo 6075074 boss baseball blue", "Hugo Boss cap 6075074 baseball blue"],
    ["Kelvin Klein bag black #C0610", "Calvin Klein bag black #C0610"],
    ["Paper bag LOUIS VUITTON orange large", "Louis Vuitton paper bag orange large"],
    ["Essentially bag brown #1", "Essentials bag brown #1"],
    ["Purple- bland jean", "Purple Brand jean"],
    ["Kids lacoster slide", "Kids Lacoste slide"],
    ["Loro pain at shirt  LP 7435#", "Loro Piana t shirt LP 7435#"],
    ["Sneaker Nike Air Max 97 white", "Nike Sneaker Air Max 97 white"],
    ["White Nike Air Force 1", "Nike White Air Force 1"],
    ["Cream Nike SB Dunk low", "Nike Cream SB Dunk low"],
    ["Cream Nike SB-Dunks low", "Nike Cream SB-Dunks low"],
    ["White Nike Air Forces", "Nike White Air Forces"],
    ["Shoes Nike-Air-Max 90", "Nike Shoes Air-Max 90"],
    ["Shoes Nike Air Maxes", "Nike Shoes Air Maxes"],
    ["SB Nike Dunk Low cream", "Nike SB Dunk Low cream"],
    ["Sport Nike Air tracksuit black", "Nike Air sport tracksuit black"],
  ])("%s → %s", (a, b) => { expect(to(a)).toBe(b); expect(to(b)).toBe(null); });
  it.each(["Nike Air Max 97 white", "Kids Nike Air Force white", "Air Force Nike Louis Vuitton black", "On Cloudventure 2 Loewe Green", "Rendttk pants off white 9707#",
    "Michael Jordan Chicago Bulls vest", "Supreme x Nike Air Force", "Yomo stylish golf shirt", "Jean pants 5230", "", null, "Bad Bunny x Adidas Campus", "Lacoste Audysol white", "Men's Nike tee", "Mens Nike tee", "Boys Lacoste shirt", "Ladies' Gucci belt"])("leaves %s alone", (n) => expect(to(n)).toBe(null));
});
describe("isClear: the list alone may decide", () => {
  it.each(["Golf t-shirt lacoster brown", "Cap Lacoste hh604l green", "Kelvin Klein bag black #C0610", "White Nike Air Force 1", "Paper bag LOUIS VUITTON orange large", "Pants  G STAR RAW 5238", "Empori arman tracksuits blue H-1029", "Cap hugo boss blue"])("yes: %s", (n) => { expect(proposeName(n)).not.toBe(null); expect(isClear(n)).toBe(true); });
  it.each(["T shirt hu 4013t boss black red", "YN new era fitted cap", "Purple-bland jean", "Cap karl black", "Essentially bag brown", "Loro pain at shirt  LP 7435#", "Nile blue shirt", "Cap Hugo 6075074 boss baseball blue",
    "Bag lv style Gucci", "Socks for Nike", "Tracksuit nike + adidas", "Shirt Supreme Louis Vuitton", "Hugo lacoste shirt", "Cap casa blanca", "Lacoste golf", "Dupe Gucci belt", "A.P.C. Nike tee", "Golf shirt Nike Sacai", "Golf shirt Nike Fred Perry", "Kids - Nike tee", "Watch Gucci copies", "Golf & Nike shorts", "Belt and Gucci buckle", "Laces to fit Nike", "Fred Perry Nike", "Dr Martens Gucci", "Sacai Nike waffle", "Tee Gucci Mane", "Plain shirt", "", null])("no: %s", (n) => expect(isClear(n)).toBe(false));
});
describe("holdsFor", () => {
  const P = { a: { name: "Guccl bag" }, b: { name: "Guccie bag" }, c: { name: "Lacoster white" }, d: { name: " lacoste  WHITE " }, e: { name: "Jean amiri N03" } };
  const rows = [["a", "Guccl bag", "Gucci bag"], ["b", "Guccie bag", "Gucci bag"], ["c", "Lacoster white", "Lacoste white"], ["e", "Jean amiri N03", "Amiri jean N03"]].map(([k, from, t]) => ({ k, from, to: t }));
  it("two proposals that end up equal, and a name another product has, are both held", () => { const h = holdsFor(rows, P); expect([...h.keys()].sort()).toEqual(["a", "b", "c"]); });
  it("a misspelt brand with a digit is not a lost code", () => expect(holdsFor([{ k: "z", from: "Dsqured2 jean 8811", to: "Dsquared2 jean 8811" }], { z: { name: "Dsqured2 jean 8811" } }).size).toBe(0));
  it.each(["Tracksuit (Nike)", "Shirt - Lacoste", "Golf shirt Lacoste/white", "Golf shirt Nike: white", "Tee (black Nike)", "Tee \"Nike\"", "Tee *Nike*", "Tee: Nike", "Tee #Nike", "Golf shirt, Lacosta, navy"])("loose punctuation is held: %s", (n) => expect(holdsFor([{ k: "z", from: n, to: to(n) }], { z: { name: n } }).get("z")).toMatch(/punctuation/));
  it("a lost code is held", () => expect(holdsFor([{ k: "e", from: "Jean amiri N03", to: "Amiri jean" }], P).get("e")).toMatch(/code/));
});
describe("new products", () => {
  const now = 1798030000000; const pid = `p${now - 2 * 36e5}`;
  it("asks about a correction, waits for a brand-new one, never looks twice, respects a person's rename", () => {
    expect(firstLook(pid, { name: "Golf lacoster" }, null, now).do).toBe("ask");
    expect(firstLook(`p${now - 6e4}`, { name: "Golf lacoster" }, null, now).do).toBe("wait");
    expect(firstLook(pid, { name: "Golf lacoster" }, { name: "Golf lacoster" }, now).do).toBe("skip");
    expect(firstLook(pid, { name: "Golf lacoster", previousNames: ["x"] }, null, now).do).toBe("skip");
    expect(firstLook(pid, { name: "Lacoste golf" }, null, now).do).toBe("skip");
  });
  it("applies only when list and model agree", () => {
    const plan = proposeName("Golf lacoster"); expect(verdict(plan, { brand: "Lacoste", written: "lacoster" }).apply).toBe(true);
    expect(verdict(plan, { brand: "", written: "" }).apply).toBe(false); expect(verdict(null, { brand: "Kiton", written: "kitton" })).toMatchObject({ apply: false });
    expect(agrees("Boss", "Hugo Boss")).toBe(true); expect(agrees("Dior", "Diesel")).toBe(false); expect(agrees("Hermes", "Hermès")).toBe(true);
  });
  const NOW = 1798050000000; const ps = (left, name = MODEL) => async () => ({ json: async () => ({ models: name ? [{ name, expires_at: new Date(NOW + left * 1e3).toISOString() }] : [] }) });
  const ask = (left, free, name) => room({ fetchFn: ps(left, name), free: async () => free, now: () => NOW });
  it("never loads the model under 65% free, uses a loaded one from 20%, and stops when Ollama is off", async () => {
    expect((await ask(0, 60, null)).ok).toBe(false); expect(await ask(0, 70, null)).toMatchObject({ ok: true }); expect((await ask(0, 40, "qwen3:4b")).ok).toBe(false);
    expect((await ask(200, 19)).ok).toBe(false); expect((await ask(200, 21)).ok).toBe(true); expect((await ask(200, null)).ok).toBe(false);
    expect((await room({ fetchFn: async () => { throw new Error("off"); }, free: async () => 90 })).ok).toBe(false);
  });
  it("keeps the unload time as it was, and does not start when the model is about to unload or the time is unknown", async () => {
    expect((await ask(200, 40)).keepS).toBe(300); expect((await ask(30, 40)).ok).toBe(false); expect(await room({ fetchFn: async () => ({ json: async () => ({ models: [{ name: MODEL }] }) }), free: async () => 40 })).toMatchObject({ ok: false, why: "unload time unknown" });
    let body; await readBrand("x", { keepS: 300, fetchFn: async (u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ message: { content: '{"brand":"","written":""}' } }) }; } }); expect(body.keep_alive).toBe("300s");
  });
  it("backs off while Jamie is using it", async () => {
    expect(await ask(298, 40)).toMatchObject({ ok: false, busy: true }); let left = 299, naps = 0; const o = { fetchFn: (...a) => ps(left)(...a), free: async () => 40, now: () => NOW };
    expect((await roomSoon({ ...o, sleep: async () => { naps++; left -= 16; } })).ok).toBe(true); expect(naps).toBe(1); left = 299; naps = 0;
    expect((await roomSoon({ ...o, sleep: async () => { naps++; } })).busy).toBe(true); expect(naps).toBe(3);
    await noteOwnCall({ fetchFn: ps(299) }); expect((await ask(299, 40)).ok).toBe(true); expect((await ask(297, 40)).busy).toBe(true); // its own call is not taken for his; a later one is
  });
});

it("catchUp brings a name changed since the copy was made, and refuses without a cursor", async () => {
  const log = { a1: { n: "products", k: "p2" }, a2: { n: "stock", k: "x" } }; const names = { p2: { name: "Lacoster white" } };
  const db = { ref: (p) => (p === "mirror_changes" ? { orderByKey: () => ({ startAt: () => ({ limitToFirst: () => ({ once: async () => ({ val: () => log }) }) }) }) } : { once: async () => ({ val: () => "Lacoste white" }) }) };
  expect(await catchUp(db, names, "a0")).toBe(true); expect(names.p2.name).toBe("Lacoste white"); expect(await catchUp(db, names, null)).toBe(false);
});

// A small in-memory database with the calls rename.mjs makes.
function fakeDb(root, { failUpdate = false } = {}) {
  const get = (p) => p.split("/").filter(Boolean).reduce((o, k) => o?.[k], root) ?? null;
  const set = (p, v) => { const ks = p.split("/").filter(Boolean); const last = ks.pop(); let o = root; for (const k of ks) o = o[k] ||= {}; if (v === null) delete o[last]; else o[last] = v; };
  const snap = (v) => ({ val: () => (v === null ? null : structuredClone(v)) });
  return { ref: (p = "") => ({
    once: async () => snap(get(p)), orderByChild: () => ({ equalTo: () => ({ once: async () => snap(get(p)) }) }),
    transaction: async (f) => { const v = f(get(p)); if (v === undefined) return { committed: false, snapshot: snap(get(p)) }; set(p, v); return { committed: true, snapshot: snap(v) }; },
    update: async (u) => { if (failUpdate) throw new Error("down"); for (const [k, v] of Object.entries(u)) set(k, v); },
  }) };
}
describe("renameOne / undoOne", () => {
  const W = { by: "test", uid: "u" }; const row = { k: "p1", from: "Golf lacoster", to: "Lacoste golf" };
  const root = () => ({ products: { p1: { id: "p1", name: "Golf lacoster", retailPrice: 350, barcodes: { L: "1" }, styleCodeNormalised: "X1" } }, refill_requests: { r1: { productId: "p1", status: "open" } } });
  it("renames, keeps the old name, touches nothing else, and undoes exactly", async () => {
    const r = root(), before = structuredClone(r.products.p1), store = makeUndoStore(mkdtempSync(join(tmpdir(), "bn-"))); const db = fakeDb(r);
    expect(await renameOne(db, row, { ...W, store })).toEqual({ ok: true, readBack: true });
    expect(r.products.p1).toMatchObject({ name: "Lacoste golf", previousNames: ["Golf lacoster"] }); expect(changedFrozen(before, r.products.p1)).toEqual([]);
    expect(Object.values(r.product_name_log.p1)[0]).toMatchObject({ from: "Golf lacoster", to: "Lacoste golf" }); expect(r.refill_requests.r1).toEqual({ productId: "p1", status: "open" });
    expect((await undoOne(db, row, { name: before.name, nameChangedAt: null, previousNames: null }, W)).ok).toBe(true); expect(r.products.p1).toEqual(before);
  });
  it("skips a name that changed since the proposal, and puts the name back when the write fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bn-")), store = makeUndoStore(dir); const r = root(); r.products.p1.name = "Other";
    expect((await renameOne(fakeDb(r), row, { ...W, store })).ok).toBe(false); expect(r.products.p1.name).toBe("Other");
    const q = root(); expect((await renameOne(fakeDb(q, { failUpdate: true }), row, { ...W, store })).ok).toBe(false); expect(q.products.p1.name).toBe("Golf lacoster");
    expect(JSON.parse(readFileSync(join(dir, "before-state.json"))).p1.name).toBe("Golf lacoster");
  });
  it("never changes a name the website title follows, nor one that would start a paid photo read", async () => {
    const store = makeUndoStore(mkdtempSync(join(tmpdir(), "bn-"))); const r = root(); r.shopify_publish = { p1: { liveState: "on" } };
    expect(await renameOne(fakeDb(r), row, { ...W, store })).toMatchObject({ ok: false, wait: true }); r.shopify_publish.p1.cleanName = "Polo in brown"; expect((await renameOne(fakeDb(r), row, { ...W, store })).ok).toBe(true);
    const q = root(); Object.assign(q.products.p1, { category: "Footwear", productType: "sneaker", photoUrl: "https://x/y.jpg" }); expect(await renameOne(fakeDb(q), row, { ...W, store })).toMatchObject({ ok: false, wait: true }); expect(q.products.p1.name).toBe("Golf lacoster");
  });
  it("a rename cut off between the name and its history can still be undone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bn-")), store = makeUndoStore(dir); const r = root(); const db = fakeDb(r); const real = db.ref; let cut = false;
    db.ref = (p = "") => { const x = real(p); if (p === "" && !cut) return { ...x, update: () => new Promise(() => { cut = true; }) }; return x; };
    renameOne(db, row, { ...W, store }); await new Promise((f) => setTimeout(f, 20)); expect(r.products.p1.name).toBe("Lacoste golf");
    const before = JSON.parse(readFileSync(join(dir, "before-state.json"))).p1; expect(JSON.parse(readFileSync(join(dir, "applied.json")))[0].to).toBe("Lacoste golf");
    expect((await undoOne(db, row, before, W)).ok).toBe(true); expect(r.products.p1.name).toBe("Golf lacoster");
  });
  it("an undo that could not be written can be run again", async () => {
    const r = root(), before = { name: "Golf lacoster", nameChangedAt: null, previousNames: null }; r.products.p1.name = "Lacoste golf"; r.products.p1.previousNames = ["Golf lacoster"];
    expect((await undoOne(fakeDb(r, { failUpdate: true }), row, before, W)).ok).toBe(false); expect(r.products.p1.name).toBe("Lacoste golf");
    expect((await undoOne(fakeDb(r), row, before, W)).ok).toBe(true); expect(r.products.p1.previousNames).toBeUndefined();
    expect(await undoOne(fakeDb(r), row, before, W)).toEqual({ ok: true, already: true });
  });
  it("an undo cut off after the name still restores the old-names list on the next run", async () => {
    const r = root(); Object.assign(r.products.p1, { previousNames: ["Golf lacoster"], nameChangedAt: 5 }); const before = { name: "Golf lacoster", nameChangedAt: null, previousNames: null };
    expect(await undoOne(fakeDb(r), row, before, W)).toEqual({ ok: true }); expect(r.products.p1.previousNames).toBeUndefined(); expect(r.products.p1.nameChangedAt).toBeUndefined();
  });
  it("undo leaves a product a person renamed since", async () => { const r = root(); r.products.p1.name = "By hand"; expect((await undoOne(fakeDb(r), row, { name: "Golf lacoster", nameChangedAt: null, previousNames: null }, W)).ok).toBe(false); expect(r.products.p1.name).toBe("By hand"); });
});
