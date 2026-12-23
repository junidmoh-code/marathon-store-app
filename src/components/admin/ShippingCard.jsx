// ─── SHIPPING — THE NUMBERS A PARCEL IS BUILT FROM ───────────────────────────
//
// Super-admin only (#admin/shipping). Every number estimateParcel uses, as an
// editable field with an "unmeasured" marker until Junid measures it: the
// per-category packed sizes and weights (footwear by size band), the boxes he
// stocks, the volumetric divisors, and the drop-box (locker) rule. Below them,
// a "test an order" panel: type an /online_orders ref, it is read by EXACT
// path (one get, never the whole node), the parcel is computed with the
// numbers on screen, and live Courier Guy quotes are fetched beside it.
//
// NOTHING IN THIS CARD BOOKS ANYTHING. Quotes are rates calls, made by the
// Mac mini's quote runner (scripts/shipping/quote-runner.mjs) — the browser
// never holds the API key. The card writes a request to
// /shipping_quotes/requests/{id} and watches ONE answer node,
// /shipping_quotes/answers/{id}, until it arrives or times out. The live
// switch is shown, disabled: "Enable after measurement".
//
// Saving uses update() on /config/shipping with the editable keys only, so
// /config/shipping/live is never written from here.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDatabase, ref, get, set, update, onValue, push } from "firebase/database";
import { isSuperAdmin as isSuperAdminEmail, SUPER_ADMIN_RULE_EXPR } from "../../config/superAdmins";
import { DEFAULT_SHIPPING_CONFIG, ITEM_KINDS, mergeShippingConfig } from "../../shipping/shippingConfig.js";
import { estimateParcel } from "../../shipping/estimateParcel.js";
import { orderLines, deliveryAddress, deliveryContact, orderRef } from "../../shipping/orderShipment.js";
import { assertSafeSegment } from "../../utils/sizeKey.js";
import { T, R, TYPE, sg, FONT_SG } from "../../theme/tokens";

export const QUOTE_TIMEOUT_MS = 60_000;

const EDITABLE_KEYS = ["collectionAddress", "collectionContact", "shoebox", "flatBag", "volumetricDivisor", "divisorByServiceGroup", "items", "boxes", "dropBox", "doorServiceCode", "excludeServiceCodes", "maxChargeRand"];

export const RULE_TEXT = `"config": {
  "shipping": {
    ".write": "auth != null && ${SUPER_ADMIN_RULE_EXPR}",
    "live": { ".validate": "newData.isBoolean()" }
  }
},
"shipping_quotes": {
  ".read": "auth != null && ${SUPER_ADMIN_RULE_EXPR}",
  ".write": "auth != null && ${SUPER_ADMIN_RULE_EXPR}",
  "answers": { ".indexOn": ["answeredAt"] }
}`;

const S = {
  page: { background: "transparent", minHeight: "100vh", color: "#F0F2F7", padding: "16px 16px 80px", maxWidth: 900, margin: "0 auto", fontFamily: FONT_SG },
  btn: { ...sg.quiet, borderRadius: R.pill, padding: "8px 15px", minHeight: 40, fontSize: 14, cursor: "pointer" },
  primary: { ...sg.primary, borderRadius: R.pill, padding: "8px 19px", minHeight: 40, fontSize: 14, cursor: "pointer" },
  section: { ...sg.card, marginTop: 20, padding: 16 },
  h2: { ...sg.groupLabel, margin: "0 0 12px" },
  row: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "10px 0", borderTop: `1px solid ${T.separator}` },
  label: { fontSize: 14, fontWeight: 600, minWidth: 180, flex: "1 1 180px" },
  num: { width: 66, boxSizing: "border-box", ...sg.field, background: "#000", padding: "7px 8px", fontSize: 14, fontVariantNumeric: "tabular-nums" },
  text: { ...sg.field, background: "#000", padding: "7px 10px", fontSize: 14, minWidth: 120 },
  unmeasured: { fontSize: 11, fontWeight: 700, color: T.amberText, border: "1px solid rgba(251,191,36,.45)", background: T.amberSoft, borderRadius: R.pill, padding: "2px 8px" },
  measured: { fontSize: 11, fontWeight: 700, color: T.greenText, border: "1px solid rgba(48,209,88,.45)", background: T.greenSoft, borderRadius: R.pill, padding: "2px 8px" },
  muted: { fontSize: 13, color: T.label3 },
};

function Num({ value, onChange, step = 0.1, label }) {
  return (
    <input
      aria-label={label}
      type="number"
      step={step}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      style={S.num}
    />
  );
}

function Measured({ value, onChange }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
      <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
      <span style={value === true ? S.measured : S.unmeasured}>{value === true ? "measured" : "unmeasured"}</span>
    </label>
  );
}

function Dims({ obj, onChange, prefix }) {
  return (
    <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
      <Num label={`${prefix} length cm`} value={obj.lengthCm} step={0.5} onChange={(v) => onChange({ ...obj, lengthCm: v })} />×
      <Num label={`${prefix} width cm`} value={obj.widthCm} step={0.5} onChange={(v) => onChange({ ...obj, widthCm: v })} />×
      <Num label={`${prefix} height cm`} value={obj.heightCm} step={0.5} onChange={(v) => onChange({ ...obj, heightCm: v })} />
      <span style={S.muted}>cm</span>
    </span>
  );
}

function RatesList({ title, block }) {
  if (!block) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>{title}</div>
      {block.error && <div style={{ color: T.redText, fontSize: 13 }}>{block.error}</div>}
      {!block.error && !(block.rates?.length) && <div style={S.muted}>No rates for this parcel.</div>}
      {(block.rates ?? []).map((r) => (
        <div key={r.code} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "2px 0" }}>
          <span>{r.code} · {r.name}</span>
          <span>R {Number(r.rate).toFixed(2)} · {r.chargedKg} kg</span>
        </div>
      ))}
    </div>
  );
}

// "1 sneaker, 2 tops, 1 cap" — what is in one parcel.
const KIND_WORDS = {
  sneakerAdult: ["sneaker", "sneakers"], sneakerKids: ["kids sneaker", "kids sneakers"], slides: ["slides", "slides"],
  foldedTop: ["top", "tops"], foldedBottoms: ["bottoms", "bottoms"], tracksuitSet: ["tracksuit", "tracksuits"],
  cap: ["cap", "caps"], bag: ["bag", "bags"], perfume: ["perfume", "perfumes"], accessory: ["accessory", "accessories"],
};
export function summariseContents(contents) {
  const n = {};
  for (const c of contents || []) n[c.kind] = (n[c.kind] || 0) + 1;
  return Object.entries(n).map(([k, c]) => `${c} ${(KIND_WORDS[k] || [k, k])[c === 1 ? 0 : 1]}`).join(", ");
}

export default function ShippingCard({ authUser, products = null, onExit }) {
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
      <div style={{ padding: 24, color: T.label2, background: "transparent", minHeight: "100vh", fontFamily: FONT_SG }}>
        This card is for the account owner only.
        <div><button onClick={onExit} style={{ ...S.btn, marginTop: 16 }}>Back</button></div>
      </div>
    );
  }

  if (!cfg) return <div style={{ ...S.page, color: T.label2 }}>Reading…</div>;

  const unmeasuredCount =
    ITEM_KINDS.filter((k) => cfg.items[k]?.measured !== true).length +
    (cfg.boxes ?? []).filter((b) => b.measured !== true).length +
    (cfg.dropBox?.lockers ?? []).filter((l) => l.measured !== true).length;

  return (
    <div style={S.page}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h1 style={{ ...TYPE.title1, margin: 0 }}>Shipping</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={save} style={S.primary} disabled={saveState === "saving"}>Save</button>
          <button onClick={onExit} style={S.btn}>Back</button>
        </div>
      </div>
      <div style={{ ...S.muted, color: T.label2, marginTop: 8, lineHeight: 1.45 }}>
        Courier Guy parcels are worked out from these numbers — nobody types a size or a weight.
        {unmeasuredCount > 0 && <> <span style={{ color: "#FFD15C" }}>{unmeasuredCount} still unmeasured.</span></>}
      </div>
      {saveState === "saved" && <div style={{ color: T.greenText, fontSize: 13, marginTop: 6 }}>Saved.</div>}
      {saveState === "denied" && (
        <div style={{ ...S.section, borderColor: T.amber }}>
          <div style={{ color: "#FFD15C", fontWeight: 600, fontSize: 14 }}>The database rule for /config/shipping has not been added yet</div>
          <pre style={{ marginTop: 10, padding: 10, background: "#000", border: `1px solid ${T.separator}`, borderRadius: R.sm, color: T.label2, fontSize: 12, overflowX: "auto" }}>{RULE_TEXT}</pre>
        </div>
      )}
      {saveState?.startsWith?.("error") && <div style={{ color: T.redText, fontSize: 13, marginTop: 6 }}>{saveState}</div>}
      {loadError && <div style={{ color: "#FFD15C", fontSize: 13, marginTop: 6 }}>Showing defaults — could not read /config/shipping: {loadError}</div>}

      {/* ── live switch: shown, never enabled from here ── */}
      <div style={{ ...S.section, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Book real shipments</div>
          <div style={S.muted}>Enable after measurement</div>
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, opacity: 0.5 }}>
          <input type="checkbox" aria-label="Book real shipments" checked={live} disabled readOnly />
          <span style={{ fontSize: 13 }}>{live ? "On" : "Off — dry run"}</span>
        </label>
      </div>

      {/* ── items ── */}
      <div style={S.section}>
        <h2 style={S.h2}>What each item packs as</h2>
        {ITEM_KINDS.map((k) => {
          const it = cfg.items[k];
          if (!it) return null;
          const setIt = (next) => patch((c) => { c.items[k] = next; return c; });
          return (
            <div key={k} style={S.row}>
              <span style={S.label}>{it.label}</span>
              <Dims obj={it} prefix={it.label} onChange={setIt} />
              {Array.isArray(it.bands) ? (
                <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
                  {it.bands.map((b, i) => (
                    <span key={i} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 13 }}>
                      ≤ {it.sizeScale === "euKids" ? "EU" : "UK"} <Num label={`${it.label} band ${i + 1} size`} value={b.upToSize} step={0.5}
                        onChange={(v) => patch((c) => { c.items[k].bands[i].upToSize = v; return c; })} />
                      <Num label={`${it.label} band ${i + 1} kg`} value={b.kg} step={0.05}
                        onChange={(v) => patch((c) => { c.items[k].bands[i].kg = v; return c; })} /> kg
                    </span>
                  ))}
                </span>
              ) : (
                <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                  <Num label={`${it.label} kg`} value={it.kg} step={0.05} onChange={(v) => setIt({ ...it, kg: v })} /><span style={S.muted}>kg</span>
                </span>
              )}
              {it.flatCm !== undefined && (
                <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                  <Num label={`${it.label} flat cm`} value={it.flatCm} step={0.1} onChange={(v) => setIt({ ...it, flatCm: v })} /><span style={S.muted}>cm flat</span>
                </span>
              )}
              <Measured value={it.measured} onChange={(v) => setIt({ ...it, measured: v })} />
            </div>
          );
        })}
      </div>

      {/* ── the shoebox: the unit every pair ships in ── */}
      <div style={S.section}>
        <h2 style={S.h2}>The sneaker box (the order ships as ONE parcel)</h2>
        <div style={S.row}>
          <span style={S.label}>Outer size</span>
          <Dims obj={cfg.shoebox} prefix="shoebox" onChange={(next) => patch((c) => { c.shoebox = next; return c; })} />
          <Measured value={cfg.shoebox?.measured} onChange={(v) => patch((c) => { c.shoebox.measured = v; return c; })} />
        </div>
        <div style={S.row}>
          <span style={S.label}>Soft goods stuffed into each box, up to</span>
          <Num label="shoebox fill budget kg" value={cfg.shoebox?.fillBudgetKg} step={0.1}
            onChange={(v) => patch((c) => { c.shoebox.fillBudgetKg = v; return c; })} /><span style={S.muted}>kg</span>
        </div>
        <div style={{ ...S.muted, marginTop: 4 }}>Soft goods past the fill budget lie flat on top, each at its own flat thickness (below). No padding.</div>
      </div>

      {/* ── the flat courier bag: clothing with no footwear ── */}
      {cfg.flatBag && (
        <div style={S.section}>
          <h2 style={S.h2}>Flat courier bag (clothing, no footwear)</h2>
          <div style={S.row}>
            <span style={S.label}>Bag size</span>
            <Num label="flat bag length cm" value={cfg.flatBag.lengthCm} step={0.5} onChange={(v) => patch((c) => { c.flatBag.lengthCm = v; return c; })} />×
            <Num label="flat bag width cm" value={cfg.flatBag.widthCm} step={0.5} onChange={(v) => patch((c) => { c.flatBag.widthCm = v; return c; })} /><span style={S.muted}>cm</span>
            <Measured value={cfg.flatBag.measured} onChange={(v) => patch((c) => { c.flatBag.measured = v; return c; })} />
          </div>
          <div style={S.row}>
            <span style={S.label}>Height: the goods' thickness, from</span>
            <Num label="flat bag min height cm" value={cfg.flatBag.minHeightCm} step={0.5} onChange={(v) => patch((c) => { c.flatBag.minHeightCm = v; return c; })} />
            <span style={S.muted}>to</span>
            <Num label="flat bag max height cm" value={cfg.flatBag.maxHeightCm} step={0.5} onChange={(v) => patch((c) => { c.flatBag.maxHeightCm = v; return c; })} />
            <span style={S.muted}>cm (thicker → a box below)</span>
          </div>
        </div>
      )}

      {/* ── boxes ── */}
      <div style={S.section}>
        <h2 style={S.h2}>Boxes in stock</h2>
        {(cfg.boxes ?? []).map((b, i) => {
          const setB = (next) => patch((c) => { c.boxes[i] = next; return c; });
          return (
            <div key={b.id ?? `seed-${i}`} style={S.row}>
              <input aria-label={`box ${i + 1} code`} value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} style={{ ...S.text, minWidth: 70, width: 70 }} />
              <input aria-label={`box ${i + 1} label`} value={b.label ?? ""} onChange={(e) => setB({ ...b, label: e.target.value })} style={{ ...S.text, flex: "1 1 140px" }} />
              <Dims obj={b} prefix={`box ${b.code}`} onChange={setB} />
              <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <Num label={`box ${b.code} empty kg`} value={b.tareKg} step={0.05} onChange={(v) => setB({ ...b, tareKg: v })} /><span style={S.muted}>kg empty</span>
              </span>
              <Measured value={b.measured} onChange={(v) => setB({ ...b, measured: v })} />
              <button style={S.btn} onClick={() => patch((c) => { c.boxes.splice(i, 1); return c; })}>Remove</button>
            </div>
          );
        })}
        <button style={{ ...S.btn, marginTop: 8 }} onClick={() => patch((c) => {
          c.boxes.push({ id: `box-${Date.now().toString(36)}`, code: `BOX${c.boxes.length + 1}`, label: "New box", lengthCm: 30, widthCm: 20, heightCm: 10, tareKg: 0.2, measured: false });
          return c;
        })}>Add a box</button>
      </div>

      {/* ── weight maths ── */}
      <div style={S.section}>
        <h2 style={S.h2}>Volumetric weight</h2>
        <div style={S.row}>
          <span style={S.label}>Divisor the estimate uses (cm³ per kg)</span>
          <Num label="volumetric divisor" value={cfg.volumetricDivisor} step={500}
            onChange={(v) => patch((c) => { c.volumetricDivisor = v; return c; })} />
          <span style={S.measured}>measured from TCG rates</span>
        </div>
        {Object.entries(cfg.divisorByServiceGroup ?? {}).map(([g, d]) => (
          <div key={g} style={S.row}>
            <span style={S.label}>{g}</span>
            <Num label={`divisor ${g}`} value={d} step={500} onChange={(v) => patch((c) => { c.divisorByServiceGroup[g] = v; return c; })} />
          </div>
        ))}
        <div style={{ ...S.muted, marginTop: 6 }}>Chargeable weight = the larger of actual and L×W×H ÷ divisor. Courier Guy's own quote is always the price.</div>
      </div>

      {/* ── drop box ── */}
      <div style={S.section}>
        <h2 style={S.h2}>Drop box (TCG locker)</h2>
        <div style={S.row}>
          <span style={S.label}>Use a locker when the parcel fits one</span>
          <input type="checkbox" aria-label="drop box enabled" checked={cfg.dropBox.enabled === true}
            onChange={(e) => patch((c) => { c.dropBox.enabled = e.target.checked; return c; })} />
          <span style={S.muted}>drop-off point {cfg.dropBox.pickupPointId} ({cfg.dropBox.pickupPointProvider}) — "Any locker"</span>
        </div>
        {(cfg.dropBox.lockers ?? []).map((lk, i) => {
          const setL = (next) => patch((c) => { c.dropBox.lockers[i] = next; return c; });
          return (
            <div key={lk.size} style={S.row}>
              <span style={{ ...S.label, minWidth: 60, flex: "0 0 60px" }}>Locker {lk.size}</span>
              <Dims obj={lk} prefix={`locker ${lk.size}`} onChange={setL} />
              <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                ≤ <Num label={`locker ${lk.size} max kg`} value={lk.maxKg} step={0.5} onChange={(v) => setL({ ...lk, maxKg: v })} /><span style={S.muted}>kg</span>
              </span>
              <input aria-label={`locker ${lk.size} service`} value={lk.serviceCode} onChange={(e) => setL({ ...lk, serviceCode: e.target.value })} style={S.text} />
              <Measured value={lk.measured} onChange={(v) => setL({ ...lk, measured: v })} />
            </div>
          );
        })}
        <div style={S.row}>
          <span style={S.label}>Above every locker: door collection, service</span>
          <input aria-label="door service" value={cfg.doorServiceCode} onChange={(e) => patch((c) => { c.doorServiceCode = e.target.value; return c; })} style={S.text} />
          <span style={S.muted}>(booking takes the cheapest door quote, never</span>
          <input aria-label="excluded services" value={(cfg.excludeServiceCodes ?? []).join(", ")}
            onChange={(e) => patch((c) => { c.excludeServiceCodes = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); return c; })} style={S.text} />
          <span style={S.muted}>)</span>
        </div>
      </div>

      <div style={S.section}>
        <h2 style={S.h2}>Spend ceiling</h2>
        <div style={S.row}>
          <span style={S.label}>Never book a parcel quoted above (R, incl. VAT)</span>
          <Num label="max charge rand" value={cfg.maxChargeRand} step={10} onChange={(v) => patch((c) => { c.maxChargeRand = v; return c; })} />
        </div>
      </div>

      {/* ── collection address ── */}
      <div style={S.section}>
        <h2 style={S.h2}>Collected from</h2>
        {["company", "street_address", "local_area", "city", "zone", "code"].map((f) => (
          <div key={f} style={S.row}>
            <span style={S.label}>{f.replace("_", " ")}</span>
            <input aria-label={`collection ${f}`} value={cfg.collectionAddress?.[f] ?? ""}
              onChange={(e) => patch((c) => { c.collectionAddress[f] = e.target.value; return c; })} style={{ ...S.text, flex: "1 1 220px" }} />
          </div>
        ))}
      </div>

      <div style={S.section}>
        <h2 style={S.h2}>Collection contact (Courier Guy calls or emails them)</h2>
        {[["name", "name"], ["mobile_number", "mobile"], ["email", "email"]].map(([f, label]) => (
          <div key={f} style={S.row}>
            <span style={S.label}>{label}</span>
            <input aria-label={`collection contact ${label}`} value={cfg.collectionContact?.[f] ?? ""}
              onChange={(e) => patch((c) => { c.collectionContact = { ...(c.collectionContact ?? {}), [f]: e.target.value }; return c; })} style={{ ...S.text, flex: "1 1 220px" }} />
          </div>
        ))}
        {!cfg.collectionContact?.mobile_number && !cfg.collectionContact?.email && (
          <div style={{ color: "#FFD15C", fontSize: 13, marginTop: 6 }}>A mobile or email is needed before anything can be booked.</div>
        )}
      </div>

      {/* ── test an order ── */}
      <div style={S.section}>
        <h2 style={S.h2}>Test an order</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input aria-label="order ref" placeholder="Order code (KQZ) or Shopify order id" value={refInput}
            onChange={(e) => setRefInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") loadOrder(); }}
            style={{ ...S.text, flex: "1 1 200px" }} />
          <button style={S.btn} onClick={loadOrder}>Read order</button>
        </div>
        {orderState && <div style={{ ...S.muted, marginTop: 8 }}>{orderState}</div>}
        {test && (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
            <div style={{ flex: "1 1 280px" }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{orderRef(order) || order.key} <span style={S.muted}>· /online_orders/{order.key}</span></div>
              {test.lines.map((l, i) => (
                <div key={i} style={{ fontSize: 13 }}>{l.qty} × {l.name || l.productId} {l.size && `(${l.size})`}</div>
              ))}
              <div style={{ ...S.muted, marginTop: 6 }}>
                {[test.addr.address.street_address, test.addr.address.local_area, test.addr.address.city, test.addr.address.code].filter(Boolean).join(", ")}
              </div>
              {[...test.addr.missing, ...test.contact.missing].length > 0 && (
                <div style={{ color: "#FFD15C", fontSize: 13 }}>Missing: {[...test.addr.missing, ...test.contact.missing].join(", ")}</div>
              )}
              {test.parcelError && <div style={{ color: T.redText, fontSize: 13 }}>{test.parcelError}</div>}
              {test.parcel && (
                <div style={{ marginTop: 10, fontSize: 14 }} data-testid="ship-parcels">
                  <div><b>{test.parcel.parcelCount} {test.parcel.parcelCount === 1 ? "parcel" : "parcels"}</b> · {test.parcel.chargeableKg} kg chargeable in all</div>
                  {test.parcel.parcels.map((p, i) => (
                    <div key={i} style={{ marginTop: 4 }}>
                      {i + 1}. <b>{p.kind === "shoebox" ? "Shoebox" : p.kind === "flatBag" ? "Flat bag" : p.boxCode ?? "No standard box fits"}</b> · {p.lengthCm}×{p.widthCm}×{p.heightCm} cm
                      · {p.actualKg} kg actual · {p.volumetricKg} kg vol · <b>{p.chargeableKg} kg</b>
                      <span style={S.muted}> — {summariseContents(p.contents)}</span>
                    </div>
                  ))}
                  <div style={{ marginTop: 4 }}>{test.parcel.dropBoxEligible ? `Drop box — locker ${test.parcel.lockerSize}` : "Door-to-door"} · {test.parcel.service}</div>
                  {test.parcel.guessed.length > 0 && <div style={{ color: "#FFD15C", fontSize: 13 }}>Guessed as a folded top: {test.parcel.guessed.join(", ")}</div>}
                  {test.parcel.unmeasured.length > 0 && <div style={{ color: "#FFD15C", fontSize: 13 }}>Built from unmeasured: {test.parcel.unmeasured.join(", ")}</div>}
                  <button style={{ ...S.primary, marginTop: 10 }} onClick={requestQuotes} disabled={quote?.state === "waiting"}>Get live quotes</button>
                </div>
              )}
            </div>
            <div style={{ flex: "1 1 280px" }}>
              {quote?.state === "waiting" && <div style={S.muted}>Asking Courier Guy (via the Mac mini)…</div>}
              {quote?.state === "timeout" && <div style={{ color: "#FFD15C", fontSize: 13 }}>The Mac mini did not answer within a minute — is com.marathon.shippingquotes running?</div>}
              {quote?.state === "denied" && <pre style={{ padding: 10, background: "#000", border: `1px solid ${T.separator}`, borderRadius: R.sm, color: T.label2, fontSize: 12, overflowX: "auto" }}>{RULE_TEXT}</pre>}
              {quote?.state === "error" && <div style={{ color: T.redText, fontSize: 13 }}>{quote.error}</div>}
              {quote?.state === "answered" && (
                <>
                  {quote.answer.error && <div style={{ color: T.redText, fontSize: 13 }}>{quote.answer.error}</div>}
                  <RatesList title="Drop box (locker)" block={quote.answer.locker} />
                  <RatesList title="Door collection" block={quote.answer.door} />
                  {quote.answer.chosen && (
                    <div style={{ marginTop: 10, fontSize: 14 }}>
                      Booking would choose <b>{quote.answer.chosen.code}</b> at R {Number(quote.answer.chosen.rate).toFixed(2)}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
