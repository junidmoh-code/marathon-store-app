// ─── ENGINE of BfCandidatesScreen.jsx ───
// Moved out of BfCandidatesScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBfCandidatesEngine: the sale candidates card: lists, sale, extend, photos
// useBfCandidateRowEngine: one candidate row's price box
// useBfExtendEngine: the Extend sheet's date
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { photoToBase64 } from "../blackFriday/BlackFridayScreen";
import { useStageAsk } from "../shared/StageAsk";
import { startLookFor, concreteCapable, concretePlateNeed } from "../../utils/genLook";
import { useAutoBoxes } from "../shared/FindBox";
import { useStableList } from "../shared/useStableList";

/*@lift core1*/

const price = (p) => (Number.isInteger(Number(p)) ? `R${Number(p)}` : `R${Number(p).toFixed(2)}`);
const TAB_LABEL = { clothing: "Clothing", sneakers: "Sneakers", onsale: "On sale" };
const CUTOFFS = [{ key: "may", label: "May" }, { key: "june", label: "June" }, { key: "july", label: "July" }, { key: "august", label: "August" }];
const MAX_PICK = 500; // one tap = one call, so the warning covers the whole selection before anything is saved
/** A refusal from the shared photo callables, in this card's words. Pure. */
export function photoError(e) {
  const t = String((e && e.message) || e || "");
  if (/not in the campaign|not on the Black Friday card/i.test(t)) return "it is not on the Black Friday list yet, so a photo can't be made for it here. It joins that list at the 05:00 build if it has a stock price and a photo";
  return t.replace(/^.*?:\s(?=[A-Z])/, "").replace(/^No photo — /, "").replace(/^Failed, tap to retry — /, "").replace(/\s*[—-]\s*tap Generate again\.?$/i, "").replace(/\.$/, "") || "something went wrong";
}
// GENERATE (Junid 23 Nov 20:26: it said "generating" and the photo never arrived). The photo is made by a call that
// stays open for 40 s to 2 minutes; when that connection drops (the phone locks, the signal blips) the photo is still
// made and stored, but its id never reaches the phone. So the card never depends on it: it asks the photo store what
// landed every few seconds (and the moment the card is looked at again), shows it as it lands, and gives up at 3 minutes.
export const GEN_LIMIT_MS = 180_000;
export const GEN_POLL_MS = 5_000;
// Photos being made, kept on the device: a card closed or reloaded mid-way picks them up again.
const JOBS = "bfCandidates.photoJobs.";
const JOB_KEPT_MS = 15 * 60 * 1000; // past the generator's own 9-minute limit
const jobsOf = (who) => { try { return JSON.parse(window.localStorage.getItem(JOBS + who) || "{}") || {}; } catch { return {}; } };
const jobSet = (who, pid, job) => { try { const j = jobsOf(who); if (job) j[pid] = job; else delete j[pid]; window.localStorage.setItem(JOBS + who, JSON.stringify(j)); } catch { /* no storage */ } };
// The last answer per tab + cut-off, kept on this device FOR THE SIGNED-IN ACCOUNT (the key carries its uid: another
// account on the same device never sees it): the card opens with it at once and then refreshes. `gen` moves on every
// tap that changes what is on sale; an answer asked for before that tap is never kept.
const KEEP = "bfCandidates.v2.";
const kept = new Map();
let gen = 0;
function recall(key) {
  if (kept.has(key)) return kept.get(key);
  try { const v = JSON.parse(window.localStorage.getItem(KEEP + key) || "null"); if (v && Array.isArray(v.rows)) { kept.set(key, v); return v; } } catch { /* no storage: memory only */ }
  return null;
}
function keep(key, v, asked = gen) {
  if (asked !== gen) return;
  kept.set(key, v);
  try { window.localStorage.setItem(KEEP + key, JSON.stringify(v)); } catch { /* full or blocked: memory only */ }
}
/** Forget every kept answer (after a tap that changed what is on sale; and for tests). */
export function forgetKept() { gen += 1; kept.clear(); try { Object.keys(window.localStorage).filter((k) => k.startsWith(KEEP)).forEach((k) => window.localStorage.removeItem(k)); } catch { /* none */ } }
/**
 * What happened to the store alert, said apart from the sale itself (the sale is saved either way). stores: the
 * server's { loc: { n, tokens, delivered } | { error } } or { error }. Pure.
 */
export function alertLine(stores) {
  if (!stores || typeof stores !== "object") return "";
  if (typeof stores.error === "string") return " The store alert could NOT be sent: tell the stores yourself (they still see it on the re-tag list).";
  const all = Object.values(stores);
  if (!all.length) return " No store holds it, so no alert was needed.";
  const got = all.reduce((t, x) => t + (Number(x && x.delivered) || 0), 0), failed = all.filter((x) => x && x.error).length;
  const silent = all.filter((x) => x && !x.error && !(Number(x.delivered) > 0)).length;
  if (!got) return ` No phone got the store alert (${failed ? "it failed" : "nobody is assigned to those stores"}): staff see it on the re-tag list.`;
  return ` Alert sent to ${got} phone${got === 1 ? "" : "s"}${silent + failed ? `; ${silent + failed} store${silent + failed === 1 ? "" : "s"} got none (re-tag list only)` : ""}.`;
}
const errText = (e) => String((e && e.message) || e || "Something went wrong").replace(/^.*?:\s(?=[A-Z])/, "");

/** "Marathon PE 4 · Hub 2 6" from { loc: qty } (biggest first). Pure. */
export function locsLine(locs, names = {}) {
  return Object.entries(locs || {}).filter(([, q]) => Number(q) > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([loc, q]) => `${names[loc] || loc} ${q}`).join(" · ");
}
/** The sale dialog's check before anything is sent. → { price } | { error }. Pure. */
export function readPrice(text) {
  // "1,500" is R1500 (a comma before exactly three digits is a thousands comma); "99,50" is R99.50. As the server reads it.
  const t = String(text || "").replace(/^\s*R\s*/i, "").replace(/\s+/g, "");
  const n = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t.replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return { error: "Enter the sale price in rands." };
  return { price: Math.round(n * 100) / 100 };
}/*@end core1*/

export {
  price, TAB_LABEL, CUTOFFS, MAX_PICK, JOBS, JOB_KEPT_MS, jobsOf, jobSet, KEEP, kept, gen, recall, keep, errText,
};

export function useBfCandidatesEngine({ api, onExit }) {/*@lift useBfCandidatesEngine*/
  const { ask: askStages, sheet: lookSheet } = useStageAsk({ plateStatus: api.plateStatus });
  // THE STAGE SHEET here too (3 Dec 2026): this Generate's photo service runs Gemini alone, so Photoroom's tiles say so.
  const askLook = async (o) => (await askStages({ ...o, photoroom: false }))?.look || null;
  const [tab, setTab] = useState("clothing");
  const [cutoff, setCutoff] = useState("july");   // "In store since": the stock on hand arrived by the end of that month
  const [newEnd, setNewEnd] = useState("");       // only once the default end has passed: the end Junid picks for new sales
  const [bulkText, setBulkText] = useState("");   // the Select bar's one price for every ticked item
  const [view, setView] = useState(null);      // the server's answer for this tab + window
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [ticks, setTicks] = useState(() => new Set());
  const [busyPids, setBusyPids] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);  // { type: "sale" | "confirm" | "extend" | "removed", … }
  const [working, setWorking] = useState(null); // progress text of a tap in flight
  const seq = useRef(0);
  const [making, setMaking] = useState({});    // { pid: progress text } while a photo is being made / uploaded
  const [failed, setFailed] = useState({});    // { pid: { reason, since } }: a Generate that did not land, with Retry
  const fileRef = useRef(null);
  // AUTO MODE (Find box): shoe rows whose photo shows a plain/brown box and whose brand has a box picked already.
  const boxOffers = useAutoBoxes(api, rows);
  const replaceFor = useRef(null);

  const who = (api.uid && api.uid()) || "anon";  // whose kept answers these are
  const [stale, setStale] = useState(false);     // showing a kept answer while the fresh one is on its way
  // THE ROWS AS DRAWN: frozen per tab + cut-off; Refresh (refreshN) starts them again from the data.
  // (rowsFor moves on in the same render the rows are emptied for a new tab, so the old tab's rows never linger greyed.)
  const [refreshN, setRefreshN] = useState(0);
  const [rowsFor, setRowsFor] = useState(`${tab}|${cutoff}`);
  const list = useStableList(rows, { getKey: (r) => r.pid, resetKey: `${rowsFor}|${refreshN}` });
  const listRef = useRef(list);
  listRef.current = list;
  // The list as it was AT THE TAP: a write that lands after a tab switch labels nothing on the new tab.
  const markDone = (lst, pids, label) => { for (const p of pids) lst.markDone(p, label); };
  const load = useCallback(async (t = tab, w = cutoff, { quiet = false } = {}) => {
    const mine = ++seq.current;
    const key = `${who}.${t}.${w}`;
    const asked = gen;
    // The kept answer first, at once; the fresh one replaces it when it lands.
    const old = quiet ? null : recall(key);
    if (old) { setView(old); setRows(old.rows || []); setStale(true); }
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const v = await api.list(t, w, 0);
      keep(key, v, asked);
      if (mine !== seq.current) return;
      setView(v); setRows(v.rows || []); setStale(false);
    } catch (e) { if (mine === seq.current) setError(errText(e)); }
    finally { if (mine === seq.current) setLoading(false); }
  }, [api, tab, cutoff, who]);
  useEffect(() => { setRows([]); setRowsFor(`${tab}|${cutoff}`); setTicks(new Set()); load(tab, cutoff); }, [tab, cutoff]); // eslint-disable-line react-hooks/exhaustive-deps
  // The other tabs are fetched ahead, once the first answer is in: a tab switch shows its list at once.
  useEffect(() => {
    let live = true;
    const ahead = setTimeout(() => {
      const asked = gen;
      for (const t of Object.keys(TAB_LABEL)) if (t !== tab && !kept.has(`${who}.${t}.${cutoff}`)) api.list(t, cutoff, 0).then((v) => { if (live) keep(`${who}.${t}.${cutoff}`, v, asked); }).catch(() => {});
    }, 1200);
    return () => { live = false; clearTimeout(ahead); };
  }, [api, cutoff]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = async () => {
    const mine = seq.current; // a page asked for under another tab or window is thrown away
    try {
      const v = await api.list(tab, cutoff, rows.length);
      if (mine !== seq.current) return;
      setRows((cur) => [...cur, ...(v.rows || []).filter((r) => !cur.some((c) => c.pid === r.pid))]);
      setView((cur) => ({ ...(cur || {}), more: v.more, total: v.total, counts: v.counts }));
    } catch (e) { setToast(errText(e)); }
  };

  const names = (view && view.locNames) || {};
  const say = (t) => { setToast(t); setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 6000); };
  const inFlight = useRef(false);
  // The tab and cut-off on screen NOW (a refresh after a tap never reloads the tab the tap started on).
  const shown = useRef({ tab, cutoff });
  shown.current = { tab, cutoff };
  const refresh = () => load(shown.current.tab, shown.current.cutoff, { quiet: true });
  // The Refresh button: read the list again, then show it as it is (greyed rows go, new rows join).
  const [refreshing, setRefreshing] = useState(false);
  const refreshNow = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); setRefreshN((n) => n + 1); }
  };
  const withBusy = async (pids, label, fn) => {
    if (inFlight.current) return null; // one tap at a time: a second tap never lands on a half-finished first
    if (pids.some((p) => making[p])) { say("A photo is still being made for that product. Wait for it, then try again."); return null; }
    inFlight.current = true;
    setBusyPids(new Set(pids)); setWorking(label);
    try { return await fn(); }
    catch (e) {
      // A call that failed may still have saved (a timeout tells nothing): the card is read again so it shows what IS,
      // and a second tap never repeats work that was done.
      say(`${errText(e)} The list was read again: check what is on sale before trying again.`);
      refresh();
      return null;
    }
    finally { inFlight.current = false; setBusyPids(new Set()); setWorking(null); }
  };
  // A tap changed what is on sale: the answers kept for the other tabs are no longer true.
  const leaveList = (pids) => {
    if (!pids.length) return;
    const t = shown.current.tab;
    setRows((cur) => cur.filter((x) => !pids.includes(x.pid)));
    setView((v) => (v && v.counts ? { ...v, counts: { ...v.counts, [t]: Math.max(0, (v.counts[t] || 0) - pids.length), onSale: (v.counts.onSale || 0) + pids.length } } : v));
  };
  const done = () => { forgetKept(); setTicks(new Set()); setSelecting(false); setDialog(null); refresh(); };

  // ── Put on sale: ONE price; the warning (price ≥ stock price) comes before anything is saved ──
  const saveSale = async (pids, priceNum, confirmAbove, after) => {
    // ONE call for the whole selection: the server decides the warning before it saves anything.
    if (view && view.endPassed && !newEnd) { say(`The sale ended on ${view.defaultUntil}. Pick a new end date at the top of the card first.`); return; }
    const lst = listRef.current;
    const r = await withBusy(pids, `Putting ${pids.length} on sale…`, async () => [await api.sale(pids, priceNum, { confirmAbove, ...(view && view.endPassed && newEnd ? { endDay: newEnd } : {}) })]);
    if (!r) return;
    const need = r.flatMap((o) => o.needConfirm || []);
    // (Again, if a product came to need the warning since the first one: the confirmation is of the products shown.)
    if (need.length) { setDialog({ type: "confirm", pids, price: priceNum, need, after }); return; }
    const ok = r.flatMap((o) => o.done || []), refused = r.flatMap((o) => o.refused || []);
    const o0 = r.find((o) => o.until) || {};
    const until = o0.untilFrom ? `${o0.untilFrom} to ${o0.until} (each keeps its own end)` : o0.until;
    // Nothing saved (every product refused): the typed price stays in its box.
    if (!ok.length) { say(`Nothing was put on sale: ${refused.length ? refused[0].refusal : "try again"}.`); done(); return; }
    if (after) after();
    // Right away (the fresh list follows): what went on sale leaves this list and the tab counts move.
    if (shown.current.tab !== "onsale") { const left = ok.filter((p) => !rows.find((x) => x.pid === p && x.sale)); markDone(lst, left, "On sale ✓"); leaveList(left); }
    say(`${ok.length} on sale at ${price(priceNum)}${until ? ` until ${until}` : ""}; queued for the groups.${alertLine((r[0] || {}).stores)}${refused.length ? ` ${refused.length} not saved: ${refused[0].refusal}.` : ""}`);
    done();
  };
  const doExtend = async (pids, endDay) => {
    const r = await withBusy(pids || [], "Extending…", async () => [pids ? await api.extend(pids, endDay) : await api.extendAll(endDay)]);
    if (!r) return;
    const n = r.reduce((t, o) => t + (o.done || []).length, 0), late = r.reduce((t, o) => t + (o.notLater || 0), 0);
    say(`${n} extended until ${(r[0] || {}).until || endDay}.${n ? alertLine((r[0] || {}).stores) : ""}${late ? ` ${late} already end${late === 1 ? "s" : ""} on or after that day: not changed.` : ""}`);
    done();
  };
  const doEnd = async (pids) => {
    const lst = listRef.current;
    const r = await withBusy(pids, "Ending the sale…", async () => [await api.end(pids)]);
    if (!r) return;
    const n = r.reduce((t, o) => t + (o.done || []).length, 0);
    // Right away: it leaves the On sale tab (and is back in its own list on the fresh read).
    const gone = r.flatMap((o) => o.done || []);
    if (shown.current.tab === "onsale") { markDone(lst, gone, "Off sale ✓"); setRows((cur) => cur.filter((x) => !gone.includes(x.pid))); setView((v) => (v && v.counts ? { ...v, counts: { ...v.counts, onSale: Math.max(0, (v.counts.onSale || 0) - gone.length) } } : v)); }
    say(`${n} removed from the sale: back to normal prices.${n ? alertLine((r[0] || {}).stores) : ""}`);
    done();
  };
  const doRemove = async (pids) => {
    const lst = listRef.current;
    const r = await withBusy(pids, "Removing…", async () => [await api.remove(pids)]);
    if (!r) return;
    markDone(lst, pids, "Not for sale ✓");
    setRows((cur) => cur.filter((x) => !pids.includes(x.pid)));
    say(`${pids.length} marked Not for sale. Undo under "Removed" at the bottom.`);
    done();
  };
  const openRemoved = async () => {
    setDialog({ type: "removed", list: null });
    // A late answer never replaces (or closes) a sheet opened since.
    const still = (d) => d && d.type === "removed" && d.list === null;
    try { const r = await api.removed(); setDialog((d) => (still(d) ? { type: "removed", list: r.removed || [] } : d)); }
    catch (e) { setDialog((d) => (still(d) ? null : d)); say(errText(e)); }
  };
  // UNDO (the Removed list's restore). One restore per product however often it is tapped; a row undone on the
  // list says "Restoring…" — still in its place — until the fresh list shows it back (10 s, then it lets go).
  const restoringRef = useRef(new Set());
  const [restoring, setRestoring] = useState(() => new Set());
  const waitBack = useRef(new Map());   // pid → the list it waits on
  const undoRemove = async (pid, lst = null) => {
    if (restoringRef.current.has(pid)) return;
    restoringRef.current.add(pid); setRestoring(new Set(restoringRef.current));
    if (lst) lst.markDone(pid, "Restoring…");
    try {
      await api.restore([pid]);
      setDialog((d) => (d && d.type === "removed" ? { ...d, list: (d.list || []).filter((x) => x.pid !== pid) } : d));
      if (lst) {
        waitBack.current.set(pid, lst);
        setTimeout(() => { if (waitBack.current.get(pid) === lst) { waitBack.current.delete(pid); lst.clearDone(pid); } }, 10_000);
      }
      refresh();
    } catch (e) { if (lst) lst.markDone(pid, "Not for sale ✓"); say(errText(e)); }
    finally { restoringRef.current.delete(pid); setRestoring(new Set(restoringRef.current)); }
  };
  // Back in the data: the row is live again, in the place it never left.
  useEffect(() => {
    for (const [pid, lst] of [...waitBack.current]) if (rows.some((x) => x.pid === pid)) { waitBack.current.delete(pid); lst.clearDone(pid); }
  }, [rows]);

  // ── Photos: the photo shown on the row is the one that posts ──
  const patchPhoto = (pid, photo, use) => setRows((cur) => cur.map((x) => (x.pid === pid ? { ...x, photo: photo || x.ownPhoto, photoChoice: use === "generated" ? { use } : null } : x)));
  // A photo job and a sale tap never overlap on a product: a sale saved while its photo is changing would post the
  // old photo under the new one's picture. So no photo job starts while a tap is in flight, and (withBusy) no tap
  // lands on a product whose photo is being made.
  const turn = useRef({}); // { pid: n }, moved by every photo choice
  const waits = useRef(new Set()); // the stop of every wait for a photo, ended when the card closes
  const closed = useRef(false);
  useEffect(() => { closed.current = false; const w = waits.current; return () => { closed.current = true; [...w].forEach((stop) => stop()); }; }, []);
  const photoJob = async (r, label, fn, { keepJob = false } = {}) => {
    if (inFlight.current) { say("Wait for the sale to finish saving, then choose the photo."); return; }
    turn.current[r.pid] = (turn.current[r.pid] || 0) + 1; // a newer choice: a late photo of an older Generate never replaces it
    if (!keepJob) jobSet(who, r.pid, null);
    setMaking((m) => ({ ...m, [r.pid]: label }));
    try { await fn(); }
    catch (e) { say(`${r.name}: ${photoError(e)}`); }
    finally { setMaking((m) => { const n = { ...m }; delete n[r.pid]; return n; }); }
  };
  // A photo that was made (and paid for) is never lost to a dropped connection: choosing it is tried twice, and if
  // that still fails the photo is kept on the Black Friday card and the message says so.
  const choose = async (r, genId) => {
    let c;
    try { c = await api.photo(r.pid, "generated", genId); }
    catch { try { c = await api.photo(r.pid, "generated", genId); } catch (e) { throw new Error(`the photo was made and is kept on the Black Friday card, but could not be chosen here (${errText(e)}). Open that card to use it; no need to generate again`); } }
    patchPhoto(r.pid, c.photo, "generated");
    return c;
  };
  // Wait for the photo to land: the open call's own answer when it comes, the photo store otherwise. `start` (the
  // open call) is left out when a photo is already being made (a Retry, or a card opened again mid-way).
  const landing = (r, since, start) => new Promise((resolve, reject) => {
    const began = Date.now();
    const mine = turn.current[r.pid];
    let over = false, asking = false, callDone = !start, callError = null, tick = null, limit = null;
    const onSee = () => { if (!document.hidden) ask(); };
    const finish = (fn, v) => {
      if (over) return;
      stop();
      fn(v);
    };
    // The card closed: the wait ends quietly (no timers, no calls left behind); the kept job picks it up when reopened.
    const stop = () => { over = true; clearInterval(tick); clearTimeout(limit); try { document.removeEventListener("visibilitychange", onSee); } catch { /* no document */ } waits.current.delete(stop); };
    waits.current.add(stop);
    const late = () => finish(reject, new Error("it took longer than 3 minutes. If the photo still arrives, Retry picks it up without making another"));
    async function ask() {
      if (over || asking) return;
      asking = true;
      try {
        const l = await api.photoLanded(r.pid, since);
        // Refused because one was already being made (begun before this tap): that photo is the one waited for.
        if (l && l.pending && l.began > 0 && l.began < since && callError && /already being made/i.test(String(callError.message))) { since = l.began; callError = null; }
        if (l && l.ok) finish(resolve, l);
        else if (l && l.failed) finish(reject, new Error(l.failed));
        // The call is over and nothing is being made any more: its own refusal is the reason.
        else if (callDone && !(l && l.pending)) finish(reject, callError || new Error("no photo came back"));
        else if (Date.now() - began >= GEN_LIMIT_MS) late(); // (a phone that slept: its timers did too)
      } catch { if (Date.now() - began >= GEN_LIMIT_MS) late(); /* else: asked again at the next tick */ }
      finally { asking = false; }
    }
    tick = setInterval(ask, GEN_POLL_MS);
    limit = setTimeout(late, GEN_LIMIT_MS);
    try { document.addEventListener("visibilitychange", onSee); } catch { /* no document */ }
    if (start) {
      start().then(async (res) => {
        const genId = res && (res.genId || (res.result && res.result.genId));
        // After the card gave up: the photo is still shown the moment it arrives.
        if (over) { if (genId && !closed.current && turn.current[r.pid] === mine && !inFlight.current) { try { await choose(r, genId); setFailed((f) => { const n = { ...f }; delete n[r.pid]; return n; }); jobSet(who, r.pid, null); } catch { /* Retry picks it up */ } } return; }
        callDone = true;
        if (!genId) { ask(); return; }
        try { const c = await choose(r, genId); finish(resolve, c); } catch (e) { finish(reject, e); }
      }, (e) => { callError = e; callDone = true; ask(); });
    }
  });
  const fail = (r, since, e, boxKey = null) => setFailed((f) => ({ ...f, [r.pid]: { reason: photoError(e), since, ...(boxKey ? { boxKey } : {}) } }));
  const unfail = (pid) => setFailed((f) => { if (!f[pid]) return f; const n = { ...f }; delete n[pid]; return n; });
  // One Generate. A Retry first asks whether the photo of the try before landed after all (it was paid for).
  const jobsNow = useRef(new Set()); // one job per product, however it was started
  // boxKey (Find box): the brand box he picked goes in place of the plain/brown box.
  const generate = async (r, resume = null, boxKey = null) => {
    if (jobsNow.current.has(r.pid)) return;
    // Retry of a Find box photo that failed: the same brand box again (the failed row shows only Retry).
    if (!boxKey && !resume && failed[r.pid] && failed[r.pid].boxKey) boxKey = failed[r.pid].boxKey;
    // THE HOUSE STYLE, ASKED AT THE TAP (Junid, 30 Nov 2026). A card opened again (resume) never starts a photo,
    // so it never asks.
    let look = null;
    if (!resume) {
      // Concrete is clothing only (a row with no kind is asked); anything else is made in Marathon.
      look = await askLook({ defaultLook: startLookFor(r), name: r.name, need: concretePlateNeed(r), concrete: !(r.kind && !concreteCapable(r)) });
      if (!look || jobsNow.current.has(r.pid)) return;
    }
    jobsNow.current.add(r.pid);
    try { await generateOnce(r, resume, look, boxKey); } finally { jobsNow.current.delete(r.pid); if (resume) refresh(); }
  };
  const generateOnce = (r, resume, look = null, boxKey = null) => {
    const prior = resume || (failed[r.pid] && failed[r.pid].since) || null;
    let since = prior;
    return photoJob(r, prior ? "Checking for the photo…" : "Starting…", async () => {
      unfail(r.pid);
      try {
        let fresh = true;
        if (prior) {
          let l;
          // Not known whether the photo of the try before landed: never a second (paid) one on a guess.
          try { l = await api.photoLanded(r.pid, prior); }
          catch (e) { if (!resume) fail(r, prior, new Error(`could not check for the photo (${errText(e)}). Tap Retry`)); return; } // (a card opened again: the job is kept for next time)
          if (l && l.ok) { patchPhoto(r.pid, l.photo, "generated"); jobSet(who, r.pid, null); return; }
          if (l && l.pending) fresh = false; // still being made: wait for that one, never a second
          else if (resume) { jobSet(who, r.pid, null); if (l && l.failed) fail(r, null, new Error(l.failed)); return; } // a card opened again never starts a photo by itself
        }
        if (fresh) since = (await api.photoMark(r.pid)).since;
        jobSet(who, r.pid, { since, name: r.name });
        setMaking((m) => (m[r.pid] ? { ...m, [r.pid]: fresh ? "Generating…" : "Still generating…" } : m));
        const l = await landing(r, since, fresh ? () => api.generate(r.pid, { look, ...(boxKey ? { boxKey } : {}), onEvent: (ev) => { if (ev && ev.text) setMaking((m) => (m[r.pid] ? { ...m, [r.pid]: String(ev.text).slice(0, 80) } : m)); } }) : null);
        patchPhoto(r.pid, l.photo, "generated");
        jobSet(who, r.pid, null);
      } catch (e) { fail(r, since, e, boxKey); }
    }, { keepJob: true });
  };
  // A card opened again while a photo was being made: it is picked up (shown if it landed, waited for if not).
  useEffect(() => {
    for (const [pid, j] of Object.entries(jobsOf(who))) {
      if (j && j.since > 0 && Date.now() - j.since < JOB_KEPT_MS) generate({ pid, name: j.name || pid }, j.since);
      else jobSet(who, pid, null); // long over: nothing of it is picked up any more
    }
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps
  const replace = (r) => { replaceFor.current = r; if (fileRef.current) { fileRef.current.value = ""; fileRef.current.click(); } };
  const uploadPicked = (file) => {
    const r = replaceFor.current;
    replaceFor.current = null;
    if (!r || !file) return null;
    return photoJob(r, "Uploading your photo…", async () => {
      unfail(r.pid);
      const res = await api.photoUpload(r.pid, await photoToBase64(file));
      await choose(r, res.id);
    });
  };
  const useCurrent = (r) => photoJob(r, "Saving…", async () => { const c = await api.photo(r.pid, "current"); patchPhoto(r.pid, c.photo, "current"); });

  const tick = (pid) => setTicks((cur) => { const n = new Set(cur); if (n.has(pid)) n.delete(pid); else if (n.size < MAX_PICK) n.add(pid); return n; });
  const picked = useMemo(() => rows.filter((r) => ticks.has(r.pid)), [rows, ticks]);
  const counts = (view && view.counts) || { clothing: 0, sneakers: 0, onSale: 0, removed: 0 };
  const bulk = readPrice(bulkText);
  const cutoffLabel = (((view && view.cutoffs) || CUTOFFS).find((c) => c.key === cutoff) || { label: "July" }).label;
  // The sale's end, always in sight: the date the running sales end (or the date a sale put on now will get).
  const ends = view && view.saleEnds;
  const endsLine = !view ? "Sale ends…"
    : !ends ? `Sale ends ${view.defaultUntil} 23:59`
      : ends.same ? `Sale ends ${ends.lastLabel} 23:59` : `Sales end ${ends.firstLabel} to ${ends.lastLabel} 23:59 · new ones ${view.defaultUntil}`;/*@end useBfCandidatesEngine*/
  return {
    askStages, lookSheet, askLook, tab, setTab, cutoff, setCutoff, newEnd, setNewEnd, bulkText, setBulkText, view, setView, rows, setRows, loading,
    setLoading, error, setError, toast, setToast, selecting, setSelecting, ticks, setTicks, busyPids, setBusyPids, dialog, setDialog, working,
    setWorking, seq, making, setMaking, failed, setFailed, fileRef, boxOffers, replaceFor, who, stale, setStale, refreshN, setRefreshN, rowsFor,
    setRowsFor, list, listRef, markDone, load, more, names, say, inFlight, shown, refresh, refreshing, setRefreshing, refreshNow, withBusy, leaveList,
    done, saveSale, doExtend, doEnd, doRemove, openRemoved, restoringRef, restoring, setRestoring, waitBack, undoRemove, patchPhoto, turn, waits, closed,
    photoJob, choose, landing, fail, unfail, jobsNow, generate, generateOnce, replace, uploadPicked, useCurrent, tick, picked, counts, bulk, cutoffLabel,
    ends, endsLine,
  };
}

export function useBfCandidateRowEngine({ r, names, thumb, waiting, selecting, ticked, onTick, onSale, onExtend, onEnd, onRemove, busy, making, failed, onGenerate, onReplace, onUseCurrent, boxApi = null, boxOffer = null }) {/*@lift useBfCandidateRowEngine*/
  const chosen = r.photoChoice && r.photoChoice.use === "generated";
  const locs = locsLine(r.locs, names);
  const [text, setText] = useState("");
  const typed = readPrice(text);
  const put = () => { if (typed.price) onSale([r], typed.price, () => setText("")); };/*@end useBfCandidateRowEngine*/
  return {
    chosen, locs, text, setText, typed, put,
  };
}

export function useBfExtendEngine({ n, view, working, onClose, onSave }) {/*@lift useBfExtendEngine*/
  const [endDay, setEndDay] = useState("");/*@end useBfExtendEngine*/
  return {
    endDay, setEndDay,
  };
}
