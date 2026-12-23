// ─── ENGINE of BarcodeCatalog.jsx ───
// Moved out of BarcodeCatalog.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBarcodeCatalogEngine: browsing the catalogue and printing barcodes for the chosen sizes
import { useState, useMemo, useEffect } from "react";
import { ref, set } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells, useLocations } from "./useStock";
import { transferTargets } from "./locations";
import { ensureBarcode, getBarcode } from "./barcodeStore";
import { TRANSPORTS, printLabels, printTest, connectTransport, getXprinterDiag, defaultTransportId, rememberTransport } from "./printers";
import { searchProducts } from "../../utils/productSearch";
import { isDeactivated } from "../../utils/deactivation";
import { serverNowIso } from "../../utils/serverTime";
import { scopedLocationIds, withinScope } from "../../utils/shopScope";

/*@lift core1*/

const keyOf = (pid, size) => `${pid}|${size}`;

// Laptop breakpoint — switches Barcodes into the centered workspace layout.
function useWide(px = 1024) {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(`(min-width:${px}px)`).matches);
  useEffect(() => {
    const m = window.matchMedia(`(min-width:${px}px)`);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [px]);
  return wide;
}/*@end core1*/

export {
  keyOf, useWide,
};

export function useBarcodeCatalogEngine({ products, canMint, onExit, myShop = null }) {/*@lift useBarcodeCatalogEngine*/
  const wide = useWide();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState(null);
  const [sel, setSel] = useState({});   // { "pid|size": { productId, productName, size, count } }
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [diagText, setDiagText] = useState(null);   // persistent printer diagnostic (manual dismiss)
  const [lightbox, setLightbox] = useState(null);   // full-screen product photo url
  const [loc, setLoc] = useState("all");            // location filter — "see what's here"
  const [cat, setCat] = useState("all");            // category filter
  const [lastKey, setLastKey] = useState(null);     // last-touched size → live label preview
  const [previewCode, setPreviewCode] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!lastKey) { setPreviewCode(null); return; }
    const i = lastKey.indexOf("|");
    const pid = lastKey.slice(0, i), size = lastKey.slice(i + 1);
    getBarcode(pid, size).then(c => alive && setPreviewCode(c || null)).catch(() => alive && setPreviewCode(null));
    return () => { alive = false; };
  }, [lastKey]);
  const allCells = useStockCells();     // { loc: { pid: { size: cell } } } — all locations
  const registry = useLocations();
  const scope = useMemo(() => scopedLocationIds(myShop), [myShop]);
  const cells = useMemo(() => (scope ? Object.fromEntries(Object.entries(allCells || {}).filter(([l]) => scope.includes(l))) : allCells), [allCells, scope]);
  const locations = useMemo(() => withinScope(transferTargets(registry), myShop), [registry, myShop]);
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3400); };

  // Diagnostic test print: connect (inside this tap's gesture) and send a canvas-free
  // pattern (solid + stripes). If THIS prints but real labels don't, the issue is the
  // label content; if it also fails, it's protocol/BLE delivery. The result line is
  // shown in a PERSISTENT box so it can be read/screenshotted (service/char/props/bytes).
  const doTest = async () => {
    setBusy(true); setDiagText("Connecting…");
    let conn;
    try { conn = await connectTransport(transport); }
    catch (e) { setBusy(false); return setDiagText(`Connect failed: ${String(e?.message || e)}`); }
    const res = await printTest({ transport, conn });
    setBusy(false);
    setDiagText(`${res.ok ? "Test sent ✓" : "Test FAILED ✗"} — ${res.diag || res.error || "no info"}`);
    // Write the full GATT dump to RTDB so it can be read server-side (the operator
    // doesn't have to transcribe anything). Best-effort — never blocks the UI.
    try {
      await set(ref(database, "printer_diag/latest"), {
        at: serverNowIso(),
        ok: !!res.ok,
        diag: res.diag || null,
        error: res.error || null,
        dump: res.dump || null,
      });
    } catch (e) { /* diagnostic only */ }
  };

  // On-hand for a product+size. When a location is picked, show THAT location's qty
  // ("see what's there"); otherwise the total summed across every location.
  const onHand = (pid, size) => {
    if (loc !== "all") { const c = cells?.[loc]?.[pid]?.[size]; return c && typeof c.qty === "number" ? c.qty : 0; }
    let n = 0;
    for (const l of Object.keys(cells || {})) { const c = cells[l]?.[pid]?.[size]; if (c && typeof c.qty === "number") n += c.qty; }
    return n;
  };
  // Total at the picked location (for the "only what's here" filter).
  const locTotal = (pid) => Object.values(cells?.[loc]?.[pid] || {}).reduce((s, c) => s + (typeof c?.qty === "number" ? c.qty : 0), 0);

  // Category chips — data-driven from the sized catalogue.
  const categories = useMemo(() => {
    const set = new Set();
    for (const p of products || []) if (p?.category && Array.isArray(p.sizes) && p.sizes.length) set.add(String(p.category));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Forgiving search (fuzzy name + barcode/sku/per-size codes; code hits first).
  // Empty query lists products NEWEST-FIRST — a product id is "p" + serverNowMs()
  // at creation (App.jsx), so the id encodes the upload time; just-added
  // products sit at the top ready to select and print, instead of being buried
  // alphabetically. Ties/legacy ids fall back to name order. Location +
  // category pre-filter both; a typed search keeps its relevance ranking.
  const createdMs = (p) => { const m = /^p(\d{13})$/.exec(p?.id || ""); return m ? Number(m[1]) : 0; };
  const filtered = useMemo(() => {
    // A DEACTIVATED product is off every staff list (owner spec 2026-09-05,
    // BUG 1). Barcodes is open to EVERY signed-in staff member — not the
    // stockRole-gated admin section — so a retired line must not be printable
    // or findable here. It stays in full in the Stock section, where its cells
    // are adjusted and its history read, and one tap in Leftovers puts it back.
    const predicate = (p) =>
      !isDeactivated(p) &&
      Array.isArray(p.sizes) && p.sizes.length &&
      (cat === "all" || p.category === cat) &&
      (loc === "all" || (cells?.[loc]?.[p.id] && locTotal(p.id) > 0));
    if (!search.trim()) {
      return [...(products || [])]
        .filter(p => p && p.id && p.name && predicate(p))
        .sort((a, b) => (createdMs(b) - createdMs(a)) || a.name.localeCompare(b.name));
    }
    return searchProducts(products, search, { limit: 500, predicate });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, search, cat, loc, cells]);

  const toggle = (p, size) => setSel(s => {
    const k = keyOf(p.id, size); const next = { ...s };
    if (next[k]) delete next[k];
    else next[k] = { productId: p.id, productName: p.name, size, count: String(Math.max(1, onHand(p.id, size))) };
    return next;
  });
  const setCount = (k, v) => setSel(s => (s[k] ? { ...s, [k]: { ...s[k], count: v } } : s));
  const selList = Object.entries(sel);

  const doPrint = async () => {
    if (!selList.length) return flash("err", "Select at least one size to print.");
    setBusy(true);
    // Connect FIRST — the printer picker needs the user-tap activation, which the
    // async barcode reservations below would otherwise consume (Android Chrome).
    // Best-effort: persist the USB printer's identity (VID/PID + iface/endpoints, or
    // every failed attempt) to RTDB so it can be read server-side. The on-screen
    // status line under the printer buttons carries the same detail.
    const recordXprinterDiag = async (error) => {
      if (transport !== "xprinter") return;
      const d = getXprinterDiag();
      if (error) setDiagText(error);
      try { await set(ref(database, "printer_diag/xprinter"), { ...(d || {}), error: error || null }); }
      catch { /* diagnostic only */ }
    };
    let conn;
    try { conn = await connectTransport(transport); }
    catch (e) {
      setBusy(false);
      await recordXprinterDiag(String(e?.message || e));
      return flash("err", `Couldn't connect to the printer: ${String(e?.message || e)}`);
    }
    await recordXprinterDiag(null);
    const items = []; let failReserve = 0, noCode = 0;
    for (const [, it] of selList) {
      try {
        // canMint (stockRole): reserve-if-missing / reuse. Otherwise reprint-only:
        // read the existing code, never mint (which would hit the stockRole-gated
        // /barcodes write). Sizes with no code yet are skipped with a message.
        const code = canMint ? (await ensureBarcode(it.productId, it.size)).code : await getBarcode(it.productId, it.size);
        const c = parseInt(it.count, 10) || 0;
        if (!code) { noCode++; continue; }
        if (c > 0) items.push({ code, productName: it.productName, size: it.size, count: c });
      } catch { failReserve++; }
    }
    if (!items.length) {
      setBusy(false);
      return flash("err", noCode ? `No printable labels — ${noCode} size(s) have no barcode yet (a warehouse/admin user must create them first).`
                                 : `Nothing to print${failReserve ? ` (${failReserve} failed)` : " (all counts 0)"}.`);
    }
    const res = await printLabels({ items, transport, conn });
    setBusy(false);
    const skipped = [];
    if (noCode) skipped.push(`${noCode} had no code`);
    if (failReserve) skipped.push(`${failReserve} failed`);
    const extra = skipped.length ? ` · ${skipped.join(", ")}` : "";
    const diag = res.diag ? ` [${res.diag}]` : "";
    if (res.ok) flash("ok", `Sent ${res.printed} label(s) to ${res.routeLabel || TRANSPORTS.find(t => t.id === transport)?.label}${extra}.${diag}`);
    else flash("err", `Print failed: ${res.error} — codes are saved; retry.${diag}`);
  };/*@end useBarcodeCatalogEngine*/
  return {
    wide, search, setSearch, openId, setOpenId, sel, setSel, transport, setTransportState, setTransport, busy, setBusy, toast, setToast, diagText,
    setDiagText, lightbox, setLightbox, loc, setLoc, cat, setCat, lastKey, setLastKey, previewCode, setPreviewCode, allCells, registry, scope, cells,
    locations, flash, doTest, onHand, locTotal, categories, createdMs, filtered, toggle, setCount, selList, doPrint,
  };
}
