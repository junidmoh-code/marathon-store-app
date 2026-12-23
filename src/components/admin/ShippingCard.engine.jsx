// ─── ENGINE of ShippingCard.jsx ───
// Moved out of ShippingCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useShippingEngine: the shipping numbers, their save, and testing an order with live quotes
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDatabase, ref, get, set, update, onValue, push } from "firebase/database";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { ITEM_KINDS, mergeShippingConfig } from "../../shipping/shippingConfig.js";
import { estimateParcel } from "../../shipping/estimateParcel.js";
import { orderLines, deliveryAddress, deliveryContact, orderRef } from "../../shipping/orderShipment.js";
import { assertSafeSegment } from "../../utils/sizeKey.js";

/*@lift core1*/

export const QUOTE_TIMEOUT_MS = 60_000;

const EDITABLE_KEYS = ["collectionAddress", "collectionContact", "shoebox", "flatBag", "volumetricDivisor", "divisorByServiceGroup", "items", "boxes", "dropBox", "doorServiceCode", "excludeServiceCodes", "maxChargeRand"];/*@end core1*/
/*@lift core2*/

const S = {
  page: { background: "#000", minHeight: "100vh", color: "#f2f2f7", padding: "16px 16px 80px", maxWidth: 900, margin: "0 auto" },
  btn: { background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" },
  primary: { background: "#0a84ff", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" },
  section: { marginTop: 22, border: "1px solid #2c2c2e", borderRadius: 10, padding: 14, background: "#1c1c1e" },
  h2: { fontSize: 13, color: "#8e8e93", textTransform: "uppercase", letterSpacing: 0.6, margin: "0 0 10px" },
  row: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "6px 0", borderTop: "1px solid #2c2c2e" },
  label: { fontSize: 14, minWidth: 180, flex: "1 1 180px" },
  num: { width: 64, background: "#000", color: "#f2f2f7", border: "1px solid #3a3a3c", borderRadius: 6, padding: "4px 6px", fontSize: 14 },
  text: { background: "#000", color: "#f2f2f7", border: "1px solid #3a3a3c", borderRadius: 6, padding: "4px 6px", fontSize: 14, minWidth: 120 },
  unmeasured: { fontSize: 11, color: "#ff9f0a", border: "1px solid #ff9f0a", borderRadius: 4, padding: "1px 5px" },
  measured: { fontSize: 11, color: "#30d158", border: "1px solid #30d158", borderRadius: 4, padding: "1px 5px" },
  muted: { fontSize: 13, color: "#8e8e93" },
};/*@end core2*/

export {
  EDITABLE_KEYS, S,
};

export function useShippingEngine({ authUser, products = null, onExit }) {/*@lift useShippingEngine*/
  // isSuperAdmin (Junid or Jafer, lowercased + trimmed) — the same two addresses the RTDB rule names.
  const isSuperAdmin = isSuperAdminEmail(authUser?.email);

  const [cfg, setCfg] = useState(null);
  const [live, setLive] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [saveState, setSaveState] = useState(null);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let cancelled = false;
    get(ref(getDatabase(), "config/shipping"))
      .then((snap) => {
        if (cancelled) return;
        const v = snap.exists() ? snap.val() : null;
        setLive(v?.live === true);
        setCfg(mergeShippingConfig(v));
      })
      .catch((e) => { if (!cancelled) { setLoadError(String(e?.message || e)); setCfg(mergeShippingConfig(null)); } });
    return () => { cancelled = true; };
  }, [isSuperAdmin]);

  const patch = useCallback((fn) => { setCfg((c) => fn(JSON.parse(JSON.stringify(c)))); setSaveState(null); }, []);

  const save = useCallback(async () => {
    setSaveState("saving");
    try {
      const out = {};
      for (const k of EDITABLE_KEYS) out[k] = cfg[k];
      await update(ref(getDatabase(), "config/shipping"), out);
      setSaveState("saved");
    } catch (e) {
      setSaveState(/permission_denied/i.test(String(e?.message || e)) ? "denied" : `error: ${e?.message || e}`);
    }
  }, [cfg]);

  // ── test an order ──
  const [refInput, setRefInput] = useState("");
  const [order, setOrder] = useState(null);
  const [orderState, setOrderState] = useState(null);
  const [quote, setQuote] = useState(null);
  const quoteUnsub = useRef(null);
  const quoteTimer = useRef(null);
  // Every request (and every order read) takes a ticket; an answer or timeout
  // for a stale ticket — a newer request, a new order, an unmounted card —
  // writes nothing. Same guard as CostWatchCard's loadGen.
  const quoteGen = useRef(0);
  const stopQuote = () => {
    quoteGen.current += 1;
    if (quoteUnsub.current) { quoteUnsub.current(); quoteUnsub.current = null; }
    if (quoteTimer.current) { clearTimeout(quoteTimer.current); quoteTimer.current = null; }
  };
  useEffect(() => stopQuote, []);

  const loadOrder = useCallback(async () => {
    stopQuote();
    setQuote(null);
    setOrder(null);
    let seg;
    try { seg = assertSafeSegment(refInput.trim(), "order ref"); }
    catch { setOrderState("That is not a valid order ref."); return; }
    // Orders are keyed by their Shopify order id; the three-letter code (KQZ)
    // is a field on the order, looked up through its registry by exact path.
    if (/^[a-z]{3}$/i.test(seg)) {
      const code = seg.toUpperCase();
      try {
        const claim = await get(ref(getDatabase(), `online_order_refs/${code}`));
        if (!claim.exists()) { setOrderState(`No order has the code ${code}.`); return; }
        seg = String(claim.val().orderId);
      } catch (e) {
        setOrderState(`Could not look up ${code}: ${e?.message || e}`);
        return;
      }
    }
    setOrderState("Reading…");
    try {
      const snap = await get(ref(getDatabase(), `online_orders/${seg}`));
      if (!snap.exists()) { setOrderState(`No order at /online_orders/${seg}.`); return; }
      setOrder({ key: seg, ...snap.val() });
      setOrderState(null);
    } catch (e) {
      setOrderState(`Could not read the order: ${e?.message || e}`);
    }
  }, [refInput]);

  const test = useMemo(() => {
    if (!order || !cfg) return null;
    const lines = orderLines(order, products);
    const addr = deliveryAddress(order);
    const contact = deliveryContact(order);
    let parcel = null, parcelError = null;
    try { parcel = estimateParcel(lines, cfg); } catch (e) { parcelError = String(e?.message || e); }
    return { lines, addr, contact, parcel, parcelError };
  }, [order, cfg, products]);

  const requestQuotes = useCallback(async () => {
    if (!test?.parcel) return;
    stopQuote();
    const gen = quoteGen.current;
    const current = () => quoteGen.current === gen;
    const db = getDatabase();
    const reqRef = push(ref(db, "shipping_quotes/requests"));
    const id = reqRef.key;
    setQuote({ state: "waiting", id });
    try {
      await set(reqRef, {
        ref: orderRef(order) || order.key,
        collectionAddress: cfg.collectionAddress,
        deliveryAddress: test.addr.address,
        parcels: test.parcel.parcels.map((p) => ({
          lengthCm: p.lengthCm, widthCm: p.widthCm, heightCm: p.heightCm, actualKg: p.actualKg,
        })),
        requestedAt: Date.now(),
        by: authUser?.email ?? null,
      });
    } catch (e) {
      if (current()) setQuote({ state: /permission_denied/i.test(String(e?.message || e)) ? "denied" : "error", error: String(e?.message || e) });
      return;
    }
    if (!current()) return; // the order changed (or the card closed) while the request was being written
    // ONE answer node, by exact path; dropped as soon as it answers.
    quoteUnsub.current = onValue(ref(db, `shipping_quotes/answers/${id}`), (snap) => {
      if (!snap.exists() || !current()) return;
      stopQuote();
      setQuote({ state: "answered", id, answer: snap.val() });
    }, (e) => { stopQuote(); setQuote({ state: "error", error: String(e?.message || e) }); });
    quoteTimer.current = setTimeout(() => {
      stopQuote();
      setQuote({ state: "timeout", id });
    }, QUOTE_TIMEOUT_MS);
  }, [test, order, cfg, authUser]);

  if (!isSuperAdmin) {
    return (
      <div style={{ padding: 24, color: "#8e8e93", background: "#000", minHeight: "100vh" }}>
        This card is for the account owner only.
        <div><button onClick={onExit} style={{ ...S.btn, marginTop: 16 }}>Back</button></div>
      </div>
    );
  }

  if (!cfg) return <div style={{ ...S.page, color: "#8e8e93" }}>Reading…</div>;

  const unmeasuredCount =
    ITEM_KINDS.filter((k) => cfg.items[k]?.measured !== true).length +
    (cfg.boxes ?? []).filter((b) => b.measured !== true).length +
    (cfg.dropBox?.lockers ?? []).filter((l) => l.measured !== true).length;/*@end useShippingEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    isSuperAdmin, cfg, setCfg, live, setLive, loadError, setLoadError, saveState, setSaveState, patch, save, refInput, setRefInput, order, setOrder,
    orderState, setOrderState, quote, setQuote, quoteUnsub, quoteTimer, quoteGen, stopQuote, loadOrder, test, requestQuotes, unmeasuredCount,
  };
}
