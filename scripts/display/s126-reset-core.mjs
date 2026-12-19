// S126-DISPLAYRESET — the pure planner (no firebase). Takes the state read per key and returns the writes.
export const DIV2_STORES = ["marathon-pe", "trophy"];
export const DIV2_HUBS = ["hub1", "hub2"];
export const DIV_KEY = "division_2";
export const BY = "system:s126-displayreset";
export const VIA = "s126-displayreset";
export const REASON = "reset";
// The ONLY paths this job may write.
export const WRITE_PREFIXES = [
  "settings/displayRows/marathon-pe/", "settings/displayRows/trophy/",
  "settings/displaySlots/marathon-pe/", "settings/displaySlots/trophy/",
  `settings/displaySent/${DIV_KEY}/`,
  "settings/hubSneakerCount/register/hub1/", "settings/hubSneakerCount/register/hub2/",
];

const slotLive = (s) => !!s && typeof s.sizeKey === "string" && s.sizeKey.length > 0 && s.sizeKey !== "_";
const evStamp = (at) => String(at).replace(/[.#$/[\]\s:]/g, "-");

export function closeRow(cur, at) {
  if (!cur || cur.status !== "open") return undefined;
  const e = `closed_${evStamp(at)}`;
  return {
    ...cur, status: "closed", closedAt: at, closedBy: BY, closedReason: REASON, closedVia: VIA, closedRef: null,
    events: { ...(cur.events || {}), [e]: { at, what: "closed", by: BY, detail: { reason: REASON, movementId: null } } },
  };
}
export function tombstoneSlot(cur, at) {
  return {
    ...cur, size: null, sizeKey: null, source: "division_reset", at, by: BY, orderId: null,
    prevSize: cur.size || null, resetFrom: { size: cur.size ?? null, sizeKey: cur.sizeKey, at: cur.at ?? null, source: cur.source ?? null },
  };
}
export function retireRegister(cur, at) {
  const q = Number(cur.qty) || 0;
  return { ...cur, qty: 0, bumps: Math.max(Number(cur.bumps) || 0, q), retiredAt: at, at, by: BY };
}

export function planMarathonReset(state, at) {
  const writes = [];
  const counts = { total: 0, byStore: {}, sent: 0, registerByHub: {}, rowsOpenProducts: 0 };
  const backupRows = {};
  for (const store of DIV2_STORES) {
    const c = (counts.byStore[store] = { openRows: 0, liveSlots: 0, products: new Set() });
    for (const [pid, node] of Object.entries(state.rows[store] || {})) {
      const open = Object.entries(node || {}).filter(([, r]) => r && r.status === "open");
      if (!open.length) continue;
      c.products.add(pid);
      backupRows[`${store}/${pid}`] = node;
      for (const [rowId, r] of open) {
        writes.push({ kind: "row", store, pid, path: `settings/displayRows/${store}/${pid}/${rowId}`, before: r, after: closeRow(r, at) });
        c.openRows++;
      }
    }
    for (const [pid, s] of Object.entries(state.slots[store] || {})) {
      if (!slotLive(s)) continue;
      c.products.add(pid);
      writes.push({ kind: "slot", store, pid, path: `settings/displaySlots/${store}/${pid}`, before: s, after: tombstoneSlot(s, at) });
      c.liveSlots++;
    }
  }
  for (const [pid, e] of Object.entries(state.sent || {})) {
    if (e === null || e === undefined) continue;
    writes.push({ kind: "sent", store: DIV_KEY, pid, path: `settings/displaySent/${DIV_KEY}/${pid}`, before: e, after: null });
    counts.sent++;
  }
  for (const hub of DIV2_HUBS) {
    counts.registerByHub[hub] = 0;
    for (const [k, r] of Object.entries(state.register[hub] || {})) {
      if (!r || !(Number(r.qty) > 0)) continue;
      writes.push({ kind: "register", store: hub, pid: r.productId || k.split("__")[0], path: `settings/hubSneakerCount/register/${hub}/${k}`, before: r, after: retireRegister(r, at) });
      counts.registerByHub[hub]++;
    }
  }
  for (const c of Object.values(counts.byStore)) { c.products = c.products.size; }
  counts.total = writes.length;
  return { writes, counts, backupRows };
}
