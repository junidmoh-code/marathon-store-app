// [S127-DUPLICATES] Step 6 — publish the confirmed groups. The ONLY RTDB writes this finder ever makes:
// /config/duplicates/ready and /config/duplicates/stats. Never products, stock, barcodes.
import { MAX_GROUPS, buildGroups, currentVerdicts, groupsMap, readyFingerprint, selectConfirmed, pmap } from "./lib.mjs";
import { readJson, writeJsonAtomic } from "./state.mjs";

export const READY_PATH = "config/duplicates/ready";
export const STATS_PATH = "config/duplicates/stats";

/** The stats doc (without updatedAt). Pure. */
export function buildStats({ products, shortlist, judged, confirmed, groups }) {
  const live = Object.values(products).filter((r) => r && !r.gone && !r.mergedInto && !r.deactivated && r.photo);
  const judgedNow = shortlist.filter((r) => judged[r.pairId]);
  return {
    scanned: { footwear: live.filter((r) => r.footwear).length, rest: live.filter((r) => !r.footwear).length },
    shortlisted: { footwear: shortlist.filter((r) => r.footwear).length, rest: shortlist.filter((r) => !r.footwear).length },
    judged: judgedNow.length, confirmed: confirmed.length, waiting: shortlist.length - judgedNow.length, readyGroups: groups.length,
  };
}

/** A printable copy of the payload: photo URLs shortened to their path (they can carry access tokens). */
const redact = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "photo" && typeof x === "string" ? x.split("?")[0] : x)));

export async function run({ rtdb, p, log = () => {}, dryRun = false, status = "ok", ServerValue = rtdb?.admin?.database?.ServerValue }) {
  const products = readJson(p.products, {}) || {};
  const shortlist = readJson(p.shortlist, []) || [];
  const judged = readJson(p.judged, {}) || {};
  const shortlistById = new Map(shortlist.map((r) => [r.pairId, r]));
  // candidates first (cheap), then fresh narrow reads for the pids that could be published
  const pre = selectConfirmed({ judged, shortlistById, products, fresh: Object.fromEntries(Object.keys(products).map((k) => [k, {}])), dismissed: null });
  const pids = [...new Set(pre.flatMap((x) => [x.a, x.b]))];
  const fresh = {};
  await pmap(pids, 16, async (pid) => {
    const [mergedInto, deactivated, name] = await Promise.all([rtdb.get(`products/${pid}/mergedInto`), rtdb.get(`products/${pid}/deactivated`), rtdb.get(`products/${pid}/name`)]);
    fresh[pid] = { mergedInto: mergedInto || null, deactivated: !!deactivated, deleted: name == null }; // no name = the product is gone
  });
  const dismissed = await rtdb.get("config/duplicates/dismissed");
  const confirmed = selectConfirmed({ judged, shortlistById, products, fresh, dismissed });
  const groups = buildGroups(confirmed, products, MAX_GROUPS, currentVerdicts({ judged, shortlistById, products }));
  const groupMap = groupsMap(groups); // a MAP keyed by groupId, strongest first
  const stats = { ...buildStats({ products, shortlist, judged, confirmed, groups }), status: String(status || "ok").slice(0, 200) };
  const last = readJson(p.published, null);
  let changed = !last || last.fingerprint !== readyFingerprint({ v: 1, groups: groupMap });
  // the local fingerprint says "unchanged": make sure the node is still really there (one tiny read) — rewrite it if not
  if (!changed && !dryRun && (await rtdb.get(`${READY_PATH}/v`)) == null) changed = true;
  const result = { candidates: pre.length, confirmedPairs: confirmed.length, groups: groups.length, changed, stats, dryRun };
  if (dryRun) {
    console.log("[dry-run] would write", READY_PATH, changed ? "(changed)" : "(unchanged: skipped)", JSON.stringify(redact({ v: 1, updatedAt: "<server timestamp>", groups: groupsMap(groups.slice(0, 5)) }), null, 1).slice(0, 4000));
    console.log("[dry-run] would write", STATS_PATH, JSON.stringify({ updatedAt: "<server timestamp>", lastRunAt: "<server timestamp>", ...stats }));
    return result;
  }
  // RTDB drops empty objects: with no groups `ready` is just { v, updatedAt } — readers treat a missing `groups` as {}.
  if (changed) {
    await rtdb.set(READY_PATH, { v: 1, updatedAt: ServerValue.TIMESTAMP, groups: groupMap });
    writeJsonAtomic(p.published, { fingerprint: readyFingerprint({ v: 1, groups: groupMap }), at: Date.now() });
  }
  await rtdb.set(STATS_PATH, { updatedAt: ServerValue.TIMESTAMP, lastRunAt: ServerValue.TIMESTAMP, ...stats });
  log("publish: done", result);
  return result;
}
