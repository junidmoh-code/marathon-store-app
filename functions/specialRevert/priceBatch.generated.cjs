// GENERATED — DO NOT EDIT. Source: src/utils/priceBatch.js (node scripts/build-price-batch-shared.mjs)
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/utils/priceBatch.js
var priceBatch_exports = {};
__export(priceBatch_exports, {
  BATCH_ACTIONS: () => BATCH_ACTIONS,
  PRICE_FIELDS: () => PRICE_FIELDS,
  asStoredPrice: () => asStoredPrice,
  buildPriceBatch: () => buildPriceBatch,
  buildRestoreBatch: () => buildRestoreBatch,
  computeRestoreDrift: () => computeRestoreDrift,
  normaliseLines: () => normaliseLines
});
module.exports = __toCommonJS(priceBatch_exports);
var PRICE_FIELDS = ["stockPrice", "retailPrice"];
var BATCH_ACTIONS = [
  "single_edit",
  "bulk_fill",
  "bulk_change",
  "special_start",
  "special_end",
  "restore"
];
var NULLABLE_TO = /* @__PURE__ */ new Set(["single_edit", "restore", "special_end"]);
var isKeySafe = (s) => typeof s === "string" && /^[A-Za-z0-9_-]+$/.test(s);
var asStoredPrice = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
var validPrice = (v) => v === null || typeof v === "number" && Number.isFinite(v) && v > 0;
var err = (code, message) => {
  const e = new Error(message);
  e.code = code;
  return e;
};
function normaliseSide(side, lineId, which) {
  if (!side || typeof side !== "object") throw err("bad_line", `${lineId}: missing ${which}`);
  const out = {};
  for (const k of Object.keys(side)) {
    if (!PRICE_FIELDS.includes(k)) throw err("bad_field", `${lineId}: unknown price field "${k}"`);
    const v = side[k] === void 0 ? null : side[k];
    if (!validPrice(v)) throw err("bad_value", `${lineId}: ${which}.${k} must be a positive number or null, got ${JSON.stringify(v)}`);
    out[k] = v;
  }
  return out;
}
function normaliseLines(lines, action) {
  if (!lines || typeof lines !== "object" || Object.keys(lines).length === 0) {
    throw err("empty_batch", "A price batch must contain at least one product.");
  }
  const out = {};
  for (const [pid, line] of Object.entries(lines)) {
    if (!isKeySafe(pid)) throw err("bad_product_id", `Unsafe product id "${pid}"`);
    const from = normaliseSide(line.from, pid, "from");
    const to = normaliseSide(line.to, pid, "to");
    const fromKeys = Object.keys(from).sort().join(",");
    const toKeys = Object.keys(to).sort().join(",");
    if (!toKeys) throw err("bad_line", `${pid}: no price fields`);
    if (fromKeys !== toKeys) throw err("bad_line", `${pid}: from records [${fromKeys}] but to writes [${toKeys}] — history must cover exactly what changes`);
    if (action !== "restore" && action !== "special_end" && !Object.keys(to).some((k) => to[k] !== from[k])) {
      throw err("noop_line", `${pid}: every field already holds the target value — drop no-op lines before applying`);
    }
    for (const k of Object.keys(to)) {
      if (to[k] === null && !NULLABLE_TO.has(action)) {
        throw err("bad_value", `${pid}: ${action} may not clear ${k} — bulk tools only assign real prices`);
      }
    }
    out[pid] = { name: String(line.name ?? ""), from, to };
  }
  return out;
}
function normaliseAux(aux) {
  if (aux == null) return null;
  if (!Array.isArray(aux) || aux.length === 0) throw err("bad_aux", "aux must be a non-empty array when present");
  return aux.map((a, i) => {
    if (!a || typeof a.path !== "string" || !/^specials\/[A-Za-z0-9_-]+$/.test(a.path)) {
      throw err("bad_aux", `aux[${i}]: only specials/{productId} may ride a price batch`);
    }
    return { path: a.path, from: a.from === void 0 ? null : a.from, to: a.to === void 0 ? null : a.to };
  });
}
function buildPriceBatch({ batchId, action, lines, aux = null, label = "", at, atMs, by = null, byEmail = null, restoresBatchId = null }) {
  if (!isKeySafe(batchId)) throw err("bad_batch_id", `Unsafe batchId "${batchId}"`);
  if (!BATCH_ACTIONS.includes(action)) throw err("bad_action", `Unknown action "${action}"`);
  if (typeof at !== "string" || !at) throw err("bad_stamp", "at (ISO) is required");
  if (typeof atMs !== "number" || !Number.isFinite(atMs)) throw err("bad_stamp", "atMs is required");
  if (action === "restore" && !isKeySafe(restoresBatchId || "")) throw err("bad_batch_id", "restore needs restoresBatchId");
  const cleanLines = normaliseLines(lines, action);
  const cleanAux = normaliseAux(aux);
  const count = Object.keys(cleanLines).length;
  const updates = {};
  for (const [pid, line] of Object.entries(cleanLines)) {
    for (const [field, v] of Object.entries(line.to)) {
      updates[`products/${pid}/${field}`] = v;
    }
  }
  if (cleanAux) for (const a of cleanAux) updates[a.path] = a.to;
  const record = {
    action,
    at,
    atMs,
    by,
    byEmail,
    label: String(label || ""),
    count,
    lines: cleanLines,
    ...cleanAux ? { aux: cleanAux } : {},
    ...restoresBatchId ? { restoresBatchId } : {}
  };
  const meta = {
    action,
    at,
    atMs,
    by,
    byEmail,
    label: record.label,
    count,
    ...restoresBatchId ? { restoresBatchId } : {}
  };
  updates[`price_history/${batchId}`] = record;
  updates[`price_history_index/${batchId}`] = meta;
  return { updates, record, meta };
}
function computeRestoreDrift(record, productsById) {
  const drift = [];
  for (const [pid, line] of Object.entries(record.lines || {})) {
    const p = productsById[pid];
    for (const [field, expected] of Object.entries(line.to)) {
      const current = p ? asStoredPrice(p[field]) : null;
      if (!p) {
        drift.push({ pid, field, expected, current: null, missing: true });
        continue;
      }
      if (current !== expected) drift.push({ pid, name: line.name, field, expected, current });
    }
  }
  return drift;
}
function buildRestoreBatch({ record, batchId, restoreBatchId, at, atMs, by = null, byEmail = null, currentById = {} }) {
  if (!record || typeof record !== "object") throw err("not_found", `Batch not found`);
  if (record.restoredAt) throw err("already_restored", `Batch was already restored at ${record.restoredAt}`);
  if (record.action === "special_start" || record.action === "special_end") {
    throw err("use_specials_card", "Specials batches are reversed on the Specials card (start ↔ end), so the specials node and the retail price move together.");
  }
  if (!isKeySafe(batchId) || !isKeySafe(restoreBatchId)) throw err("bad_batch_id", "Unsafe batch id");
  const lines = {};
  for (const [pid, line] of Object.entries(record.lines || {})) {
    const p = currentById[pid];
    const from = {};
    for (const field of Object.keys(line.to)) {
      from[field] = p ? asStoredPrice(p[field]) : line.to[field];
    }
    lines[pid] = { name: line.name || "", from, to: { ...line.from } };
  }
  const aux = record.aux ? record.aux.map((a) => ({ path: a.path, from: a.to === void 0 ? null : a.to, to: a.from === void 0 ? null : a.from })) : null;
  const { updates, record: restoreRecord, meta } = buildPriceBatch({
    batchId: restoreBatchId,
    action: "restore",
    lines,
    aux,
    label: `Restore of ${batchId}${record.label ? ` (${record.label})` : ""}`,
    at,
    atMs,
    by,
    byEmail,
    restoresBatchId: batchId
  });
  updates[`price_history/${batchId}/restoredAt`] = at;
  updates[`price_history/${batchId}/restoredBy`] = by;
  updates[`price_history/${batchId}/restoredByBatchId`] = restoreBatchId;
  updates[`price_history_index/${batchId}/restoredAt`] = at;
  return { updates, record: restoreRecord, meta };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BATCH_ACTIONS,
  PRICE_FIELDS,
  asStoredPrice,
  buildPriceBatch,
  buildRestoreBatch,
  computeRestoreDrift,
  normaliseLines
});
