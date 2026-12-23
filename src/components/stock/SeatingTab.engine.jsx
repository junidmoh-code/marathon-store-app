// ─── ENGINE of SeatingTab.jsx ───
// Moved out of SeatingTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useSeatingTabEngine: finding one product and where it is seated
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ref, get } from "firebase/database";
import { database } from "../../firebase";
import { searchProducts } from "../../utils/productSearch";
import { transferTargets, allLocationIds, IN_TRANSIT } from "./locations";
import { useLocations, useEngineConfig } from "./useStock";
import { seatingRows } from "./seatingCore";
import { installBarcodeListener, subscribeBarcode } from "./barcodeListener";
import { readSeatingContext } from "./seatingStore";

/*@lift core1*/

// RTDB keys can't contain . # $ [ ] / — guard so a junk code is "not found",
// not a mis-pathed read. (Mirrors Transfer.jsx's lookupBarcode.)
const RTDB_RESERVED = /[.#$[\]/]/;/*@end core1*/

export {
  RTDB_RESERVED,
};

export function useSeatingTabEngine({ products, viewer, flash }) {/*@lift useSeatingTabEngine*/
  const registry = useLocations();
  const engineConfig = useEngineConfig();
  const [query, setQuery] = useState("");
  const [pid, setPid] = useState("");
  const [ctx, setCtx] = useState(null);        // { stock, targets }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
  // The photo being looked at, if any. Looking is not choosing — see PhotoThumb.
  const [photo, setPhoto] = useState("");
  const [open, setOpen] = useState("");        // the location row with its actions expanded

  // ── TWO LISTS, AND THE DIFFERENCE IS LOAD-BEARING ──────────────────────────
  //
  // ROWS are the places a product can be SEATED: active, not in_transit.
  // DESTINATIONS are the same list — you may only send stock somewhere it can
  // be seated.
  //
  // The CONTEXT is every location that can hold a cell, in_transit and the
  // deactivated ones included, because the engine's dead-size rule counts units
  // ANYWHERE (`sizeUnitsAnywhere` walks Object.keys(stock), refill-engine.cjs
  // :409). Feeding the mirror a partial snapshot makes a size whose only units
  // are in transit read as dead, so a per-size category policy resolves 0 and
  // the row says "not carried" for a line the engine is actively seating. Six
  // category policies are armed live and /stock/in_transit holds real units.
  //
  // ── BOTH ARE MEMOISED ON A SIGNATURE, NOT ON THE REGISTRY OBJECT ──────────
  // `load` depends on contextLocations and an effect depends on `load`, so a
  // registry whose IDENTITY changes on every render would re-read /stock on
  // every render — a request loop against a shop's network. usePath hands back
  // a fresh object whenever anything under /locations changes, and a test
  // double can hand one back every time. The signature makes the lists change
  // only when the locations actually do.
  const locSig = JSON.stringify(
    Object.entries(registry || {})
      // BOTH ids. transferTargets reads `l.id` off the VALUE, while
      // allLocationIds reads the KEY, and nothing guarantees the two agree —
      // an entry whose id changed under an unchanged key would leave the digest
      // identical and the lists stale. (CodeRabbit, PR #429.)
      .map(([key, l]) => [key, l?.id, l?.active !== false, l?.kind])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
  const { rowLocations, contextLocations } = useMemo(() => {
    const rows = transferTargets(registry).filter((l) => l.id !== IN_TRANSIT).map((l) => l.id);
    const ctxIds = new Set(rows);
    for (const l of allLocationIds(registry)) ctxIds.add(l);
    return { rowLocations: rows, contextLocations: [...ctxIds] };
    // registry is deliberately not a dependency — locSig is its stable digest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locSig]);

  const byId = useMemo(() => Object.fromEntries((products || []).map((p) => [p.id, p])), [products]);
  const product = pid ? byId[pid] : null;

  const matches = useMemo(
    () => (query.trim() ? searchProducts(products || [], query, { limit: 25 }) : []),
    [products, query],
  );

  // ── load ───────────────────────────────────────────────────────────────────
  // A stale response must never land on a newer product: the screen is one
  // search box and a fast scanner, so two loads in flight is the normal case,
  // not the exception.
  const loadSeq = useRef(0);
  const load = useCallback(async (nextPid) => {
    if (!nextPid || !contextLocations.length) return;
    const seq = ++loadSeq.current;
    setLoading(true); setError("");
    try {
      const next = await readSeatingContext(contextLocations, nextPid);
      if (seq !== loadSeq.current) return;
      setCtx(next);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setError(e?.message || String(e));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [contextLocations]);

  // Selecting a product SETS it; an effect does the reading. `load`'s identity
  // changes whenever contextLocations does, so a location activated or
  // deactivated mid-session re-reads instead of leaving a stale — possibly
  // NARROWER — snapshot behind, which is the bug class fixed above.
  // (CodeRabbit full review, PR #429.)
  // RE-SELECTING THE SAME PRODUCT MUST NOT BLANK IT. setPid is a no-op when the
  // value is unchanged, so the effect never refired — but setCtx(null) had
  // already thrown the rows away, and the screen sat empty until the product
  // was changed and changed back. A scan of the product already on screen is
  // the obvious way to hit it. Same id keeps its context and re-reads
  // explicitly. (CodeRabbit, PR #429.)
  const choose = useCallback((nextPid) => {
    setOpen("");
    if (nextPid && nextPid === pid) { load(nextPid); return; }
    // INVALIDATE ANY READ STILL IN FLIGHT FOR THE PREVIOUS PRODUCT. load()
    // bumps this itself, but the effect that calls it runs AFTER this commit —
    // and the old product's response can land in that gap, where it still
    // matches the sequence number and writes itself into state under the new
    // product's name. Bumping here closes the window at its start.
    // (CodeRabbit, PR #429.)
    loadSeq.current += 1;
    setPid(nextPid); setCtx(null);
  }, [pid, load]);

  useEffect(() => { if (pid) load(pid); }, [pid, load]);


  const refresh = useCallback(() => load(pid), [load, pid]);

  // ── scan ───────────────────────────────────────────────────────────────────
  // A code resolves through /barcodes/{code} exactly as every other scanning
  // surface does. The SIZE a per-size code carries is deliberately ignored:
  // seating is a product-level question, and narrowing to one size here would
  // answer a different one.
  const onCode = useCallback(async (code) => {
    const key = String(code ?? "").trim();
    if (!key || RTDB_RESERVED.test(key)) { setError("That code could not be read."); return; }
    try {
      const snap = await get(ref(database, `barcodes/${key}`));
      const hit = snap.exists() ? snap.val() : null;
      if (!hit?.productId) { setError(`No product is registered to ${key}.`); return; }
      if (!byId[hit.productId]) { setError("That code points at a product this list does not hold."); return; }
      setError(""); setQuery(""); choose(hit.productId);
    } catch (e) { setError(e?.message || String(e)); }
  }, [byId, choose]);

  useEffect(() => {
    const uninstall = installBarcodeListener();
    const unsub = subscribeBarcode((code) => onCode(code));
    return () => { unsub(); uninstall && uninstall(); };
  }, [onCode]);

  const full = useMemo(() => {
    if (!ctx || !product) return null;
    return { products: byId, stock: ctx.stock, targets: ctx.targets, config: engineConfig };
  }, [ctx, product, byId, engineConfig]);

  const rows = useMemo(() => (full ? seatingRows(full, rowLocations, pid) : []), [full, rowLocations, pid]);
  const seatedCount = rows.filter((r) => r.seated).length;/*@end useSeatingTabEngine*/
  return {
    registry, engineConfig, query, setQuery, pid, setPid, ctx, setCtx, loading, setLoading, error, setError, camera, setCamera, photo, setPhoto, open,
    setOpen, locSig, rowLocations, contextLocations, byId, product, matches, loadSeq, load, choose, refresh, onCode, full, rows, seatedCount,
  };
}
