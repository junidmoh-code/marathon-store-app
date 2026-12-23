// setCategoryPolicy, the made-up answers (P17): every action answers in the shape functions/lib/category-policy-write.cjs
// returns (applyCategoryPolicy, buildPreview, previewProductTargets, modelGroupArming). The numbers are fixed and made up; nothing
// is kept between calls, except that an answer repeats what it was sent.
const DESTS = ["hub1", "hub2", "marathon-pe", "trophy"], CAP = 75, isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const FOOTWEAR = { label: "Footwear", armed: false, memberCategoryKeys: ["sneakers", "running-shoes"], policy: { hub1: { carriedOnly: true, target: 6, minQty: 2 } } };

/** The census's own extra records: one group, the link Pine may take, Concrete's clothing number, and entries that can be reverted. */
function records(c, { NOW, DAY, shoe }) {
  const members = FOOTWEAR.memberCategoryKeys.map((k) => c.categories.find((x) => x.key === k)).filter(Boolean), sum = (f) => members.reduce((n, m) => n + (m[f] || 0), 0);
  const group = {
    key: "group:footwear-all", isGroup: true, groupKey: "footwear-all", group: FOOTWEAR, label: FOOTWEAR.label, imageUrl: members[0].imageUrl, memberCategoryKeys: FOOTWEAR.memberCategoryKeys,
    members: members.map((m) => ({ key: m.key, label: m.label, products: m.products, units: m.units, imageUrl: m.imageUrl, ownPolicy: !!m.entry, armedOwn: m.armed, sizeRun: m.sizeRun, sizeRunEmpty: m.sizeRunEmpty, ownRowCells: m.ownRowCells, ownRowProducts: m.ownRowProducts })),
    armed: false, inTaxonomy: false, active: true, refused: false, rowOnly: false, sizeMode: "one", perSize: false, entry: FOOTWEAR.policy, policySource: "group", groupLabel: FOOTWEAR.label, memberOfGroup: null,
    effectiveEntry: FOOTWEAR.policy, armedEffective: ["hub1"], follows: {}, shapes: { hub1: "uniform" }, sizeRun: members[0].sizeRun, sizeRunExtra: [], sizeRunEmpty: false, sizeRunOneSize: false, sizeRunPartial: [], sizeRunCarriedBy: {}, sizeRunByMember: {}, sizeRunMembersWithRun: members.length, sizeRunOverStop: false,
    ownRowCells: sum("ownRowCells"), ownRowProducts: sum("ownRowProducts"), ownRowsByLocation: {}, products: sum("products"), units: sum("units"),
    carriage: Object.fromEntries(DESTS.map((d) => [d, { carries: members.some((m) => m.carriage[d].carries), products: members.reduce((n, m) => n + m.carriage[d].products, 0), units: members.reduce((n, m) => n + m.carriage[d].units, 0) }])),
    overriddenProducts: 0, overriddenCells: 0, legacyRowProducts: 0, legacyRowCells: 0, resolvesMapCells: 0, resolvesMapProducts: 0, footwearPolicy: true, footwearDrift: [],
  };
  const e = (id, days, rec) => ({ id, at: NOW - days * DAY, by: "Owner", status: "applied", ...rec }), armed = (target) => ({ hub1: { carriedOnly: true, target, minQty: 2 } });
  return {
    groups: { "footwear-all": FOOTWEAR }, groupEntries: [group], policyFollow: {}, policyFollowStored: null, policyFollowAllowed: { "marathon-pine": ["trophy"], concrete: ["trophy"] },
    centralFedStores: ["concrete"], centralFedClothing: { concrete: 2 }, concreteDivision: null, divisionKeeps: null,
    history: [...c.history,
      e("h-t", 3, { kind: "targets", productName: shoe.name, pid: shoe.id, loc: "marathon-pe", categoryKey: null, rowCount: 1, before: [{ sizeKey: "8", target: null }], after: [{ sizeKey: "8", target: 4 }], changes: [{ sizeKey: "8", field: "target", from: null, to: 4 }] }),
      e("h-c", 4, { kind: "centralFed", location: "concrete", before: null, after: 2 }),
      e("h-d", 5, { kind: "concreteDivision", before: { shopOnly: { perSize: 1, oneSize: 2 } }, after: { shopOnly: { perSize: 2, oneSize: 3 } } }),
      e("h-k", 6, { categoryKey: "sneakers", before: armed(5), after: armed(6), changes: [{ loc: "hub1", field: "target", from: 5, to: 6 }] })],
  };
}

const model = (key, requests, units) => ({ categoryKey: key, perSize: false, policySource: "category", policyGroupKey: null, products: 5, armedLocations: [], follows: {}, unarmedLegsWithRows: [], carriage: {}, legs: [], centralOnHand: 40, totalRequests: requests, totalUnits: units, passThroughRequests: 0, passThroughUnits: 0,
  liveRequests: requests, liveUnits: units, nonLiveLegs: [], overriddenProducts: 0, overriddenProductIds: [], legacyRowCells: 0, legacyRowProducts: 0, cap: CAP });

/** What a category's change is, field by field (functions/lib/category-policy.cjs diffCategoryPolicy, one number per place). */
function changesOf(before, after) {
  const b = isObj(before) ? before : {}, a = isObj(after) ? after : {}, out = [];
  for (const loc of [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => k !== "perSize").sort()) {
    if (b[loc] && !a[loc]) { out.push({ loc, field: "location", from: "armed", to: "removed" }); continue; }
    if (!b[loc] && a[loc]) out.push({ loc, field: "location", from: "not armed", to: "armed" });
    for (const f of ["target", "minQty", "reorderPoint"]) { const from = b[loc]?.[f] ?? null, to = a[loc]?.[f] ?? null; if (from !== to) out.push({ loc, field: f, from, to }); }
  }
  return out;
}

/** Boots' six old rows, all of its first product at Hub 1 (the census says 6 rows on 1 product). */
function oldRows(d, { PRODUCTS, NOW }) {
  const p = d.categoryKey === "boots" ? PRODUCTS.find((x) => x.categoryKey === "boots") : null;
  const all = p ? p.sizes.map((s) => String(s).replace(".", "_")).filter((s) => !s.includes("_")).slice(0, 6).map((sizeKey) => ({ loc: "hub1", pid: p.id, sizeKey, name: p.name, target: 3, minQty: 1, reorderPoint: null })) : [];
  const rows = d.loc ? all.filter((r) => r.loc === d.loc) : all;
  return { ok: true, action: "rows", categoryKey: d.categoryKey || null, groupKey: d.groupKey || null, rows, count: rows.length, total: all.length, matching: rows.length, truncated: false, narrowingHelps: false, limit: 300, loc: d.loc || null, locations: DESTS, byLocation: all.length ? { hub1: all.length } : {}, serverNowMs: NOW };
}

export function policyAnswer(d = {}, base, ctx) {
  const shoe = ctx.PRODUCTS.find((p) => p.id === "p1700000041906"), full = () => { const c = base(); return { ...c, ...records(c, { ...ctx, shoe }) }; };
  if (d.action === "census") return { action: "census", ...full(), rowLocations: DESTS, locations: DESTS, footwearDrift: [], maxUnitsPerIntent: null, cached: false, serverNowMs: ctx.NOW };
  if (d.action === "rows") return oldRows(d, ctx);
  const saved = d.dryRun === true ? { dryRun: true } : { historyId: "qa-history-1", history: full().history };
  if (d.action === "setCentralFed") return { ok: true, action: d.action, location: d.location, before: d.expectedBefore ?? null, after: d.perSize ?? null, ...saved };
  if (d.action === "setPolicyFollow") return { ok: true, action: d.action, location: d.location, before: d.expectedBefore ?? null, after: d.follows ?? null, ...saved };
  if (d.action === "setConcreteDivision") return { ok: true, action: d.action, before: d.expectedBefore ?? null, after: d.policy ?? null, ...saved };
  if (d.action === "setRows") return { ok: true, action: d.action, categoryKey: d.categoryKey || null, changes: (d.rows || []).flatMap((r) => ["target", "minQty", "reorderPoint"].filter((f) => (r.expected?.[f] ?? null) !== (r[f] ?? null)).map((f) => ({ loc: r.loc, pid: r.pid, sizeKey: r.sizeKey, field: f, from: r.expected?.[f] ?? null, to: r[f] ?? null }))), rowCount: (d.rows || []).length, ...saved };
  if (d.action === "setProductTargets") {
    const p = ctx.PRODUCTS.find((x) => x.id === d.pid), to = Object.fromEntries([...(d.rows || []).map((r) => [r.sizeKey, r.target]), ...(d.remove || []).map((k) => [k, null])]);
    const sizes = Object.keys(to).sort().map((k) => { const before = d.expected?.[k]?.target ?? null; return { sizeKey: k, onHand: 0, before, beforeSource: before === null ? null : "explicit", after: to[k], afterSource: to[k] === null ? null : "explicit", changed: before !== to[k] }; }), changed = sizes.filter((s) => s.changed);
    return { ok: true, action: d.action, loc: d.loc, pid: d.pid, changes: changed.map((s) => ({ sizeKey: s.sizeKey, field: "target", from: s.before, to: s.after })), ...(d.dryRun === true ? { before: d.expected || {}, foreign: [], serverNowMs: ctx.NOW } : { rowCount: sizes.length }), ...saved,
      preview: { loc: d.loc, pid: d.pid, name: p?.name || "", sizes, retracts: 0, unitsWanted: sizes.reduce((n, s) => n + (s.after || 0), 0), changedSizes: changed.length } };
  }
  if (d.action === "setGroup") {
    const g = d.group ?? null, keys = g?.memberCategoryKeys || [], perMember = keys.map((key) => ({ key, products: 5, requests: 4, units: 9, liveRequests: 4, policySource: "group", overriddenProducts: 0 }));
    const armModel = g?.policy && (g.armed === true || d.dryRun === true) ? { groupKey: d.groupKey, perMember, totalRequests: keys.length * 4, totalUnits: keys.length * 9, cap: CAP, exceedsCap: false } : null;
    return { ok: true, action: d.action, groupKey: d.groupKey, before: d.expectedBefore ?? FOOTWEAR, after: g, armModel, seatedOnlyLocations: [], ...(d.dryRun === true ? { armedNow: g?.armed === true, sizeRun: null, sizeRunPartial: null } : {}), ...saved };
  }
  if (typeof d.categoryKey === "string" && "policy" in d) {
    const entry = base().categories.find((x) => x.key === d.categoryKey)?.entry ?? null, before = d.expectedBefore ?? entry;
    return { ok: true, categoryKey: d.categoryKey, before, after: d.policy ?? null, changes: changesOf(before, d.policy), preview: { before: model(d.categoryKey, 3, 7), after: model(d.categoryKey, 4, 9) }, ...(d.dryRun === true ? { live: before } : {}), seatedOnlyLocations: [], ...saved };
  }
  return { ok: true };
}
