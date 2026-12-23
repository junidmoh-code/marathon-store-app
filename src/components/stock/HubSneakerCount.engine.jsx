// ─── ENGINE of HubSneakerCount.jsx ───
// Moved out of HubSneakerCount.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHubCountEngine: counting one hub: the frozen snapshot, the count writes and the history
// useHubCountRowEngine: how far one product of the hub count is
// useHubCountSizeEngine: one size of the hub count: what the shelf should hold and which action the button takes
// useHubCountHistoryEngine: the hub count history: what waits to be applied
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, ref } from "firebase/database";
import { database } from "../../firebase";
import { setUpdateBusy } from "../../update/updateChecker";
import { searchProducts } from "../../utils/productSearch";
import { isFootwearProduct } from "./missingFootwearCore";
import { labelFor } from "./locations";
import { Empty } from "./widgets";
import { GREEN, RED, AMBER } from "./ui";
import { HUB_COUNT_PAGE_SIZE, canAdjustHubCount } from "../../config/hubSneakerCount";
import { hubOptions, buildHubRows, seededRowFor, mergeSeededRows, progressOf, isRowSettled, historyRows, filterRows, cellKey, recoverSeededRows, recordIsCurrent, countsAllCategories } from "./hubCountCore";
import { loadHubStock, openOrResumeSession, loadCounted, publishSessionTotal, confirmCell, adjustCell, flagCell, useLocationRegistryOnce, rememberHub, rememberedHub } from "./hubCountStore";
import { loadOffShelfSources, offShelfForCell } from "./offShelf";

/*@lift core1*/

// ── History: every recorded cell, newest first (replaces the Variance tab) ────
// The counter's receipt roll and the admin's apply queue in one place. Pending
// rows (✎, a warehouse counter's recorded mismatch) carry Apply for admins —
// the same fenced adjust path; stale cells reject into a recount.
function relTime(iso) {
  const ms = Date.now() - new Date(iso || 0).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr${h === 1 ? "" : "s"} ago`;
  return `${Math.floor(h / 24)} d ago`;
}/*@end core1*/

export {
  relTime,
};

export function useHubCountEngine({ products = [], actorRole, viewer, onExit }) {/*@lift useHubCountEngine*/
  // One-shot registry read (the app's useLocations is an onValue subscription,
  // which this feature does not use). Falls back to the seed until it resolves.
  const registry = useLocationRegistryOnce();
  const hubs = useMemo(() => hubOptions(registry), [registry]);
  // Opens on the hub the home card chose — and, after a reload mid-count, on the
  // hub that was being counted, so resuming is one tap rather than a re-pick.
  const [hub, setHubRaw] = useState(() => rememberedHub());
  const setHub = useCallback((id) => { rememberHub(id); setHubRaw(id); }, []);

  // ── The frozen snapshot for this hub ──────────────────────────────────────
  const [snapshot, setSnapshot] = useState(null);   // { hubStock, catalogue }
  const [session, setSession] = useState(null);
  const [counted, setCounted] = useState({});
  // Off-shelf sources (offShelf.js) — displays at shops, ready orders — frozen
  // with the snapshot and refreshed by the ↻ button. Every shelf expectation
  // below is booked − off-shelf (owner spec 2026-08-12). A FAILED load BLOCKS
  // all count writes (CodeRabbit, PR #347): recording against bare booked
  // totals is the unit-destroying bug this rework removes.
  const [offSources, setOffSources] = useState(null);
  const [offError, setOffError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [seeded, setSeeded] = useState([]);         // manually added rows (no cell at this hub)
  const [query, setQuery] = useState("");
  const [addQuery, setAddQuery] = useState("");
  const [page, setPage] = useState(0);
  const [openRow, setOpenRow] = useState("");
  const [inputs, setInputs] = useState({});         // { "pid::sizeKey": "3" }
  const [busyCell, setBusyCell] = useState("");
  const [toast, setToast] = useState(null);
  const [tab, setTab] = useState("count");
  const [photo, setPhoto] = useState(null);           // tapped product photo, full-screen
  // Cells the counter has chosen to re-count. A recorded cell is otherwise
  // read-only; this is the escape hatch for a mistyped quantity.
  const [recounting, setRecounting] = useState(() => new Set());

  const toastTimer = useRef(null);
  const flash = useCallback((kind, text, ms = 4200) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ kind, text });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Auto-update gate: a typed-but-uncommitted quantity lives only in this
  // component's state, so an auto-reload mid-count would drop it silently. Same
  // guard the existing Count tab uses.
  const hasTyped = Object.values(inputs).some((v) => String(v ?? "").trim() !== "");
  useEffect(() => {
    setUpdateBusy("hub-sneaker-count", hasTyped);
    return () => setUpdateBusy("hub-sneaker-count", false);
  }, [hasTyped]);

  // ── ENTRY: the one-shot load, once per hub ────────────────────────────────
  // ⚠️ WAITS FOR A NON-EMPTY CATALOGUE. `hub` can be set on the very first
  // render (resumed from sessionStorage after a mid-count reload), and at that
  // moment App's products subscription has not delivered yet — `products` is
  // still []. Freezing THAT is catastrophic in a quiet way: every stock cell
  // fails to find its product record, every row is skipped, and the counter is
  // told "No sneaker products hold stock cells here" for a hub holding thousands
  // of cells. Since the freeze is deliberately permanent, the empty array would
  // never be replaced.
  //
  // So the freeze waits for the first non-empty catalogue. The guarantee the
  // freeze exists for — the list cannot re-order under a counter's thumb — is
  // unchanged; it just starts from a catalogue that exists.
  const loadedFor = useRef("");
  useEffect(() => {
    if (!hub) { setSnapshot(null); setSession(null); setCounted({}); loadedFor.current = ""; return; }
    if (loadedFor.current === hub) return;      // already frozen for this hub
    if (!products.length) return;               // catalogue not in yet — wait, don't freeze []
    loadedFor.current = hub;
    let cancelled = false;
    setLoading(true); setLoadError("");
    setSeeded([]); setInputs({}); setOpenRow(""); setPage(0); setQuery("");
    setRecounting(new Set());

    (async () => {
      try {
        const [hubStock, sess] = await Promise.all([loadHubStock(hub), openOrResumeSession(hub)]);
        // Off-shelf failure is NON-FATAL for browsing but FATAL for writing:
        // the list renders, the buttons stay off until a retry succeeds.
        let offSrc = null, offErr = "";
        try {
          offSrc = await loadOffShelfSources(hub, new Map(products.filter((p) => p && p.id).map((p) => [p.id, p])));
        } catch (e) { offErr = String(e?.message || e); }
        const recorded = await loadCounted(hub, sess.sessionId);
        if (cancelled) return;
        setSnapshot({ hubStock, catalogue: products });
        setSession(sess);
        setOffSources(offSrc);
        setOffError(offErr);
        setCounted(recorded || {});
        // Rebuild the added-from-zero rows this session already recorded, so a
        // reload — or the second counter's tablet — sees them. Without this the
        // records exist in RTDB but no row does, and the same shelf gets counted
        // twice while progress quietly disagrees with itself.
        setSeeded(recoverSeededRows({ counted: recorded || {}, hubStock, products, allCategories: countsAllCategories(hub) }));
      } catch (err) {
        if (!cancelled) setLoadError(String(err?.message || err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
    // Depends on whether the catalogue has ARRIVED, never on its contents — so a
    // later catalogue tick cannot re-run this and re-order the list mid-count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub, products.length > 0]);

  const catalogue = snapshot?.catalogue || [];
  const productsById = useMemo(
    () => new Map(catalogue.filter((p) => p && p.id).map((p) => [p.id, p])),
    [catalogue]
  );

  const hubRows = useMemo(
    () => (snapshot ? buildHubRows({ products: catalogue, hubStock: snapshot.hubStock, allCategories: countsAllCategories(hub) }) : []),
    [snapshot, catalogue, hub]
  );
  const rows = useMemo(() => mergeSeededRows(hubRows, seeded), [hubRows, seeded]);
  const progress = useMemo(() => progressOf(rows, counted), [rows, counted]);

  // Publish the cell total once per hub load so the home card can show N of M
  // without reading the hub's whole stock node itself.
  useEffect(() => {
    if (!hub || !session?.sessionId || !hubRows.length) return;
    const total = progressOf(hubRows, {}).total;
    if (Number(session.totalCells) === total) return;
    publishSessionTotal(hub, session.sessionId, total)
      .then(() => setSession((s) => (s ? { ...s, totalCells: total } : s)))
      .catch(() => {/* cosmetic only — the count view computes its own total */});
  }, [hub, session, hubRows]);

  const filtered = useMemo(() => filterRows(rows, query), [rows, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / HUB_COUNT_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = useMemo(
    () => filtered.slice(safePage * HUB_COUNT_PAGE_SIZE, (safePage + 1) * HUB_COUNT_PAGE_SIZE),
    [filtered, safePage]
  );

  // ── ADD A PRODUCT THAT IS PRESENT BUT HAS NO CELL HERE ────────────────────
  const alreadyListed = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const addMatches = useMemo(
    () => searchProducts(catalogue, addQuery, {
      limit: 12,
      predicate: (p) => (countsAllCategories(hub) || isFootwearProduct(p)) && !alreadyListed.has(p.id),
    }),
    [catalogue, addQuery, alreadyListed, hub]
  );

  const addProduct = (p) => {
    const row = seededRowFor(p, { allCategories: countsAllCategories(hub) });
    if (!row) return flash("err", `${p.name} has no countable sizes.`);
    setSeeded((s) => (s.some((r) => r.id === row.id) ? s : [...s, row]));
    setAddQuery("");
    setOpenRow(row.id);
    flash("ok", `${row.name} added from zero — count its sizes.`);
  };

  // ── WRITES ────────────────────────────────────────────────────────────────
  // Both paths refresh the row's `expected` from the live value when the fence
  // rejects, so the counter immediately sees the number they must now reconcile
  // against instead of being told "try again" with the same stale figure.
  const refreshExpected = useCallback(async (productId, sizeKey) => {
    try {
      const snap = await get(ref(database, `stock/${hub}/${productId}/${sizeKey}`));
      const cell = snap.val();
      const qty = cell && typeof cell.qty === "number" ? cell.qty : 0;
      setSnapshot((s) => {
        if (!s) return s;
        const hubStock = { ...s.hubStock };
        const node = { ...(hubStock[productId] || {}) };
        node[sizeKey] = { ...(node[sizeKey] || {}), qty };
        hubStock[productId] = node;
        return { ...s, hubStock };
      });
      setSeeded((list) => list.map((r) => (r.id !== productId ? r : {
        ...r,
        sizes: r.sizes.map((s) => (s.sizeKey === sizeKey ? { ...s, expected: qty } : s)),
        total: r.sizes.reduce((t, s) => t + (s.sizeKey === sizeKey ? qty : s.expected), 0),
      })));
    } catch { /* the fence already told the counter what happened */ }
  }, [hub]);

  const runWrite = async (row, size, fn) => {
    // THE WRITE CHOKEPOINT for the off-shelf guard: no complete picture, no
    // recorded count — whatever button was tapped (CodeRabbit, PR #347).
    if (!offSources) {
      flash("err", "Counting is paused — the off-shelf picture did not load. Tap ↻ Refresh to retry.", 7000);
      return;
    }
    const key = cellKey(row.id, size.sizeKey);
    setBusyCell(key);
    try {
      const res = await fn();
      if (res.ok) {
        setCounted((c) => ({ ...c, [key]: res.record }));
        setInputs((i) => ({ ...i, [key]: "" }));
        setRecounting((s) => { if (!s.has(key)) return s; const n = new Set(s); n.delete(key); return n; });
        // An Adjust moved the cell, so the row's on-hand total is now stale in
        // the frozen snapshot. Pull just that one cell back — the header number
        // must agree with what was actually written.
        if (res.record?.action === "adjust") await refreshExpected(row.id, size.sizeKey);
        if (res.warning) flash("err", res.warning, 9000);
        else if (res.record?.action === "flag")
          flash("ok", `${row.name} · size ${size.label} recorded — the difference goes to an admin to apply.`, 3400);
        else flash("ok", `${row.name} · size ${size.label} recorded.`, 2200);
      } else {
        flash("err", res.message || "Could not record that count.", 7000);
        if (res.stale) await refreshExpected(row.id, size.sizeKey);
      }
    } catch (err) {
      flash("err", String(err?.message || err), 7000);
    } finally {
      setBusyCell("");
    }
  };

  // Off-shelf units for one cell — displays at shops, ready orders (offShelf.js).
  // Every write below carries this so the arithmetic moves the SHELF figure and
  // never destroys a unit the system knows is elsewhere.
  const offFor = useCallback((row, size) => {
    if (!offSources) return { total: 0, parts: [] };
    return offShelfForCell({
      hub, productId: row.id, sizeKey: size.sizeKey, sources: offSources,
      labelOf: (s) => labelFor(s, registry),
    });
  }, [offSources, hub, registry]);
  const offNoteOf = (off) => off.parts.map((p) => `${p.qty} ${p.label}`).join(" · ") || null;

  const onConfirm = (row, size) => { const off = offFor(row, size); return runWrite(row, size, () =>
    confirmCell({ hub, sessionId: session.sessionId, productId: row.id, sizeKey: size.sizeKey, expected: size.expected,
                  offShelf: off.total, offShelfNote: offNoteOf(off) })); };

  const onAdjust = (row, size, actual) => { const off = offFor(row, size); return runWrite(row, size, () =>
    adjustCell({ hub, sessionId: session.sessionId, productId: row.id, sizeKey: size.sizeKey, expected: size.expected, actual, actorRole,
                 offShelf: off.total, offShelfNote: offNoteOf(off) })); };

  // The warehouse counter's mismatch path: record the shelf truth, move no
  // stock. The difference queues in Variance for an admin to apply.
  const onFlag = (row, size, actual) => { const off = offFor(row, size); return runWrite(row, size, () =>
    flagCell({ hub, sessionId: session.sessionId, productId: row.id, sizeKey: size.sizeKey, expected: size.expected, actual,
               offShelf: off.total, offShelfNote: offNoteOf(off) })); };

  // ADMIN: apply a counter's flagged correction. Same adjustCell, same fence —
  // if the cell moved since the counter looked at the shelf, this rejects and
  // the row needs a fresh count, never a blind write of an old number.
  const [busyVariance, setBusyVariance] = useState("");
  const applyVariance = async (row) => {
    if (!offSources) {
      flash("err", "Applying is paused — the off-shelf picture did not load. Tap ↻ Refresh to retry.", 7000);
      return;
    }
    setBusyVariance(row.key);
    try {
      const res = await adjustCell({
        hub, sessionId: session.sessionId, productId: row.productId, sizeKey: row.sizeKey,
        // The flag recorded a SHELF count with its off-shelf context — the
        // apply must carry both, or it would destroy the off-shelf units the
        // counter deliberately left booked.
        expected: row.expected, actual: row.actual, actorRole,
        offShelf: Number(row.offShelf) || 0, offShelfNote: row.offShelfNote || null,
      });
      if (res.ok) {
        setCounted((c) => ({ ...c, [row.key]: res.record }));
        await refreshExpected(row.productId, row.sizeKey);
        flash(res.warning ? "err" : "ok",
          res.warning || `Applied — ${row.name} size ${row.sizeLabel} corrected to ${row.actual}.`,
          res.warning ? 9000 : 3200);
      } else {
        flash("err", res.stale
          ? `${row.name} size ${row.sizeLabel}: stock moved since it was counted — recount it before applying.`
          : (res.message || "Could not apply."), 7000);
        if (res.stale) await refreshExpected(row.productId, row.sizeKey);
      }
    } finally {
      setBusyVariance("");
    }
  };

  // Re-count a cell that was already recorded: pull the CURRENT value (the old
  // `expected` is meaningless now — stock moved) and reopen the input. Writing
  // overwrites the record at the same key, which is not a delete, so the
  // never-delete invariant is untouched.
  const onRecount = async (row, size) => {
    const key = cellKey(row.id, size.sizeKey);
    setBusyCell(key);
    await refreshExpected(row.id, size.sizeKey);
    setRecounting((s) => new Set(s).add(key));
    setBusyCell("");
  };

  // Re-read what OTHER counters have recorded, without a subscription. The
  // one-shot model means a second counter's work is otherwise invisible until
  // the hub is re-entered, which nobody would discover.
  const refreshRecorded = async () => {
    if (!session?.sessionId) return;
    try {
      const recorded = await loadCounted(hub, session.sessionId);
      setCounted(recorded || {});
      setSeeded(recoverSeededRows({ counted: recorded || {}, hubStock: snapshot?.hubStock || {}, products: catalogue, allCategories: countsAllCategories(hub) }));
      // The off-shelf picture refreshes on the same tap — a display that
      // changed size since entry moves to its new cell here, and a failed
      // entry load gets its retry (writes unblock only on success).
      try {
        setOffSources(await loadOffShelfSources(hub, productsById));
        setOffError("");
      } catch (e) { setOffError(String(e?.message || e)); }
      flash("ok", "Refreshed — showing what every counter has recorded.", 2400);
    } catch (err) {
      flash("err", `Could not refresh: ${String(err?.message || err)}`);
    }
  };

  // ── RENDER ────────────────────────────────────────────────────────────────
  const history = useMemo(() => historyRows(counted, productsById), [counted, productsById]);
  const pendingApply = useMemo(() => history.filter((r) => r.pending).length, [history]);
  const canAdjust = canAdjustHubCount(viewer);
  // No off-shelf picture → no count writes. Browsing stays open; the buttons
  // come back when ↻ Refresh succeeds.
  const writesBlocked = !!snapshot && !offSources;/*@end useHubCountEngine*/
  return {
    registry, hubs, hub, setHubRaw, setHub, snapshot, setSnapshot, session, setSession, counted, setCounted, offSources, setOffSources, offError,
    setOffError, loading, setLoading, loadError, setLoadError, seeded, setSeeded, query, setQuery, addQuery, setAddQuery, page, setPage, openRow,
    setOpenRow, inputs, setInputs, busyCell, setBusyCell, toast, setToast, tab, setTab, photo, setPhoto, recounting, setRecounting, toastTimer, flash,
    hasTyped, loadedFor, catalogue, productsById, hubRows, rows, progress, filtered, pageCount, safePage, visible, alreadyListed, addMatches, addProduct,
    refreshExpected, runWrite, offFor, offNoteOf, onConfirm, onAdjust, onFlag, busyVariance, setBusyVariance, applyVariance, onRecount, refreshRecorded,
    history, pendingApply, canAdjust, writesBlocked,
  };
}

export function useHubCountRowEngine({ row, counted, open, onToggle, inputs, setInputs, busyCell, onConfirm, onAdjust, onFlag, onRecount, recounting, canAdjust, onOpenPhoto, offFor }) {/*@lift useHubCountRowEngine*/
  const settled = isRowSettled(row, counted);
  const doneCount = row.sizes.filter((s) => recordIsCurrent(counted[cellKey(row.id, s.sizeKey)])).length;
  const staleCount = row.sizes.filter((s) => { const r = counted[cellKey(row.id, s.sizeKey)]; return r && r.staleAt; }).length;/*@end useHubCountRowEngine*/
  return {
    settled, doneCount, staleCount,
  };
}

export function useHubCountSizeEngine({ size, record, recounting, canAdjust, off = { total: 0, parts: [] }, value, onChange, busy, onConfirm, onAdjust, onFlag, onRecount }) {/*@lift useHubCountSizeEngine*/
  const typed = String(value ?? "").trim();
  const parsed = /^\d+$/.test(typed) ? parseInt(typed, 10) : null;
  // THE RACE GUARD'S OTHER HALF (owner spec 2026-08-12): a record staled by a
  // shipment release is NOT done — the shelf may now hold units this counter
  // never saw. The row reopens with what changed and when.
  const stale = !!record && !!record.staleAt;
  const done = !!record && !stale && !recounting;
  // The number the counter answers for is the SHELF: booked − known off-shelf
  // (displays at shops, ready orders — owner spec 2026-08-12). With nothing
  // off-shelf this is the booked number, exactly as before.
  const shelfRaw = Number(size.expected) - off.total;
  // No negative numbers on screen (owner direction): a below-zero expectation
  // DISPLAYS as 0, but the TRUE values stay underneath — every write fences and
  // computes against them, which is exactly how counting the cell repairs it.
  const negative = Number(size.expected) < 0 || shelfRaw < 0;
  const expDisp = Math.max(0, shelfRaw);
  // On a negative cell even "matches the shown 0" is a correction in truth, so
  // every submission routes through adjust/record — never a bare confirm, which
  // would notarize the negative.
  const isMismatch = parsed != null && (negative || parsed !== shelfRaw);

  const pendingFlag = done && record.action === "flag";
  const recDelta = record ? Number(record.actual) + (Number(record.offShelf) || 0) - Number(record.expected) : 0;
  const doneColor = record
    ? (record.settled === false ? RED : pendingFlag ? AMBER : recDelta === 0 ? GREEN : AMBER)
    : GREEN;/*@end useHubCountSizeEngine*/
  return {
    typed, parsed, stale, done, shelfRaw, negative, expDisp, isMismatch, pendingFlag, recDelta, doneColor,
  };
}

export function useHubCountHistoryEngine({ rows, canAdjust, onApply, busyKey }) {/*@lift useHubCountHistoryEngine*/
  if (!rows.length) return <Empty>Nothing recorded yet — counted cells will show up here, newest first.</Empty>;
  const pending = rows.filter((r) => r.pending).length;
  const unsettled = rows.filter((r) => r.unsettled).length;/*@end useHubCountHistoryEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    pending, unsettled,
  };
}
