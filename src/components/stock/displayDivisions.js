// ─── DISPLAY REGISTRATION BY DIVISION (S78, Junid 15 Dec 2026) ───────────────
// Marathon = Marathon PE + Trophy. Concrete = Concrete + Pine. The two shops of a
// division never carry the same shoe, so the screen has no shop choice: ONE
// missing list, ONE requested list, ONE "on the wall" / "not on the wall" per
// division. Everything here MERGES WHEN READING — no stored record is moved or
// rewritten; a registration keeps its size and its original shop.
//
// Pure module (no firebase). The screen and the tests use the same functions.
import { sectionOf, sectionName, listLocations, wallAllows } from "../../utils/networkRegistry";
import { openRowIndex, divisionRequestKey } from "./displayRowCore";

/** The divisions a viewer can see: [{ key: "division_2", n: 2, label: "Marathon", shops: [...] }].
 *  A division is offered when the viewer can see ANY of its shops. */
export function displayDivisions(network, shopIds, canSee = () => true) {
  const byN = new Map();
  for (const s of shopIds) {
    const n = sectionOf(network, s);
    if (n === null || n === undefined) continue;
    if (!byN.has(n)) byN.set(n, { n, key: divisionRequestKey(n), label: sectionName(network, n), shops: [] });
  }
  for (const d of byN.values()) {
    const all = listLocations(network, { type: "store", section: d.n }).map((l) => l.id).filter((id) => shopIds.includes(id));
    d.shops = all;
  }
  return [...byN.values()].filter((d) => d.shops.some((s) => canSee(s))).sort((a, b) => b.n - a.n);   // Marathon (2) first
}

/** The gated hubs that serve ANY shop of the division, in registry hub order. */
export function divisionHubs(network, division, gatedHubs) {
  return gatedHubs.filter((h) => division.shops.some((s) => wallAllows(network, s, h)));
}

/** Missing list for the division: a shoe is on it only if NO shop of the division has it
 *  registered. `perShop` is one candidate list per shop (unregisteredAcrossHubs for that shop). */
export function mergeMissing(perShop) {
  if (!perShop.length) return [];
  const [first, ...rest] = perShop;
  const sets = rest.map((l) => new Set(l.map((c) => c.productId)));
  return first.filter((c) => sets.every((s) => s.has(c.productId)));
}

/** Registered displays across the division, one group per shoe: rows from every shop, each tagged
 *  with its own shop. Both sizes show when both shops hold a row. */
export function mergeRegistered(perShop, shops) {
  const by = new Map();
  perShop.forEach((list, i) => {
    for (const g of list) {
      const rows = g.rows.map((r) => ({ ...r, store: r.store || shops[i] }));
      const prev = by.get(g.productId);
      if (prev) prev.rows.push(...rows); else by.set(g.productId, { ...g, rows });
    }
  });
  return [...by.values()].sort((a, b) => String(a.productName).localeCompare(String(b.productName)));
}

/** One entry per shoe from several shops' wallRequestsFor lists (a division request shows in both).
 *  An open request outranks a resolved one; otherwise the newest wins. Open ids are unioned. */
export function mergeRequests(lists) {
  const by = new Map();
  const when = (e) => Date.parse(e.at || e.order?.createdAt || "") || 0;
  for (const e of lists.flat()) {
    const prev = by.get(e.productId);
    if (!prev) { by.set(e.productId, { ...e }); continue; }
    const ids = [...new Set([...(prev.openIds || []), ...(e.openIds || [])])].sort();
    // An open request outranks any resolved one; otherwise the newest wins, whatever its state.
    const better = e.state === "requested" ? (prev.state !== "requested" || when(e) > when(prev)) : (prev.state !== "requested" && when(e) > when(prev));
    by.set(e.productId, { ...(better ? e : prev), ...(ids.length ? { openIds: ids } : {}) });
  }
  return [...by.values()].sort((a, b) => when(b) - when(a));
}

/** The shop a NEW registration is stored under. The screen has no shop choice, but the record keeps
 *  one (the tills and the sale triggers read it): the shop of the division that has had a record for
 *  this shoe, else the division's first shop. A correction keeps its own row's shop. */
export function registerShopFor(division, rows, productId, existingRow = null) {
  if (existingRow?.store) return existingRow.store;
  for (const s of division.shops) if (rows && rows[s] && rows[s][productId]) return s;
  return division.shops[0];
}

/** Duplicates are per shop: two open rows at the SAME shop. A shoe registered once at each shop is
 *  not a duplicate (it shows once, with both sizes). → [{ productId, rows }] */
export function sameShopDuplicates(rows, shops) {
  const out = [];
  for (const [key, list] of openRowIndex(rows)) {
    const i = key.indexOf("::");
    if (!shops.includes(key.slice(0, i)) || list.length < 2) continue;
    out.push({ productId: key.slice(i + 2), rows: list.map((r) => ({ ...r, store: r.store || key.slice(0, i) })) });
  }
  return out;
}

/** S94: the shop a DIVISION send (a request naming a division and no shop) is stored under: the shop
 *  of the division that has had a record for the shoe, else the division's first shop. Null when the
 *  division has no shop. */
export function divisionSendShop(network, rows, divisionN, productId) {
  const shops = listLocations(network, { type: "store", section: divisionN }).map((l) => l.id);
  if (!shops.length) return null;
  return registerShopFor({ shops }, rows, productId);
}
