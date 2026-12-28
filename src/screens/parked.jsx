// Declarations nothing in the app reaches, kept as they were. Imported by nobody. Moved out of App.jsx by scripts/split/split-app.mjs.
import { useState, useEffect, useRef, useMemo, useCallback, useContext } from "react";
import { ref, onValue, update, remove, push, query, orderByChild, startAt } from "firebase/database";
import { database, auth } from "../firebase";
import { encodeSizeKey, decodeSizeKey, assertSafeSegment } from "../utils/sizeKey";
import { serverNowMs, serverNowIso, saHour } from "../utils/serverTime";
import { InsightsLogContext } from "../insights/InsightsLogContext";
import { useMirroredPath, useMirrorLeg } from "../offline/useMirroredPath";
import { EmptyListText } from "../offline/EmptyListText.jsx";
import { lazyScreen } from "../utils/lazyScreen.jsx";
import { subscribeLivePath, subscribeLiveQuery } from "../utils/sharedLiveRead";
import { CATEGORY_TREE } from "../utils/productCategory";
import { usePermissions } from "../components/PermissionsContext";
import { SizeTag } from "../components/SizeTag";
import { deviceStamp } from "../device/deviceStamp";
import { applyMovement } from "../components/stock/applyMovement";
import { fetchCentralAvailability, tomorrowTapOutcome, centralFedRow } from "../components/stock/tomorrowGate";
import { sellableLocations, labelFor, transferTargets } from "../components/stock/locations";
import { useNetwork } from "../utils/useNetwork";
import { currentNetwork } from "../utils/networkStore";
import { wallAllows, storesOf } from "../utils/networkRegistry";
import { useMySections } from "../utils/useMySections";
import { useStockCells, useLocations } from "../components/stock/useStock";
import { shopIdsOf } from "../utils/stores";
import { clothingSoldEventsForPeriod, clothingSectionLabel, saDateOf, saStartIso, CLOTHING_SOLD_BACKLOG_DAYS, CLOTHING_SOLD_STORES, CLOTHING_SOLD_MAX_RANGE_DAYS, CLOTHING_REFILL_REASON, CLOTHING_REFILL_UNDO_REASON } from "../utils/clothingSold";
import { bGreen } from "./CustomersView.jsx";
import { TV_EXPIRY_MS, TV_EXPIRY_CHECK_MS } from "./TvWithAutoCollect.jsx";
import { relativeTimeFromIso } from "./WarehouseView.jsx";
import { GalleryLightbox, BLUE_L, usePersistedTab, SHOP_LABELS, getSAPastDateString } from "./shared.jsx";
import { ProductIcon, ProductPhoto, STATUS, FONT, CARD, BLUE, BORDER, RADIUS, GLOW, useAuthReady } from "./base.jsx";

const bRed      = { background:"rgba(150,20,20,.15)",  border:"1px solid rgba(150,20,20,.4)",   color:"#F87171",  borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bTomorrow = { background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.35)", color:BLUE_L,     borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bDanger   = { ...bRed };
const bPrimary  = { ...bGreen };

// Tab presets
const tabOn  = { background:"rgba(60,110,255,.12)", border:"2px solid rgba(60,110,255,.4)",  color:BLUE_L, borderRadius:"999px", fontWeight:"600", cursor:"pointer", padding:"0.45rem 1.1rem", fontSize:"0.85rem" };
const tabOff = { background:CARD,                   border:"2px solid rgba(60,110,255,.08)", color:"#555", borderRadius:"999px", fontWeight:"600", cursor:"pointer", padding:"0.45rem 1.1rem", fontSize:"0.85rem" };

// Underline tab presets (used in Insights, Customers, Source)
const ulTabOn  = { background:"transparent", border:"none", borderBottom:`2px solid ${BLUE}`, color:BLUE,  padding:"0.9rem 1.1rem", cursor:"pointer", fontWeight:"600", fontSize:"0.83rem" };
const ulTabOff = { background:"transparent", border:"none", borderBottom:"2px solid transparent", color:"#555", padding:"0.9rem 1.1rem", cursor:"pointer", fontWeight:"600", fontSize:"0.83rem" };

// ─── CIRCUIT LINE DECORATION ─────────────────────────────────────────────────
function CircuitLine() {
  return (
    <div style={{ width:"100%", height:12, overflow:"hidden" }}>
      <svg width="100%" height="12" viewBox="0 0 600 12" preserveAspectRatio="none" style={{ display:"block" }}>
        <line x1="0" y1="6" x2="600" y2="6" stroke={BLUE} strokeWidth="0.5" strokeOpacity="0.3"/>
        {[60,150,240,330,420,510].map(x => (
          <g key={x}>
            <line x1={x} y1="6" x2={x} y2={x%120===60?"0":"12"} stroke={BLUE} strokeWidth="0.5" strokeOpacity="0.3"/>
            <circle cx={x} cy="6" r="2" fill={BLUE} opacity="0.35"/>
          </g>
        ))}
      </svg>
    </div>
  );
}

function updateProductSizes(id, sizes) {
  if (!id) return Promise.resolve();
  return update(ref(database, `products/${id}`), { sizes })
    .catch(err => console.warn("updateProductSizes failed:", err));
}

// inferProductType, dedupeByOrderNumber, returnedOrderNumberSet,
// excludeReturnedOrderNumbers + oosEventsForPeriod now live in ./utils/insights
// (single definition, unit-testable). Imported at the top of this file.

function updateProductHubs(id, hubs) {
  if (!id) return Promise.resolve();
  return update(ref(database, `products/${id}`), { hubs })
    .catch(err => console.warn("updateProductHubs failed:", err));
}

// Whole-node readers share ONE subscription via InsightsLogProvider — this hook
// only registers interest in it. Same signature and same newest-first ordering
// as the bare per-consumer onValue it replaces; the 18.73 MB is downloaded once
// while at least one consumer is mounted, and released ~5 min after the last one
// unmounts. See src/insights/InsightsLogProvider.jsx.
//
// Consumers that render a BOUNDED period must not use this — see
// useInsightsLogRecentDays below.
function useInsightsLog() {
  const { log, retain, release } = useContext(InsightsLogContext);
  useEffect(() => {
    retain();
    return release;
  }, [retain, release]);
  return log;
}
const getSAHour = saHour;

// ─── RESTOCK LOG + REQUESTS ───────────────────────────────────────────────────
// Every OOS event is permanently logged. Never deleted.
// Returns a Promise — callers await this before updating UI so the log write
// completes before the order status changes.
// RETAINED, NOT WIRED (2026-07-30). Nothing in this app calls it any more: the
// POS is the only restock trigger, writing restock_log itself for order
// collections and walk-ins. Kept as the reference for the entry shape both apps
// must agree on — Source reads this node and does not care which app wrote a
// row, so the shape is a cross-app contract even though only one side writes it
// today. If a store-app-side restock ever returns, it writes through here.
// eslint-disable-next-line no-unused-vars
async function logRestock(entry) {
  return push(ref(database, `restock_log/${entry.date}`), entry);
}

// ─── CLOTHING-SOLD REFILL: TRANSFERS + SKIPS ──────────────────────────────────
// Completion is now LEDGER-DERIVED: refilling a size fires a REAL hub→store
// `transfer_out` (reason=CLOTHING_REFILL_REASON) via applyMovement, and the card's
// outstanding = sold − refilled comes straight from /stock_movements (see
// utils/clothingSold). The `clothing_sold_refills` node no longer stores a
// completion timestamp — it holds ONLY "OUT from hub" flags:
//   clothing_sold_refills/{store}/{productId}/{size} = { outHub, at, by }
// An out-flag records that the picked hub didn't have this size. It NEVER clears
// the demand (the size stays outstanding so it can be sourced elsewhere) and never
// touches stock — it's a visible "Out at <hub>" note only.

// Live listener for all out-flags. Shape: { store: { productId: { size: {outHub,at,by} } } }
function useClothingOos() {
  const authReady = useAuthReady();
  const [oos, setOos] = useState({});

  // Same shaping on both paths — see useAllSourceResponses.
  const applyClothingOos = useCallback((data) => {
      const result = {};
      Object.entries(data).forEach(([store, storeNode]) => {
        if (!storeNode || typeof storeNode !== "object") return;
        const byProduct = {};
        Object.entries(storeNode).forEach(([pid, sizesNode]) => {
          if (!sizesNode || typeof sizesNode !== "object") return;
          const bySize = {};
          Object.entries(sizesNode).forEach(([sizeKey, leaf]) => {
            // Stored keys are encoded ("5_5"); decode so lookups by raw size match.
            if (leaf && typeof leaf === "object" && leaf.outHub) bySize[decodeSizeKey(sizeKey)] = leaf;
          });
          if (Object.keys(bySize).length) byProduct[pid] = bySize;
        });
        if (Object.keys(byProduct).length) result[store] = byProduct;
      });
      setOos(result);
  }, []);

  const mirrored = useMirroredPath("clothing_sold_refills", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    applyClothingOos(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value, applyClothingOos]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // One shared listener for the path (utils/sharedLiveRead): the Source
    // screen and the Home badge read the same node, and a tab change no
    // longer opens it again.
    const unsub = subscribeLivePath("clothing_sold_refills", snap => {
      applyClothingOos(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live, applyClothingOos]);

  return oos;
}

// Flag / clear a (store, product, size) as OUT from `hub`.
function saveClothingOut(store, productId, size, hub) {
  const uid = auth.currentUser?.uid || null;
  update(ref(database, `clothing_sold_refills/${store}/${productId}`), {
    // Encoded key (same half-size fix as saveSourceResponse): a "." size here
    // threw synchronously; a "." in clearClothingOut's path silently addressed
    // a child node instead. Reader (useClothingOos) decodes back to raw.
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { outHub: hub || null, at: serverNowIso(), by: uid, device: deviceStamp("clothing-out") }
  }).catch(err => console.warn("saveClothingOut failed:", err));
}
function clearClothingOut(store, productId, size) {
  return remove(ref(database, `clothing_sold_refills/${store}/${productId}/${assertSafeSegment(encodeSizeKey(size), "size key")}`))
    .catch(err => console.warn("clearClothingOut failed:", err));
}

// Fire ONE size's refill as a real hub→store transfer through the single stock
// writer. from = picked source location, to = the sale's store. Negative-guarded
// by applyMovement (returns insufficient_stock rather than driving a cell < 0).
// Returns applyMovement's result: { ok } | { ok:false, reason, available? }.
async function fireClothingRefill({ store, productId, size, qty, from, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from, to: store,
    reason: CLOTHING_REFILL_REASON,
    actorRole: actorRole || null,
    link: { refillId: `clth_${store}_${productId}` },
  });
}

// Reverse ONE size of a just-made refill: a store→hub transfer_out tagged
// CLOTHING_REFILL_UNDO_REASON (netted against the forward refill in tallyRefills).
// `movementId` is keyed to the undo batch so a double-tap can't double-reverse, and
// applyMovement's negative floor still refuses to drive the store cell below zero.
async function reverseClothingRefill({ store, productId, size, qty, hub, batchId, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from: store, to: hub,
    reason: CLOTHING_REFILL_UNDO_REASON,
    actorRole: actorRole || null,
    link: { refillId: `clth_${store}_${productId}` },
    // Encoded — a raw "." in a movementId is an illegal /stock_movements key.
    movementId: `clthundo_${batchId}_${encodeSizeKey(size)}`,
  });
}

// Bounded read of /stock_movements: a ts-windowed query over the last
// CLOTHING_SOLD_BACKLOG_DAYS days — NEVER an unbounded whole-ledger subscription.
// Requires the stock_movements `.indexOn:["ts"]` rule (server-side sort); without
// it Firebase falls back to reading the entire node and sorting client-side.
function useClothingSoldMovements(fromSaDate) {
  const authReady = useAuthReady();
  const [movements, setMovements] = useState([]);
  // Clamp the window start to [today-MAX, today-BACKLOG_DAYS]: never reach past
  // the hard cap, and never read LESS than the default window (daily tabs + the
  // default backlog always need it). Open-ended to now covers today's sales.
  const maxBack = getSAPastDateString(CLOTHING_SOLD_MAX_RANGE_DAYS);
  const dflt    = getSAPastDateString(CLOTHING_SOLD_BACKLOG_DAYS);
  let start = fromSaDate || dflt;
  if (start < maxBack) start = maxBack;   // cap: never before today-90
  if (start > dflt)    start = dflt;      // floor: always cover the default window
  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /stock_movements is 31.8 MB and 90,922 rows. The local copy answers the
  // same ts range through an IndexedDB index on the same field, so the window
  // is identical — and the walk stays an indexed one rather than becoming a
  // scan of every row, which would only move the cost onto the device.
  // useMirrorLeg for the same reason as useInsightsLogRecentDays above: a
  // range reader must not rebuild 90,922 rows to find out the leg moved.
  const { serving: mvServing, version: mvVersion } = useMirrorLeg("movements", authReady);
  const liveMv = !mvServing;

  const shapeMovements = useCallback((data) => {
    const arr = [];
    Object.entries(data || {}).forEach(([mvId, m]) => {
      if (m && typeof m === "object") arr.push({ mvId, ...m });
    });
    return arr;
  }, []);

  useEffect(() => {
    if (liveMv) return undefined;
    let cancelled = false;
    (async () => {
      const { getMirrorDbHandle } = await import("../offline/mirrorDbHandle");
      const { readMovementsFromTs } = await import("../offline/localReads");
      try {
        const data = await readMovementsFromTs(await getMirrorDbHandle(), saStartIso(start));
        if (!cancelled) setMovements(shapeMovements(data));
      } catch (err) {
        console.warn("offline mirror: local /stock_movements range failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [liveMv, mvVersion, start, shapeMovements]);

  useEffect(() => {
    if (!authReady || !liveMv) return undefined;
    const startIso = saStartIso(start);
    const q = query(ref(database, "stock_movements"), orderByChild("ts"), startAt(startIso));
    // The key names the whole query, so Clothing Sold keeps its window across a screen switch.
    const unsub = subscribeLiveQuery(`stock_movements?orderByChild=ts&startAt=${encodeURIComponent(startIso)}`, () => q, snap => {
      setMovements(shapeMovements(snap.val()));
    }, err => console.warn("stock_movements read error:", err));
    return () => unsub();
  }, [authReady, start, liveMv, shapeMovements]);
  return movements;
}

// computeRestockCounts (today's-sales group builder) lives in utils/insights.js
// beside restockCountsFromLog — the two feeds meet at the same
// restock_requests/{date}/{key}/{size} cells, so their sourceGroupKey MUST stay
// identical, and co-location is what enforces that. Groups are keyed by
// productId (name only for pid-less legacy rows): identically-named twin
// products get separate cards, separate response cells and separate movement
// ids. (computeCollectedCounts, the retired order-driven builder this file used
// before Source went sale-driven on 2026-07-30, is deleted rather than left
// dangling — it still carried the name-merge collision bug, and the 07-30
// redesign's own precedent is to delete retired paths so nobody re-wires them.)

// Returns the SA-timezone YYYY-MM-DD date the warehouse marked the order READY.
// Source uses this so its "Today's Request" matches Net Sales exactly:
// both count items that hit READY on a specific day.
// STRICT: returns null if readyAt is missing. NO FALLBACK to collectedAt/updatedAt
// because that lets in orders edited today for unrelated reasons. Legacy orders
// without readyAt simply won't appear in today's Source — which is correct,
// since we can't prove they were marked Ready today.
function orderReadyDate(order) {
  if (!order.readyAt) return null;
  return new Date(new Date(order.readyAt).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Reads the entire restock_log across ALL dates.
// Returns { "YYYY-MM-DD": { pushKey: entry, ... }, ... }
function useRestockLogAll() {
  const authReady = useAuthReady();
  const [log, setLog] = useState({});
  // /restock_log is 8.0 MB read whole.
  const mirrored = useMirroredPath("restock_log", authReady);
  const live = mirrored.verdict === "fallback";
  useEffect(() => {
    if (live || !mirrored.settled) return;
    setLog(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value]);
  useEffect(() => {
    if (!authReady || !live) return undefined;
    const unsub = onValue(ref(database, "restock_log"), snap => {
      setLog(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live]);
  return log;
}

// Section header svg icons
const GroupIcons = {
  Operations: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <rect x="2" y="3" width="9" height="9" rx="1"/><rect x="13" y="3" width="9" height="9" rx="1"/><rect x="2" y="13" width="9" height="9" rx="1"/><rect x="13" y="13" width="9" height="9" rx="1"/>
    </svg>
  ),
  "Insights & Display": (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
    </svg>
  ),
  Administration: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
    </svg>
  ),
};

function RoleCard({ icon, name, desc, badge, onClick, last }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover ? "rgba(255,255,255,.055)" : "rgba(4,5,10,1)",
        padding:"12px 13px",
        display:"flex",
        alignItems:"center",
        gap:"11px",
        cursor:"pointer",
        transition:"all .15s",
        borderBottom: last ? "none" : "1px solid rgba(255,255,255,.04)",
      }}>
      <div style={{ width:52, height:52, borderRadius:14, background:"rgba(8,12,30,.98)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
        {icon}
      </div>
      <div style={{ flex:1 }}>
        <div style={{ fontSize:15, fontWeight:500, color:"rgba(255,255,255,.9)" }}>{name}</div>
        <div style={{ fontSize:11, color:"rgba(255,255,255,.3)", marginTop:1 }}>{desc}</div>
      </div>
      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
        {badge != null && badge !== 0 && (
          <div style={{
            minWidth:28, height:28, padding:"0 8px", boxSizing:"border-box", borderRadius:999,
            display:"flex", alignItems:"center", justifyContent:"center",
            fontSize:11, fontWeight:600, fontVariantNumeric:"tabular-nums",
            background:"rgba(60,110,255,.18)", color:"#6A9FFF",
            boxShadow:"0 0 8px rgba(60,110,255,.3),inset 0 0 6px rgba(60,110,255,.15)",
          }}>{badge}</div>
        )}
        <span style={{ color:"rgba(255,255,255,.18)", fontSize:14 }}>›</span>
      </div>
    </div>
  );
}

function GroupSection({ label, children }) {
  return (
    <div style={{ marginBottom:22 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, padding:"0 2px 8px" }}>
        {GroupIcons[label]}
        <span style={{ fontSize:12, fontWeight:800, color:"#4A7FFF", letterSpacing:"2px", textTransform:"uppercase" }}>{label}</span>
        <div style={{ flex:1, height:1, background:"linear-gradient(90deg,rgba(60,110,255,.3),transparent)", marginLeft:4 }}/>
      </div>
      <div style={{ background:"rgba(6,9,20,1)", border:"1px solid rgba(60,110,255,.18)", borderRadius:16, overflow:"hidden", boxShadow:"0 0 24px rgba(60,110,255,.07),0 2px 12px rgba(0,0,0,.4)" }}>
        {children}
      </div>
    </div>
  );
}

// Desktop home tiles (bento) — the featured HeroTile spends the one moment of
// colour; HomeTile is the standard workspace tile; MiniTile the dense secondary
// row. Mobile keeps the hero image + RoleCard list.
function HeroTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-tile hm-hero" onClick={onClick}>
      <span className="hm-ic">{icon}</span>
      {badge > 0 && <span className="hm-bd">{badge} today</span>}
      <span>
        <span className="hm-nm">{name}</span>
        <span className="hm-ds">{desc}</span>
        <span className="hm-cta">Open workspace →</span>
      </span>
    </button>
  );
}
function HomeTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-tile" onClick={onClick}>
      <span className="hm-ic">{icon}</span>
      {badge > 0 && <span className="hm-bd">{badge}</span>}
      <span className="hm-nm">{name}</span>
      <span className="hm-ds">{desc}</span>
      <span className="hm-ar">→</span>
    </button>
  );
}
function MiniTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-mini" onClick={onClick}>
      <span className="hm-mic">{icon}</span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="hm-mnm">{name}</span>
        <span className="hm-mds">{desc}</span>
      </span>
      {badge > 0 && (
        <span style={{ flexShrink:0, fontSize:12, fontWeight:800, color:"#9DBCFF", background:"rgba(74,127,255,.2)", borderRadius:999, padding:"2px 10px", fontVariantNumeric:"tabular-nums" }}>{badge}</span>
      )}
    </button>
  );
}
const HubCleanup = lazyScreen(() => import("../components/stock/HubCleanup"), "HubCleanup");

// ─── SHOP STOCK (read-only) ───────────────────────────────────────────────────
// Splits the old single shop view into the three physical shops — Marathon PE,
// Trophy, Pine — each reading its OWN /stock/{shopId} location (the sellable
// store locations from the registry: marathon-pe / trophy / marathon-pine). This
// is visibility ONLY: per-size on-hand per shop, no writes, no movement logic,
// and entirely separate from the Central/Pine order-routing toggle (which is
// unchanged). Reads the same /stock cells the Set Qty / Locator / POS use, so the
// numbers can't disagree.
function ShopStockList({ shopId, products, registry }) {
  const cells = useStockCells(shopId);   // /stock/{shopId} → { pid: { size: cell } }
  const rows = useMemo(() => {
    return [...(products || [])]
      .filter(p => p && p.id && p.name && cells?.[p.id])
      .map(p => {
        const bySize = cells[p.id] || {};
        const sizes = Object.keys(bySize)
          .map(sz => ({ sz, qty: typeof bySize[sz]?.qty === "number" ? bySize[sz].qty : 0 }))
          .sort((a, b) => String(a.sz).localeCompare(String(b.sz), undefined, { numeric: true }));
        return { id: p.id, name: p.name, sizes, total: sizes.reduce((s, x) => s + x.qty, 0) };
      })
      .filter(r => r.sizes.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [cells, products]);

  if (!rows.length) {
    return (
      <div style={{ color:"rgba(255,255,255,.4)", fontSize:12.5, textAlign:"center", padding:"16px 8px" }}>
        No stock recorded at {labelFor(shopId, registry)} yet.
      </div>
    );
  }
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
      {rows.map(r => (
        <div key={r.id} style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(60,110,255,.15)", borderRadius:10, padding:"9px 11px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", marginBottom:5 }}>
            <span style={{ color:"#fff", fontSize:13, fontWeight:600 }}>{r.name}</span>
            <span style={{ color:"rgba(255,255,255,.45)", fontSize:11 }}>{r.total} on hand</span>
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {r.sizes.map(({ sz, qty }) => (
              <span key={sz} style={{ fontSize:11, color: qty > 0 ? "#fff" : "rgba(255,255,255,.35)",
                background: qty > 0 ? "rgba(60,110,255,.12)" : "rgba(255,255,255,.03)",
                border:"1px solid rgba(60,110,255,.18)", borderRadius:7, padding:"2px 7px" }}>
                <SizeTag size={sz} item={r} />: {qty}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ShopStockPanel({ products }) {
  const [open, setOpen] = useState(false);
  const registry = useLocations();
  const shops = sellableLocations(registry);   // marathon-pe, trophy, marathon-pine
  const [shopId, setShopId] = useState(() => shops[0]?.id || shopIdsOf()[0]);
  useEffect(() => {
    if (shops.length && !shops.some(s => s.id === shopId)) setShopId(shops[0].id);
  }, [shops, shopId]);

  return (
    <div style={{ padding:"0 14px 8px" }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between",
                 background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12,
                 padding:"10px 14px", color:"#fff", cursor:"pointer", fontSize:12.5, fontWeight:700 }}>
        <span>Shop stock <span style={{ color:"rgba(255,255,255,.4)", fontWeight:500 }}>· view only</span></span>
        <span style={{ color:"#6A9FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s" }}>▸</span>
      </button>
      {open && (
        <div style={{ marginTop:8 }}>
          {/* Three shops — the split of the old single combined view. Each reads
              its own /stock location below. */}
          <div style={{ display:"flex", justifyContent:"center", marginBottom:10 }}>
            <div style={{ display:"flex", background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:3, gap:2 }}>
              {shops.map(s => {
                const on = shopId === s.id;
                return (
                  <button key={s.id} onClick={() => setShopId(s.id)}
                    style={{ padding:"6px 16px", borderRadius:9, border:"none", cursor:"pointer", fontSize:11.5, fontWeight:700,
                             background: on ? "var(--sky-fill)" : "transparent",
                             color: on ? "#fff" : "rgba(255,255,255,.5)" }}>
                    {labelFor(s.id, registry)}
                  </button>
                );
              })}
            </div>
          </div>
          <ShopStockList shopId={shopId} products={products} registry={registry} />
        </div>
      )}
    </div>
  );
}

// ─── WAREHOUSE VIEW ───────────────────────────────────────────────────────────
// ─── THE TOMORROW ACTION, DATA-DRIVEN (2026-08-25; Hub 2 joined 2026-09-05) ──
// One button per warehouse row where "Schedule for Tomorrow" used to be. The
// label comes from a one-time single-cell read of Central's availability for
// this order's product+size (via tomorrowGate.js — never a subtree read, cost
// note there): Central holds some → the Tomorrow promise is offered; Central
// holds none → the row offers "Out of stock" instead, and taking it sends the
// out-of-stock outcome automatically (the existing updateStatus path — OOS
// WhatsApp, insight row, hold-release — nothing new; the same call the
// "Mark as Out of Stock" button next to it makes, so the approved
// notification templates are reused untouched, at Hub 2 exactly as at Hub 1).
//
// THE TAP RE-CHECKS the same cell FRESH, so a screen left open cannot send a
// promise that has expired: an expired Tomorrow converts SILENTLY to
// out-of-stock, and a stale "Out of stock" whose stock reappeared converts to
// the Tomorrow promise — one action, outcome decided by the data at the tap.
// An unresolvable row (no productId/size, unreadable cell) keeps today's
// Tomorrow behaviour — fail-open, because a false OOS wrongly messages the
// customer while a false Tomorrow merely keeps the human's own promise.
function TomorrowActionButton({ order, product, onOutcome, hideWhenOOS = false }) {
  // sentSize is what physically left when a substitute was sent; the promise
  // (and the refill request updateStatus raises) draws on the same cell.
  const gateSize = order.sentSize ?? order.size ?? null;
  // CENTRAL-FED ROWS ONLY — hub1 (2026-08-25) and hub2 (2026-09-05). The
  // warehouse queue is hub-switched and this card is shared; hub3/hubC
  // replenish from hub stock Central may never carry, so a missing Central
  // cell there would read as a false "Out of stock". Hub 2 is not in that
  // class: it is a Central-fed hub, the same replenishment Hub 1 draws on, so
  // the same question ("does Central hold this?") is the right one to ask
  // before promising a Hub 2 customer a pair tomorrow.
  //
  // The hub rule matches the app's orderInHub verbatim: hub3/hubC live in
  // placedAtHub, hub1/hub2 in `hub` (defaulted hub1). Hub 1's answer is
  // unchanged, character for character — hub2 is added as a disjunct and
  // nothing else moved. Pinned by hubIsolation.test.js.
  // centralFedRow lives in tomorrowGate.js beside the read it guards, so this
  // row rule is testable on its own (hubIsolation.test.js).
  // `product` is the catalogue record for this row, from the map WarehouseView
  // already builds — no read. Absent (an order for a deleted/unknown product)
  // means the hub2 arm cannot tell footwear from perfume, so it does not probe.
  //
  // A RAW LOOKUP, NOT resolveProductById — deliberately, and the two reviewers
  // split on it. Following the merge pointer would classify the row correctly,
  // but the PROBE still reads order.productId's own Central cell, and a merged
  // loser's cell is empty by definition (its stock moved to the survivor). So
  // resolving the merge would turn a silently-unprobed row into a confident
  // false "Out of stock" — the one answer this feature must never invent. Not
  // probing is the safe direction: it keeps the promise a human just made.
  const gatedRow = centralFedRow(order, product);
  const [avail, setAvail] = useState(undefined);   // undefined=probing, null=unknown
  const [busy, setBusy]   = useState(false);
  const busyRef = useRef(false);                   // state lags a frame; the ref doesn't
  useEffect(() => {
    if (!gatedRow) return undefined;
    let on = true;
    setAvail(undefined);   // a reused instance must not wear its neighbour's label
    fetchCentralAvailability(order.productId, gateSize).then((a) => {
      // Never let the mount probe overwrite a fresher tap-time answer.
      if (on && !busyRef.current) setAvail(a);
    });
    return () => { on = false; };
  }, [order.productId, gateSize, gatedRow]);   // gatedRow already folds in the product
  const offersOOS = gatedRow && avail !== undefined && avail !== null && avail <= 0;
  const tap = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (!gatedRow) { await onOutcome("tomorrow"); return; }   // hub3/hubC: yesterday's behaviour, verbatim
      const fresh = await fetchCentralAvailability(order.productId, gateSize, { fresh: true });
      setAvail(fresh);
      await onOutcome(tomorrowTapOutcome(fresh));
    } catch (err) {
      console.warn(`Tomorrow action failed for #${order.id}:`, err?.message || err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // The card's own "Out of stock" button is the one reject button (Junid 26 Nov 2026).
  if (hideWhenOOS && offersOOS && !busy) return null;
  return (
    <button onClick={tap} disabled={busy}
            title={offersOOS ? "Central has none of this size — this will mark the order out of stock" : undefined}
            style={offersOOS
              ? { padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: busy ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B", opacity: busy ? .6 : 1 }
              : { padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: busy ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.2)", color:"#4A7FFF", opacity: busy ? .6 : 1 }}>
      {offersOOS ? (
        <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      )}
      {offersOOS ? "Out of stock" : "Schedule for Tomorrow"}
    </button>
  );
}

// ─── TV DISPLAY VIEW ──────────────────────────────────────────────────────────
// Customer-centric layout for a 1920×1080 TV. The single thing a waiting
// customer cares about is "is my order ready to collect?" — so READY gets a
// hero card occupying ~60% of the screen with very large numbers, while the
// other three statuses share a 3-up row of compact cards below.
//
// Layout (top → bottom, all flex with min-height:0 plumbing so nothing
// overflows 100vh):
//   - Header (70px): Marathon wordmark + shoe icon, time + date
//   - Hero READY card (flex 1.6) with checkmark icon, "Ready to Collect"
//     title, total count, and a number area whose layout adapts to count:
//        0       → "No orders ready right now"
//        1 or 2  → giant centered numbers (~180px)
//        3–8     → 8-column 1-row grid (larger numbers)
//        9–36    → 12-column grid with rows depending on count
//        > 36    → paginated 36 at a time, calm fade between pages
//   - Three-up secondary row (flex 1): Incoming, Out of Stock, Coming
//     Tomorrow each in a small card with icon + title + total + 6-column
//     number grid (paginated at 18 per page).
//
// Pagination: each section rotates pages every TV_PAGE_ROTATE_MS with a
// TV_PAGE_FADE_MS opacity fade. Sections cycle independently from a shared
// pageTick.
//
// Side effects: only IN-STOCK READY orders past TV_EXPIRY_MS are auto-moved to
// COLLECTED (with restock log). OUT-OF-STOCK orders are NEVER auto-collected and
// write no restock (we only restock what we have) — they stay OOS as kept demand
// and are merely display-hidden from the customer screen past TV_EXPIRY_MS, like
// Coming Tomorrow rows past TV_COMING_TOMORROW_VISIBLE_MS (no RTDB mutation).
// Ref-Sets dedupe across multiple TV screens and prune entries on daily reset.
const TV_HERO_PAGE_SIZE             = 36;
const TV_SECONDARY_PAGE_SIZE        = 18;
const TV_PAGE_ROTATE_MS             = 120 * 1000;
const TV_PAGE_FADE_MS               = 250;
const TV_COMING_TOMORROW_VISIBLE_MS = 10 * 60 * 1000;
const TV_COLORS = {
  incoming:       "#6FA8FF",
  ready:          "#4ADE80",
  outOfStock:     "#F87171",
  comingTomorrow: "#FBBF24",
};
const TV_DAY_NAMES   = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const TV_MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function DisplayView({ orders }) {
  // 1s tick — keeps the clock fresh and re-evaluates derived filters
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Page-rotation tick — each paginated section computes its page from this
  const [pageTick, setPageTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPageTick(n => n + 1), TV_PAGE_ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  // Customer-facing TV clock — server-anchored so a TV with a wrong clock can't
  // display the wrong date/time to the shop floor.
  const now     = new Date(serverNowMs());
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const dateStr = `${TV_DAY_NAMES[now.getDay()]} ${now.getDate()} ${TV_MONTH_NAMES[now.getMonth()]}`;

  // Background sweep. IN-STOCK READY past 8 min → auto-collect + restock (the real
  // "order done" event — mutates RTDB). OUT-OF-STOCK is EXCLUDED from auto-collect:
  // we only restock what we HAVE, so an OOS order gets no restock and is never
  // collected — it stays OOS (unfulfilled-demand data, already logged to insights_log
  // at mark-OOS time) and remains in the warehouse OOS tab. OOS + Coming Tomorrow are
  // only DISPLAY-hidden from the customer TV after their windows (no RTDB write).
  // Ref-Sets dedupe across multiple TV screens; stale entries pruned on daily reset.
  const expiredRef           = useRef(new Set());  // READY orders already auto-collected
  const hiddenOos            = useRef(new Set());  // OOS hidden from the TV (display-only)
  const hiddenComingTomorrow = useRef(new Set());
  useEffect(() => {
    const check = () => {
      const nowMs = serverNowMs();
      const liveIds = new Set(orders.map(o => o.id));
      // Prune refs of orders no longer present (daily counter reset, etc.)
      for (const id of expiredRef.current)           if (!liveIds.has(id)) expiredRef.current.delete(id);
      for (const id of hiddenOos.current)            if (!liveIds.has(id)) hiddenOos.current.delete(id);
      for (const id of hiddenComingTomorrow.current) if (!liveIds.has(id)) hiddenComingTomorrow.current.delete(id);

      orders.forEach(o => {
        // NOTE: DisplayView is LEGACY/unused — the DISPLAY role renders
        // <TvWithAutoCollect> (above), not this. Auto-collect was removed here too
        // so this dead path can never flip READY→COLLECTED if it's ever re-mounted.
        // Collection is confirmed only by a real POS sale; the timer is display-only.
        if (o.status === STATUS.READY && !expiredRef.current.has(o.id)) {
          const ts = o.readyAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            expiredRef.current.add(o.id);   // display-only marker; no RTDB write
          }
        }
        // OUT-OF-STOCK → display-only hide from the customer TV (NO RTDB write; the
        // order stays OOS as kept demand). Same expiry window as Ready.
        if (o.status === STATUS.OUT_OF_STOCK && !hiddenOos.current.has(o.id)) {
          const ts = o.outOfStockAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenOos.current.add(o.id);
          }
        }
        // Coming Tomorrow → display-only hide
        if (o.status === STATUS.COMING_TOMORROW && !hiddenComingTomorrow.current.has(o.id)) {
          const ts = o.comingTomorrowAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_COMING_TOMORROW_VISIBLE_MS) {
            hiddenComingTomorrow.current.add(o.id);
          }
        }
      });
    };
    check();
    const id = setInterval(check, TV_EXPIRY_CHECK_MS);
    return () => clearInterval(id);
  }, [orders]);

  const incoming       = orders.filter(o => o.status === STATUS.INCOMING);
  const ready          = orders.filter(o => o.status === STATUS.READY);
  const outOfStock     = orders.filter(o => o.status === STATUS.OUT_OF_STOCK && !hiddenOos.current.has(o.id));
  const comingTomorrow = orders.filter(o =>
    o.status === STATUS.COMING_TOMORROW && !hiddenComingTomorrow.current.has(o.id)
  );

  return (
    <div style={{
      height:"100vh", width:"100vw",
      background:"#0B0F1A", color:"#fff", fontFamily:FONT,
      padding:"24px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
    }}>
      <style>{`@keyframes tvFade { from { opacity: 0 } to { opacity: 1 } }`}</style>

      {/* HEADER */}
      <div style={{ height:"70px", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:"14px" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 17h13a4 4 0 003-1.4l3-3.4a2 2 0 00-1.5-3.3l-5.4-.1a2 2 0 01-1.5-.7l-1.7-2A3 3 0 008.4 5H4a2 2 0 00-2 2v10z"/>
            <line x1="2" y1="14" x2="20" y2="14"/>
          </svg>
          <span style={{ fontSize:"40px", fontWeight:700, color:"#fff", lineHeight:1 }}>Marathon</span>
        </div>
        <div style={{ textAlign:"right" }}>
          <div style={{ fontSize:"44px", fontWeight:700, color:"#fff", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{timeStr}</div>
          <div style={{ fontSize:"18px", fontWeight:400, color:"#9CA3AF", marginTop:"6px" }}>{dateStr}</div>
        </div>
      </div>

      {/* HERO READY — ~60% of remaining height */}
      <div style={{ flex:"1.6 1 0", minHeight:0, marginTop:"16px" }}>
        <HeroReadyCard orders={ready} pageTick={pageTick} />
      </div>

      {/* SECONDARY ROW — three compact cards sharing ~40% */}
      <div style={{ flex:"1 1 0", minHeight:0, marginTop:"16px", display:"flex", gap:"16px" }}>
        <SecondaryCard label="Incoming"        color={TV_COLORS.incoming}       orders={incoming}       Icon={IconShoppingBag} pageTick={pageTick} />
        <SecondaryCard label="Out of Stock"    color={TV_COLORS.outOfStock}     orders={outOfStock}     Icon={IconX}           pageTick={pageTick} />
        <SecondaryCard label="Coming Tomorrow" color={TV_COLORS.comingTomorrow} orders={comingTomorrow} Icon={IconClock}       pageTick={pageTick} />
      </div>
    </div>
  );
}

// ─── HERO READY CARD ─────────────────────────────────────────────────────────
// The dominant focal point. Title row at top; below it, a number area that
// switches layout by count to keep digits as large as possible:
//   0       → "no orders ready" muted text
//   1 or 2  → giant centered numbers (~180px)
//   3–8     → 8-column 1-row grid (very large numbers)
//   9–36    → 12-column grid (rows scale with count)
//   > 36    → paginated 36 at a time
function HeroReadyCard({ orders, pageTick }) {
  const color    = TV_COLORS.ready;
  const total    = orders.length;
  const numPages = Math.max(1, Math.ceil(total / TV_HERO_PAGE_SIZE));
  const page     = numPages === 1 ? 0 : pageTick % numPages;
  const visible  = orders.slice(page * TV_HERO_PAGE_SIZE, (page + 1) * TV_HERO_PAGE_SIZE);
  const count    = visible.length;
  // For 3–8 use a tighter 8-col grid so each number stays huge.
  const cols     = count <= 8 ? Math.min(8, count) : 12;

  const gridRef = useRef(null);
  const [cellFontSize, setCellFontSize] = useState(60);
  useEffect(() => {
    if (count <= 2) return;
    const el = gridRef.current;
    if (!el) return;
    const compute = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const gap  = 16;
      const rows = Math.max(1, Math.ceil(count / cols));
      const cellW = (w - (cols - 1) * gap) / cols;
      const cellH = rows === 1 ? h : (h - (rows - 1) * gap) / rows;
      const size  = Math.max(20, Math.min(220, Math.round(Math.min(cellW * 0.5, cellH * 0.85))));
      setCellFontSize(size);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count, cols]);

  return (
    <div style={{
      width:"100%", height:"100%",
      background:"#141A2A", borderRadius:"24px",
      padding:"32px 40px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
      position:"relative",
    }}>
      {/* Title bar */}
      <div style={{ flexShrink:0, display:"flex", alignItems:"center", gap:"16px", marginBottom:"16px" }}>
        <div style={{ color, display:"flex" }}>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <div style={{ fontSize:"34px", fontWeight:700, color, lineHeight:1 }}>Ready to Collect</div>
        <div style={{ marginLeft:"auto", display:"flex", alignItems:"baseline", gap:"10px" }}>
          <div style={{ fontSize:"14px", color:"#9CA3AF", textTransform:"uppercase", letterSpacing:"0.1em", fontWeight:600 }}>Total</div>
          <div style={{ fontSize:"44px", fontWeight:800, color, lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{total}</div>
        </div>
        {numPages > 1 && (
          <div style={{ fontSize:"14px", color:"rgba(255,255,255,.4)", fontVariantNumeric:"tabular-nums", marginLeft:"12px" }}>
            {page + 1}/{numPages}
          </div>
        )}
      </div>

      {/* Number area */}
      <div style={{ flex:"1 1 0", minHeight:0 }}>
        {count === 0 ? (
          <div style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center",
            color:"rgba(255,255,255,.22)", fontSize:"28px", fontWeight:400,
          }}>
            No orders ready right now
          </div>
        ) : count <= 2 ? (
          <div key={page} style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center", gap:"80px",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                fontSize:"180px", fontWeight:800, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums",
              }}>{o.id}</div>
            ))}
          </div>
        ) : (
          <div key={page} ref={gridRef} style={{
            width:"100%", height:"100%",
            display:"grid",
            gridTemplateColumns:`repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows:"minmax(0, 1fr)",
            gap:"16px", overflow:"hidden",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                minWidth:0, minHeight:0,
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:`${cellFontSize}px`, fontWeight:800, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums", overflow:"hidden",
              }}>{o.id}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── SECONDARY STATUS CARD ───────────────────────────────────────────────────
// Compact card for Incoming / Out of Stock / Coming Tomorrow. Title bar with
// icon + label + total, then a 6-column number grid below. Pages at 18.
function SecondaryCard({ label, color, orders, Icon, pageTick }) {
  const total    = orders.length;
  const numPages = Math.max(1, Math.ceil(total / TV_SECONDARY_PAGE_SIZE));
  const page     = numPages === 1 ? 0 : pageTick % numPages;
  const visible  = orders.slice(page * TV_SECONDARY_PAGE_SIZE, (page + 1) * TV_SECONDARY_PAGE_SIZE);
  const count    = visible.length;

  const gridRef = useRef(null);
  const [cellFontSize, setCellFontSize] = useState(28);
  useEffect(() => {
    if (count === 0) return;
    const el = gridRef.current;
    if (!el) return;
    const compute = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const cols = 6, gap = 10;
      const rows = Math.max(1, Math.ceil(count / cols));
      const cellW = (w - (cols - 1) * gap) / cols;
      const cellH = rows === 1 ? h : (h - (rows - 1) * gap) / rows;
      const size  = Math.max(14, Math.min(96, Math.round(Math.min(cellW * 0.45, cellH * 0.8))));
      setCellFontSize(size);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count]);

  return (
    <div style={{
      flex:"1 1 0", minWidth:0,
      background:"#141A2A", borderRadius:"24px",
      padding:"22px 26px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
      position:"relative",
    }}>
      {/* Title row */}
      <div style={{ flexShrink:0, display:"flex", alignItems:"center", gap:"12px", marginBottom:"14px" }}>
        <div style={{ color, display:"flex" }}>
          <Icon size={28} strokeWidth={2.6} />
        </div>
        <div style={{ fontSize:"22px", fontWeight:600, color, lineHeight:1 }}>{label}</div>
        <div style={{ marginLeft:"auto", fontSize:"32px", fontWeight:800, color, lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{total}</div>
      </div>

      {/* Number grid */}
      <div style={{ flex:"1 1 0", minHeight:0 }}>
        {count === 0 ? (
          <div style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center",
            color:"rgba(255,255,255,.2)", fontSize:"15px", fontWeight:400, fontStyle:"italic",
          }}>
            none
          </div>
        ) : (
          <div key={page} ref={gridRef} style={{
            width:"100%", height:"100%",
            display:"grid",
            gridTemplateColumns:"repeat(6, minmax(0, 1fr))",
            gridAutoRows:"minmax(0, 1fr)",
            gap:"10px", overflow:"hidden",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                minWidth:0, minHeight:0,
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:`${cellFontSize}px`, fontWeight:700, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums", overflow:"hidden",
              }}>{o.id}</div>
            ))}
          </div>
        )}
      </div>

      {/* Page indicator */}
      {numPages > 1 && (
        <div style={{
          position:"absolute", bottom:"10px", right:"18px",
          fontSize:"11px", color:"rgba(255,255,255,.3)",
          fontVariantNumeric:"tabular-nums", letterSpacing:"0.04em",
        }}>
          {page + 1}/{numPages}
        </div>
      )}
    </div>
  );
}

// ── TV display icons. Configurable size + strokeWidth; inherit accent via
//    currentColor on the parent. Used by both the hero (inline 40px check)
//    and the secondary cards (28px stroke 2.6) ──────────────────────────────
function IconShoppingBag({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/>
    <line x1="3" y1="6" x2="21" y2="6"/>
    <path d="M16 10a4 4 0 01-8 0"/>
  </svg>;
}
function IconCheck({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>;
}
function IconX({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/>
    <line x1="6" y1="6" x2="18" y2="18"/>
  </svg>;
}
function IconClock({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/>
    <polyline points="12 6 12 12 16 14"/>
  </svg>;
}

// ─── SOURCE VIEW + COMPONENTS ────────────────────────────────────────────────
//
// HUB-SCOPED SOURCE FLOW
// ----------------------
// SourceView owns the active hub (hub1/hub2). It pre-filters orders by hub
// before computing rawCounts, so each tab component renders only its hub's
// items and never sees the other hub's data. React keys include the hub
// prefix to keep DOM nodes from colliding even when SourceView re-renders
// at a moment React reconciles tabs in the wrong order.
//
// "Available" and "Out of Stock" responses live at:
//   restock_requests/{date}/{productKey}/{size} = { response, respondedOn }
// productKey is the sourceGroupKey (utils/insights): the PRODUCT ID, with the
// sanitized name only for pid-less legacy rows — identically-named twin
// products no longer share one cell. Cells written before the pid-key cutover
// used the name key, so every response/progress read below checks the new key
// FIRST and falls back to the group's nameKey; the fallback goes quiet on its
// own once the HISTORY_RETENTION_DAYS window is past-cutover only.
// Today's active list filters responded cells OUT. The Completed toggle reveals
// them with green/red indicators and an Undo button (clearSourceResponse).

// Inline pill toggle used by Today / On Hold to reveal completed items.
function CompletedTogglePill({ on, count, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        display:"flex", alignItems:"center", gap:6,
        padding:"7px 11px",
        borderRadius:999,
        border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
        background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)",
        color: on ? BLUE_L : "rgba(255,255,255,.55)",
        fontWeight:600, fontSize:12, cursor:"pointer",
        marginBottom:12,
      }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {on
          ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>
          : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>}
      </svg>
      {on ? "Hide" : "Show"} Completed ({count})
    </button>
  );
}

// ─── CLOTHING-SOLD REFILL TAB ─────────────────────────────────────────────────
// One card per (store, product) with a per-size qty breakdown — NOT one per
// (sale,size) cell (which fragmented a popular item into dozens of ×1 cards). The
// data is /stock_movements-native; the action is a single "Refilled" confirm.

// Canonical section order — Clothing subcategories first (catalogue order), then
// any others (e.g. mis-tagged accessories) alphabetically after.
const CLOTHING_SECTION_ORDER = CATEGORY_TREE.Clothing || [];

// Buckets refill cards under collapsible category/subcategory headers (T-Shirts,
// Jackets, Tracksuits…) so the crew scans by section. Same collapsible furniture
// as DayCollapsible; open state persists in sessionStorage. Defaults all open.
// Flat, type-ordered worklist: products are grouped by clothing type (T-Shirts,
// Hoodies, …) in CLOTHING_SECTION_ORDER and listed one after another under a
// lightweight, ALWAYS-VISIBLE header — no collapsing. Same-type products follow
// each other so the refill crew reads straight down the rail.
function ClothingSoldSections({ items, sectionOf, renderItem, emptyMessage }) {
  const buckets = new Map();
  (items || []).forEach(item => {
    const label = sectionOf(item);
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label).push(item);
  });

  const orderIdx = (label) => {
    const i = CLOTHING_SECTION_ORDER.indexOf(label);
    return i >= 0 ? i : CLOTHING_SECTION_ORDER.length + 1;
  };
  const sections = Array.from(buckets.entries())
    .sort((a, b) => orderIdx(a[0]) - orderIdx(b[0]) || a[0].localeCompare(b[0]));

  if (!sections.length) {
    return <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:"0.95rem" }}><EmptyListText>{emptyMessage || "Nothing to show."}</EmptyListText></div>;
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:20 }}>
      {sections.map(([label, list]) => {
        const units = list.reduce((n, g) => n + (g.total || 0), 0);
        return (
          <div key={label}>
            {/* Non-collapsible type header — a labelled divider, always open. */}
            <div style={{ display:"flex", alignItems:"center", gap:8, margin:"0 2px 10px" }}>
              <div style={{ fontSize:11, fontWeight:800, color:"#4A7FFF", letterSpacing:"1px", textTransform:"uppercase" }}>{label}</div>
              <div style={{ background:"rgba(60,110,255,.12)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.3)", borderRadius:999, padding:"1px 8px", fontSize:10, fontWeight:700 }}>
                {list.length}{units !== list.length ? ` · ${units}u` : ""}
              </div>
              <div style={{ height:1, flex:1, background:"rgba(60,110,255,.12)" }} />
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {list.map((item, i) => <div key={item.key || i}>{renderItem(item)}</div>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Product refill card. Pending → big "Refilled" button; done → Refilled tag + Undo.
// `group` is a clothingSoldGroups() row: { productName, photo, sizes:[{size,qty}],
// total, store, ts, ... }. `showStore` adds the store label (used in Backlog,
// where stores are merged; redundant in a single-store daily tab).
// Which SA-day(s) a daily-tab card covers. A card sums a (store, product) across
// the today+yesterday window, so it can span both days — label the actual span
// ("Today", "Yesterday", or "Yesterday → Today") instead of an ambiguous "20h ago".
// `fresh` (has a sale today) drives the accent so leftover-only cards read amber.
function clothingSoldDayLabel(group) {
  const today = getSAPastDateString(0);
  const yest  = getSAPastDateString(1);
  const name  = (d) => (d === today ? "Today" : d === yest ? "Yesterday" : d);
  const late  = saDateOf(group.ts);
  const early = saDateOf(group.earliestTs || group.ts);
  const label = early === late ? name(late) : `${name(early)} → ${name(late)}`;
  return { label, fresh: late === today };
}

// The inline refill sheet: the SOURCE is the tab-wide picked hub (fromLoc). For
// each outstanding size, set the qty to move (default = min(outstanding, available
// at the hub), capped at available so nothing goes negative), confirm → one tagged
// hub→store transfer per size via applyMovement. A per-size "Out" flags a size the
// hub is short on (it stays outstanding). The card updates itself from the ledger.
function ClothingRefillSheet({ group, fromLoc, fromLabel, availAt, storeQtyAt, actorRole, onMarkOut, onRefilled, onClose }) {
  const outSizes = group.sizes.filter(s => s.outstanding > 0);
  const [qtys, setQtys] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  // Seed per-size defaults from the picked hub's availability.
  useEffect(() => {
    const next = {};
    outSizes.forEach(s => { next[s.size] = Math.min(s.outstanding, availAt(s.size)); });
    setQtys(next);
    setMsg(null);
  }, [fromLoc]); // eslint-disable-line react-hooks/exhaustive-deps

  const setQ = (size, v, max) => setQtys(q => ({ ...q, [size]: Math.max(0, Math.min(max, Math.floor(Number(v) || 0))) }));
  const movingTotal = outSizes.reduce((n, s) => n + (qtys[s.size] || 0), 0);

  const confirm = async () => {
    if (busy || !fromLoc) return;
    setBusy(true); setMsg(null);
    let ok = 0; const fails = []; const moved = [];
    for (const s of outSizes) {
      const qty = qtys[s.size] || 0;
      if (qty <= 0) continue;
      const before = storeQtyAt(s.size);  // store qty pre-move → expected qty after
      const res = await fireClothingRefill({ store: group.store, productId: group.productId, size: s.size, qty, from: fromLoc, actorRole });
      if (res && res.ok) {
        ok++; moved.push({ size: s.size, qty, expect: before + qty });
        // Zero a moved size immediately: fireClothingRefill isn't idempotent, so if
        // the sheet stays open on a partial failure, a second Confirm must only send
        // the legs that still haven't moved — never re-send this one.
        setQtys(prev => ({ ...prev, [s.size]: 0 }));
      }
      else fails.push(`${s.size}: ${res && res.reason === "insufficient_stock" ? `only ${res.available} at source` : (res && res.reason) || "failed"}`);
    }
    setBusy(false);
    if (ok > 0 && onRefilled) onRefilled({ store: group.store, productId: group.productId, productName: group.productName, from: fromLoc, lines: moved });
    if (!fails.length && ok > 0) onClose();       // live ledger recomputes the card
    else if (!ok && !fails.length) setMsg("Enter a quantity for at least one size.");
    else setMsg(`${ok} moved · ${fails.length} failed — ${fails.join("; ")}`);
  };

  return (
    <div style={{ marginTop:10, background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:12 }}>
      <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:".6px", marginBottom:8 }}>PULL FROM <span style={{ color:BLUE_L }}>{fromLabel}</span></div>
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {outSizes.map(s => {
          const avail = availAt(s.size);
          const q = qtys[s.size] || 0;
          return (
            <div key={s.size} style={{ display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ minWidth:56 }}><span style={{ fontSize:13, fontWeight:700, color:"#fff" }}>Size <SizeTag size={s.size} item={group} /></span></div>
              <div style={{ fontSize:11, color: avail > 0 ? "rgba(255,255,255,.45)" : "#F5A623", flex:1 }}>
                need {s.outstanding}{s.refilled > 0 ? ` · ${s.refilled} done` : ""} · {avail} at {fromLabel}
              </div>
              {avail > 0 ? (
                <div style={{ display:"flex", alignItems:"center", gap:0, border:"1px solid rgba(60,110,255,.3)", borderRadius:8, overflow:"hidden" }}>
                  <button onClick={() => setQ(s.size, q - 1, avail)} disabled={q <= 0} style={{ width:28, height:30, border:"none", background:"rgba(255,255,255,.04)", color:"#fff", cursor: q<=0?"default":"pointer", fontSize:16 }}>−</button>
                  <input value={q} onChange={e => setQ(s.size, e.target.value, avail)} inputMode="numeric"
                         style={{ width:34, height:30, textAlign:"center", border:"none", background:"rgba(0,0,0,.3)", color: q>avail?"#F87171":"#fff", fontSize:13, fontWeight:700, outline:"none" }} />
                  <button onClick={() => setQ(s.size, q + 1, avail)} disabled={q >= avail} style={{ width:28, height:30, border:"none", background:"rgba(255,255,255,.04)", color:"#fff", cursor: q>=avail?"default":"pointer", fontSize:16 }}>+</button>
                </div>
              ) : (
                <button onClick={() => onMarkOut(group.store, group.productId, s.size)}
                        title={`${fromLabel} has none — flag this size out at ${fromLabel}`}
                        style={{ padding:"6px 11px", borderRadius:8, border:"1px solid rgba(245,166,35,.45)", background:"rgba(245,166,35,.1)", color:"#F5A623", fontWeight:700, fontSize:11, cursor:"pointer" }}>
                  Out here
                </button>
              )}
            </div>
          );
        })}
      </div>
      {msg && <div style={{ marginTop:10, fontSize:11, color:"#F59E0B", fontWeight:600 }}>{msg}</div>}
      <div style={{ display:"flex", gap:8, marginTop:12 }}>
        <button onClick={onClose} style={{ padding:"9px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:12, cursor:"pointer" }}>Cancel</button>
        <button onClick={confirm} disabled={busy || movingTotal <= 0}
                style={{ flex:1, padding:"9px 12px", borderRadius:10, border:"1px solid rgba(74,222,128,.5)", background: movingTotal>0?"rgba(74,222,128,.15)":"rgba(255,255,255,.03)", color: movingTotal>0?"#4ADE80":"rgba(255,255,255,.35)", fontWeight:700, fontSize:13, cursor: (busy||movingTotal<=0)?"default":"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          {busy ? "Transferring…" : `Transfer ${movingTotal} → ${SHOP_LABELS[group.store] || group.store}`}
        </button>
      </div>
    </div>
  );
}

// Product refill card. Shows per-size OUTSTANDING (sold − refilled) and a Refill
// button that opens the transfer sheet, sourced from the tab-wide picked hub.
// Sizes the hub is short on can be flagged "Out at <hub>" (stays outstanding).
// Done (every size fully refilled) shows a cleared state. `canTransfer` gates the
// transfer UI on a stock-capable role; `refillFrom` must be picked to transfer.
function ClothingSoldCard({ group, showStore, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled }) {
  const [openSheet, setOpenSheet] = useState(false);
  const done = group.done;
  const accent = done ? "rgba(74,222,128,.5)" : "rgba(60,110,255,.6)";
  const hasPhotos = onViewPhoto && Array.isArray(group.photos) && group.photos.length > 0;
  // Availability of THIS product at the tab-wide picked hub, per size.
  const hubCells = (refillFrom && allCells && allCells[refillFrom] && allCells[refillFrom][group.productId]) || {};
  const availAt = (size) => Number(hubCells[size] && hubCells[size].qty) || 0;
  // Current on-hand at the STORE — the baseline for the 60s undo's intact-check.
  const storeCells = (allCells && allCells[group.store] && allCells[group.store][group.productId]) || {};
  const storeQtyAt = (size) => Number(storeCells[size] && storeCells[size].qty) || 0;
  const hubLabel = refillFrom ? labelFor(refillFrom, registry) : null;

  return (
    <div style={{
      background:CARD, border:`1px solid ${accent}`,
      borderLeft: done ? `3px solid ${accent}` : `1px solid ${accent}`,
      borderRadius:14, padding:14,
      opacity: done ? 0.9 : 1,
      boxShadow: done ? "none" : "0 0 10px rgba(60,110,255,.15)",
    }}>
      <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:10 }}>
        <div onClick={hasPhotos ? () => onViewPhoto(group.photos) : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:10 }}>
          <ProductPhoto productId={group.productId} url={group.photoUrl} photo={group.photo} size={48} radius={10}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-3, bottom:-3, width:16, height:16, borderRadius:"50%", background:"rgba(4,5,10,.95)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/></svg>
            </div>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>{group.productName}</div>
          <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:3, color:"rgba(255,255,255,.45)", fontSize:11 }}>
            {showStore && <><span style={{ color:BLUE_L, fontWeight:600 }}>{SHOP_LABELS[group.store] || group.store}</span><span style={{ opacity:.4 }}>·</span></>}
            {showStore ? (
              <span>{relativeTimeFromIso(group.ts)}</span>
            ) : (() => {
              // Daily tabs merge today+yesterday — mark the day(s) explicitly.
              const { label, fresh } = clothingSoldDayLabel(group);
              return (
                <span style={{
                  display:"inline-flex", alignItems:"center", padding:"1px 8px", borderRadius:999,
                  fontSize:10, fontWeight:700, letterSpacing:".3px", textTransform:"uppercase",
                  color: fresh ? "#4A7FFF" : "#F5A623",
                  background: fresh ? "rgba(60,110,255,.12)" : "rgba(245,166,35,.1)",
                  border: `1px solid ${fresh ? "rgba(60,110,255,.4)" : "rgba(245,166,35,.4)"}`,
                }}>{label}</span>
              );
            })()}
          </div>
        </div>
        <div style={{ textAlign:"center", flexShrink:0 }}>
          <div style={{ fontWeight:800, fontSize:22, color: done ? "#4ADE80" : "#4A7FFF", lineHeight:1 }}>{done ? "✓" : group.total}</div>
          <div style={{ fontSize:9, color:"rgba(255,255,255,.4)", fontWeight:700, letterSpacing:".5px" }}>{done ? "DONE" : "TO REFILL"}</div>
        </div>
      </div>

      {/* Per-size rows: outstanding, refill progress, out-flag. */}
      <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: done ? 0 : 10 }}>
        {group.sizes.map(s => {
          const zero = s.outstanding === 0;
          const border = s.outHub ? "rgba(245,166,35,.4)" : zero ? "rgba(74,222,128,.4)" : "rgba(60,110,255,.25)";
          const bg = s.outHub ? "rgba(245,166,35,.08)" : zero ? "rgba(74,222,128,.08)" : "rgba(60,110,255,.1)";
          return (
            <div key={s.size} title={`sold ${s.sold} · refilled ${s.refilled}${s.outHub ? ` · out at ${labelFor(s.outHub, registry)}` : ""}${refillFrom ? ` · ${availAt(s.size)} at ${hubLabel}` : ""}`}
                 style={{ display:"inline-flex", alignItems:"center", gap:5, background:bg, border:`1px solid ${border}`, borderRadius:8, padding:"4px 8px", opacity: zero ? 0.75 : 1 }}>
              <span style={{ fontSize:12, fontWeight:700, color:"#fff" }}><SizeTag size={s.size} item={group} /></span>
              {zero
                ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                : <span style={{ fontSize:11, color:BLUE_L, fontWeight:700 }}>×{s.outstanding}{s.refilled > 0 ? <span style={{ color:"rgba(255,255,255,.35)" }}> /{s.sold}</span> : null}</span>}
              {s.outHub && !zero && <span style={{ fontSize:9, color:"#F5A623", fontWeight:800, letterSpacing:".3px" }}>OUT</span>}
            </div>
          );
        })}
      </div>

      {!done && !openSheet && (
        <div style={{ display:"flex", gap:8 }}>
          {!canTransfer ? (
            <div style={{ flex:1, padding:"10px 12px", borderRadius:10, border:"1px dashed rgba(255,255,255,.15)", color:"rgba(255,255,255,.4)", fontSize:11.5, textAlign:"center" }}>
              Refill needs stock permission — ask an admin for a stock role.
            </div>
          ) : !refillFrom ? (
            <div style={{ flex:1, padding:"10px 12px", borderRadius:10, border:"1px dashed rgba(245,166,35,.35)", color:"#F5A623", fontSize:11.5, textAlign:"center" }}>
              Pick a “Refill from” hub above to transfer.
            </div>
          ) : (
            <button onClick={() => setOpenSheet(true)}
                    style={{ flex:1, padding:"11px 12px", borderRadius:10, border:"1px solid rgba(74,222,128,.5)", background:"rgba(74,222,128,.12)", color:"#4ADE80", cursor:"pointer", fontWeight:700, fontSize:13, display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
              Refill from {hubLabel}
            </button>
          )}
        </div>
      )}

      {!done && openSheet && (
        <ClothingRefillSheet group={group} fromLoc={refillFrom} fromLabel={hubLabel} availAt={availAt} storeQtyAt={storeQtyAt}
          actorRole={actorRole} onMarkOut={onMarkOut} onRefilled={onRefilled} onClose={() => setOpenSheet(false)} />
      )}

      {/* Out-flagged sizes — a tag naming the hub, tap to clear (pending or done). */}
      {group.sizes.some(s => s.outHub) && (
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10, alignItems:"center" }}>
          <span style={{ fontSize:10, color:"#F5A623", fontWeight:800, letterSpacing:".4px" }}>OUT:</span>
          {group.sizes.filter(s => s.outHub).map(s => (
            <button key={s.size} onClick={() => onClearOut(group.store, group.productId, s.size)}
                    title={`Out at ${labelFor(s.outHub, registry)} — tap to clear`}
                    style={{ display:"inline-flex", alignItems:"center", gap:4, padding:"3px 8px", borderRadius:999, border:"1px solid rgba(245,166,35,.4)", background:"rgba(245,166,35,.08)", color:"#F5A623", fontSize:10.5, fontWeight:700, cursor:"pointer" }}>
              <SizeTag size={s.size} item={group} /> @{labelFor(s.outHub, registry)} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// One scope's worklist (a store's daily list, or the merged Backlog). Groups are
// split pending/done by ledger-derived outstanding (group.done); pending are laid
// out flat, type-ordered (ClothingSoldSections); done sit under a Show-Completed toggle.
function ClothingSoldScopePanel({ events, isBacklog, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled }) {
  const [showCompleted, setShowCompleted] = useState(false);

  // With a "Refill from" hub picked, the PENDING list is filtered to only what that
  // hub can actually fill: qty > 0 of at least one still-outstanding size. Partial
  // counts (needs M×2, hub has M×1 → shown; they send 1, the rest stays). A card the
  // hub has zero of every outstanding size is hidden — it reappears under a hub that
  // holds it. No hub picked → show the full pending list.
  const { pending, completed, hiddenByHub } = useMemo(() => {
    const pend = [], completed = [];
    events.forEach(g => (g.done ? completed : pend).push(g));
    const canFill = (g) => {
      if (!refillFrom) return true;
      // The section wall: a hub in the other section cannot fill this store.
      // (The writer refuses the move; the card is not offered it either.)
      if (!wallAllows(currentNetwork(), refillFrom, g.store)) return false;
      const cells = (allCells && allCells[refillFrom] && allCells[refillFrom][g.productId]) || {};
      return g.sizes.some(s => s.outstanding > 0 && (Number(cells[s.size] && cells[s.size].qty) || 0) > 0);
    };
    const pending = pend.filter(canFill);
    const hiddenByHub = refillFrom ? pend.length - pending.length : 0;
    pending.sort((a, b) => (b.ts || "").localeCompare(a.ts || ""));
    completed.sort((a, b) => (b.ts || "").localeCompare(a.ts || ""));
    return { pending, completed, hiddenByHub };
  }, [events, refillFrom, allCells]);
  const cardProps = { showStore: isBacklog, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled };

  if (!pending.length && !completed.length) return (
    <div style={{ textAlign:"center", color:"#444", padding:"4rem 1rem" }}>
      <ProductIcon size={32} opacity={0.5}/>
      <div style={{ fontSize:"1rem", marginTop:"0.75rem" }}>
        {hiddenByHub > 0
          ? `${labelFor(refillFrom, registry)} can't fill anything here — ${hiddenByHub} item${hiddenByHub !== 1 ? "s" : ""} need a different hub.`
          : isBacklog ? "No older clothing sales pending." : "No clothing sold here today or yesterday."}
      </div>
      <div style={{ fontSize:"0.85rem", color:"#333", marginTop:"0.5rem" }}>
        {hiddenByHub > 0 ? "Switch the “Refill from” hub above." : "Clothing sold at the till appears here for restocking."}
      </div>
    </div>
  );

  const pendingUnits = pending.reduce((n, g) => n + g.total, 0);

  return (
    <div>
      {/* Summary headline — pending units across pending products */}
      <div style={{ background:"rgba(4,5,10,1)", border:"1px solid rgba(60,110,255,.6)", borderRadius:14, padding:"14px 16px", marginBottom:14, display:"flex", alignItems:"center", gap:14, boxShadow:"0 0 16px rgba(60,110,255,.2)" }}>
        <div style={{ fontWeight:800, fontSize:36, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1px" }}>{pendingUnits}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Units to refill</div>
          <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:3, lineHeight:1.4 }}>
            {pending.length} product{pending.length !== 1 ? "s" : ""} {refillFrom ? `fillable from ${labelFor(refillFrom, registry)}` : "pending"}{completed.length ? ` · ${completed.length} refilled` : ""}{hiddenByHub > 0 ? ` · ${hiddenByHub} on other hubs` : ""}
          </div>
        </div>
      </div>

      {completed.length > 0 && (
        <CompletedTogglePill on={showCompleted} count={completed.length} onClick={() => setShowCompleted(v => !v)} />
      )}

      {pending.length === 0 && completed.length > 0 && !showCompleted && (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,222,128,.4)", borderRadius:16, padding:"22px 18px", textAlign:"center", boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 6px rgba(74,222,128,.35))" }}>
            <circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>
          </svg>
          <div style={{ color:"#fff", fontSize:14, fontWeight:700, marginTop:10 }}>All caught up</div>
          <div style={{ color:"rgba(255,255,255,.55)", fontSize:12, marginTop:4 }}>{completed.length} product{completed.length !== 1 ? "s" : ""} refilled.</div>
          <button onClick={() => setShowCompleted(true)}
                  style={{ marginTop:14, padding:"8px 16px", borderRadius:10, border:"1px solid rgba(60,110,255,.5)", background:"rgba(60,110,255,.12)", color:BLUE_L, fontWeight:600, fontSize:12, cursor:"pointer" }}>
            Show Refilled
          </button>
        </div>
      )}

      {/* Active list — flat, type-ordered (T-Shirts, Hoodies, …), no collapsing. */}
      <ClothingSoldSections
        items={pending}
        sectionOf={clothingSectionLabel}
        emptyMessage="Nothing to refill."
        renderItem={g => <ClothingSoldCard group={g} {...cardProps} />}
      />

      {showCompleted && completed.length > 0 && (
        <>
          <div style={{ marginTop:18, marginBottom:10, display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
            <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:"1.2px" }}>REFILLED</div>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {completed.map(g => <ClothingSoldCard key={g.key} group={g} {...cardProps} />)}
          </div>
        </>
      )}
    </div>
  );
}

// Clothing-Sold view mounted inside SOURCE's "Clothing Sold" top tab. Scope pills
// put the actionable per-store DAILY lists first; the merged aging "Backlog" is
// last and secondary. Reads the bounded movements window + products + refills once.
function ClothingSoldView({ products }) {
  // Sections: one tab per shop in the network registry, limited to the shops in
  // this viewer's sections. A persisted tab for a shop the viewer may not see
  // falls back to the first one they may.
  const { canSee: canSeeSold, registry: soldNet } = useMySections();
  const soldStores = useMemo(() => shopIdsOf(soldNet).filter((s) => canSeeSold(s)), [soldNet, canSeeSold]);
  const [rawScope, setScope] = usePersistedTab("clothingSold", CLOTHING_SOLD_STORES[0]);
  const scope = rawScope === "backlog" || soldStores.includes(rawScope) ? rawScope : (soldStores[0] || "backlog");
  const [fullPhoto, setFullPhoto] = useState(null); // GalleryLightbox photos array | null
  const [search, setSearch] = useState("");

  // Per-store daily tabs cover today + yesterday (the actionable "sold, refill it"
  // window); Backlog is everything strictly older than yesterday. So the split
  // cutoff the tabs filter on is YESTERDAY, not today.
  const perStoreCutoff = getSAPastDateString(1);   // yesterday — daily = saDate >= this
  const dayBeforeYest  = getSAPastDateString(2);   // backlog upper bound (strictly < yesterday)
  // Backlog date window (SA-dates). Default: the recent BACKLOG_DAYS window ending
  // the day before yesterday. The picker widens it back to the 90-day cap or
  // narrows to a single day (from === to).
  const maxBack   = getSAPastDateString(CLOTHING_SOLD_MAX_RANGE_DAYS);
  const defaultFrom = getSAPastDateString(CLOTHING_SOLD_BACKLOG_DAYS);
  const [backlogWindow, setBacklogWindow] = useState(() => ({ from: defaultFrom, to: dayBeforeYest }));

  // The movements query starts at the backlog window's `from` (clamped in the
  // hook to ≤ 90 days) and stays open-ended to now, so the daily tabs always see
  // today. Picking an older `from` re-subscribes to a wider (still bounded) window.
  const movements = useClothingSoldMovements(backlogWindow.from);
  const oos       = useClothingOos();
  const allCells  = useStockCells();     // { loc: { pid: { size: cell } } } — source availability
  const registry  = useLocations();      // location labels/kinds for the source picker
  const { permRecord: clothPerm, isSuperAdmin: clothSuper } = usePermissions();
  const actorRole = clothSuper ? "admin" : (clothPerm && clothPerm.stockRole) || null;
  const canTransfer = ["store", "warehouse", "admin"].includes(actorRole);

  // ONE "Refill from" hub for the whole tab — pick it once and every card refills
  // from it (required, no default). Options = every non-shop location, whether or
  // not it currently holds stock (availability shows per card).
  const [refillFrom, setRefillFrom] = useState("");
  const { registry: network } = useNetwork();
  const refillSourceOpts = useMemo(
    // Every non-store location that can fill at least one store: a refill a
    // person makes by hand works for a location that is not live too (Hub 3 →
    // Pine, as before sections). Which cards a source can fill is decided per
    // card by the wall (canFill above), so a hub is never offered a card in
    // the other section.
    () => transferTargets(registry).filter(l => l.kind !== "store")
      .filter(l => storesOf(network).some(s => wallAllows(network, l.id, s.id)))
      .map(l => ({ id: l.id, label: labelFor(l.id, registry) })),
    [registry, network]
  );

  const productsById = useMemo(() => {
    const m = {};
    (products || []).forEach(p => { if (p && p.id) m[p.id] = p; });
    return m;
  }, [products]);

  // Groups per scope. Daily tabs cover today + yesterday (saDate >= perStoreCutoff);
  // Backlog is everything strictly older than yesterday, bounded to the picked
  // [from, to] window. Outstanding = sold − refilled (ledger) with skips applied —
  // all derived inside clothingSoldEventsForPeriod.
  const eventsByScope = useMemo(() => {
    const out = {};
    soldStores.forEach(s => {
      out[s] = clothingSoldEventsForPeriod({ movements, productsById, cutoff: perStoreCutoff, store: s, oos });
    });
    out.backlog = clothingSoldEventsForPeriod({
      movements, productsById, cutoff: perStoreCutoff, store: null, stores: soldStores,
      fromSaDate: backlogWindow.from, toSaDate: backlogWindow.to, oos,
    });
    return out;
  }, [movements, productsById, perStoreCutoff, backlogWindow.from, backlogWindow.to, oos, soldStores]);

  const pendingUnits = (evs) => evs.reduce((n, g) => n + (g.done ? 0 : g.total), 0);

  // Backlog search filter (name + category/subcategory), live as you type.
  const backlogEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const evs = eventsByScope.backlog || [];
    if (!q) return evs;
    return evs.filter(g =>
      (g.productName || "").toLowerCase().includes(q) ||
      (g.subcategory || "").toLowerCase().includes(q) ||
      (g.category || "").toLowerCase().includes(q)
    );
  }, [eventsByScope, search]);

  // Daily per-store lists first (the crew's actual work), aging Backlog last.
  const SCOPES = [
    ...soldStores.map(s => ({ key: s, label: SHOP_LABELS[s] || s })),
    { key: "backlog", label: "Backlog" },
  ];

  // Mark a size OUT from the currently-picked hub (keeps it outstanding), or clear.
  const handleMarkOut = (store, pid, size) => saveClothingOut(store, pid, size, refillFrom);
  const handleClearOut = (store, pid, size) => clearClothingOut(store, pid, size);

  // 60-second accidental-transfer undo. A successful refill registers its moved
  // lines; within 60s "Undo" reverses each (store→hub) — but ONLY sizes whose store
  // cell is still EXACTLY what the refill left (nothing sold/moved since). Changed
  // sizes are left alone (reverse them by hand); after 60s the affordance is gone.
  const [undo, setUndo] = useState(null);   // { id, store, productId, productName, from, lines:[{size,qty,expect}], units }
  const [undoMsg, setUndoMsg] = useState(null);
  const [undoLeft, setUndoLeft] = useState(0);
  const undoTimer = useRef(null);
  const handleRefilled = (batch) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const units = batch.lines.reduce((n, l) => n + l.qty, 0);
    setUndoMsg(null);
    setUndo({ ...batch, id: String(serverNowMs()), units });
    setUndoLeft(60);
    undoTimer.current = setTimeout(() => setUndo(null), 60000);
  };
  useEffect(() => {
    if (!undo) return;
    const iv = setInterval(() => setUndoLeft(n => (n > 1 ? n - 1 : 0)), 1000);
    return () => clearInterval(iv);
  }, [undo]);
  const runUndo = async () => {
    if (!undo) return;
    const cur = (allCells && allCells[undo.store] && allCells[undo.store][undo.productId]) || {};
    let reversed = 0, blocked = 0;
    for (const ln of undo.lines) {
      const nowQty = Number(cur[ln.size] && cur[ln.size].qty) || 0;
      if (nowQty !== ln.expect) { blocked++; continue; }   // store cell changed → don't claw back
      const res = await reverseClothingRefill({ store: undo.store, productId: undo.productId, size: ln.size, qty: ln.qty, hub: undo.from, batchId: undo.id, actorRole });
      if (res && res.ok) reversed++; else blocked++;
    }
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
    setUndoMsg(blocked
      ? `Reversed ${reversed}; ${blocked} already moved since — reverse those with a manual transfer.`
      : `Reversed ${reversed} unit${reversed !== 1 ? "s" : ""} back to ${labelFor(undo.from, registry)}.`);
    setTimeout(() => setUndoMsg(null), 6000);
  };

  // Date-picker clamps: keep maxBack ≤ from ≤ to ≤ dayBeforeYest and the span ≤ cap.
  const addDays  = (d, n) => new Date(new Date(`${d}T00:00:00.000Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const spanDays = (a, b) => Math.round((new Date(`${b}T00:00:00.000Z`).getTime() - new Date(`${a}T00:00:00.000Z`).getTime()) / 86400000);
  const clamp    = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const setFrom = (v) => setBacklogWindow(w => {
    let from = clamp(v, maxBack, w.to);
    if (spanDays(from, w.to) > CLOTHING_SOLD_MAX_RANGE_DAYS) from = addDays(w.to, -CLOTHING_SOLD_MAX_RANGE_DAYS);
    return { ...w, from };
  });
  const setTo = (v) => setBacklogWindow(w => {
    let to = clamp(v, w.from, dayBeforeYest);
    if (spanDays(w.from, to) > CLOTHING_SOLD_MAX_RANGE_DAYS) to = addDays(w.from, CLOTHING_SOLD_MAX_RANGE_DAYS);
    return { ...w, to };
  });
  const resetWindow    = () => { setBacklogWindow({ from: defaultFrom, to: dayBeforeYest }); setSearch(""); };
  const isDefaultWindow = backlogWindow.from === defaultFrom && backlogWindow.to === dayBeforeYest;

  const dateInput = { padding:"7px 9px", borderRadius:10, border:"1px solid rgba(60,110,255,.25)", background:"rgba(255,255,255,.03)", color:"#fff", fontSize:12, colorScheme:"dark", outline:"none" };
  const isBacklog = scope === "backlog";
  const backlogTotal = (eventsByScope.backlog || []).length;
  const panelEvents = isBacklog ? backlogEvents : (eventsByScope[scope] || []);

  return (
    <div>
      {/* Scope segmented pills — daily stores first, Backlog (secondary) last */}
      <div style={{ display:"flex", gap:8, marginBottom:8, overflowX:"auto" }}>
        {SCOPES.map(({ key, label }) => {
          const active = scope === key;
          const backlog = key === "backlog";
          const badge = pendingUnits(eventsByScope[key] || []);
          return (
            <button key={key} onClick={() => setScope(key)}
                    style={{
                      flex:"1 0 auto",
                      padding:"10px 12px",
                      borderRadius:14,
                      border: active ? "1px solid rgba(60,110,255,.6)" : "1px solid rgba(255,255,255,.08)",
                      background: active ? "var(--sky-fill)" : "rgba(255,255,255,.02)",
                      color: active ? BLUE_L : (backlog ? "rgba(255,255,255,.4)" : "rgba(255,255,255,.55)"),
                      fontWeight:700, fontSize:13, cursor:"pointer",
                      display:"flex", alignItems:"center", justifyContent:"center", gap:8, whiteSpace:"nowrap",
                      boxShadow: active ? "0 0 12px rgba(60,110,255,.18)" : "none",
                      transition:"background 120ms ease, border-color 120ms ease",
                    }}>
              <span>{label}</span>
              <span style={{
                background: active ? "transparent" : "rgba(255,255,255,.06)",
                color: active ? "#fff" : "rgba(255,255,255,.5)",
                borderRadius:999, padding:"1px 8px", fontSize:11, fontWeight:700, minWidth:22, textAlign:"center",
              }}>{badge}</span>
            </button>
          );
        })}
      </div>

      {/* ONE global "Refill from" hub — drives availability + transfers on every
          card. Required (no default); until it's picked, cards can't transfer. */}
      {canTransfer && (
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:10, fontWeight:800, color:"rgba(255,255,255,.4)", letterSpacing:".6px", textTransform:"uppercase", marginBottom:6 }}>Refill from</div>
          <div style={{ display:"flex", gap:7, flexWrap:"wrap" }}>
            {refillSourceOpts.map(o => {
              const on = refillFrom === o.id;
              return (
                <button key={o.id} onClick={() => setRefillFrom(o.id)}
                        style={{ padding:"7px 12px", borderRadius:999, cursor:"pointer", fontSize:12, fontWeight:700,
                                 border: on ? "1px solid #4A7FFF" : "1px solid rgba(60,110,255,.22)",
                                 background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)", color: on ? "#fff" : "rgba(255,255,255,.55)" }}>
                  {o.label}
                </button>
              );
            })}
          </div>
          {!refillFrom && <div style={{ fontSize:11, color:"#F5A623", marginTop:6 }}>Pick a hub to refill from — availability shows on each card.</div>}
        </div>
      )}

      {isBacklog ? (
        <div style={{ marginBottom:14, display:"flex", flexDirection:"column", gap:10 }}>
          {/* Search — live filter by product name / category */}
          <div style={{ position:"relative" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                 style={{ position:"absolute", left:11, top:"50%", transform:"translateY(-50%)" }}><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
            <input value={search} onChange={e => setSearch(e.target.value)}
                   placeholder={`Search ${backlogTotal} products by name or category…`}
                   style={{ width:"100%", boxSizing:"border-box", padding:"10px 34px 10px 34px", borderRadius:12, border:"1px solid rgba(60,110,255,.25)", background:"rgba(255,255,255,.03)", color:"#fff", fontSize:13, outline:"none" }} />
            {search && (
              <button onClick={() => setSearch("")} aria-label="Clear search"
                      style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", width:22, height:22, borderRadius:"50%", border:"none", background:"rgba(255,255,255,.08)", color:"rgba(255,255,255,.6)", cursor:"pointer", fontSize:15, lineHeight:1 }}>×</button>
            )}
          </div>
          {/* Date range — bounded ts window, capped at 90 days */}
          <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>From</span>
            <input type="date" value={backlogWindow.from} min={maxBack} max={backlogWindow.to}
                   onChange={e => e.target.value && setFrom(e.target.value)} style={dateInput} />
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>to</span>
            <input type="date" value={backlogWindow.to} min={backlogWindow.from} max={dayBeforeYest}
                   onChange={e => e.target.value && setTo(e.target.value)} style={dateInput} />
            {!(isDefaultWindow && !search) && (
              <button onClick={resetWindow}
                      style={{ padding:"6px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor:"pointer" }}>Reset</button>
            )}
          </div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>
            {search
              ? `${backlogEvents.length} of ${backlogTotal} products match “${search}”`
              : `${backlogTotal} product${backlogTotal !== 1 ? "s" : ""} sold ${backlogWindow.from === backlogWindow.to ? `on ${backlogWindow.from}` : `${backlogWindow.from} → ${backlogWindow.to}`} — mostly already restocked; work the daily tabs first.`}
          </div>
        </div>
      ) : (
        <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginBottom:14, lineHeight:1.4 }}>
          {`Sold today & yesterday at ${SHOP_LABELS[scope] || scope} — refill it.`}
        </div>
      )}

      <ClothingSoldScopePanel
        events={panelEvents}
        isBacklog={isBacklog}
        onViewPhoto={setFullPhoto}
        allCells={allCells}
        registry={registry}
        actorRole={actorRole}
        canTransfer={canTransfer}
        refillFrom={refillFrom}
        onMarkOut={handleMarkOut}
        onClearOut={handleClearOut}
        onRefilled={handleRefilled}
      />

      {/* 60-second accidental-transfer undo — reverses only untouched store cells. */}
      {undo && (
        <div style={{ position:"fixed", left:12, right:12, bottom:"calc(16px + env(safe-area-inset-bottom, 0px))", zIndex:70, maxWidth:430, margin:"0 auto",
                      background:"rgba(4,5,10,.97)", border:"1px solid rgba(74,222,128,.5)", borderRadius:14, padding:"12px 14px",
                      display:"flex", alignItems:"center", gap:12, boxShadow:"0 10px 24px rgba(0,0,0,.5)" }}>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ color:"#fff", fontSize:13, fontWeight:700 }}>Refilled {undo.units} unit{undo.units !== 1 ? "s" : ""} → {SHOP_LABELS[undo.store] || undo.store}</div>
            <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:2 }}>{undo.productName} · from {labelFor(undo.from, registry)}</div>
          </div>
          <button onClick={runUndo}
                  style={{ padding:"8px 14px", borderRadius:10, border:"1px solid rgba(248,113,113,.5)", background:"rgba(248,113,113,.12)", color:"#F87171", fontWeight:800, fontSize:12.5, cursor:"pointer", whiteSpace:"nowrap" }}>
            Undo ({undoLeft}s)
          </button>
        </div>
      )}
      {undoMsg && !undo && (
        <div style={{ position:"fixed", left:12, right:12, bottom:"calc(16px + env(safe-area-inset-bottom, 0px))", zIndex:70, maxWidth:430, margin:"0 auto",
                      background:"rgba(4,5,10,.97)", border:"1px solid rgba(60,110,255,.4)", borderRadius:14, padding:"11px 14px",
                      color:"rgba(255,255,255,.85)", fontSize:12, boxShadow:"0 10px 24px rgba(0,0,0,.5)" }}>
          {undoMsg}
        </div>
      )}
      {fullPhoto && <GalleryLightbox photos={fullPhoto} onClose={() => setFullPhoto(null)} />}
    </div>
  );
}

// ─── RETURNS VIEW ────────────────────────────────────────────────────────────
const RETURN_REASONS = ["Too Small", "Too Big", "Wrong Item", "Other"];

// ─── INSIGHTS: HELPERS ───────────────────────────────────────────────────────
function periodStart(p) {
  // Server-anchored: these boundaries are compared against stored (server-stamped)
  // timestamps, so a wrong device clock would silently shift every Insights window.
  const d = new Date(serverNowMs());
  if (p === "today") { d.setHours(0,0,0,0); }
  if (p === "week")  { d.setDate(d.getDate() - ((d.getDay()+6)%7)); d.setHours(0,0,0,0); }
  if (p === "month") { d.setDate(1); d.setHours(0,0,0,0); }
  if (p === "year")  { d.setMonth(0,1); d.setHours(0,0,0,0); }
  return d.toISOString();
}

function InsightStatCard({ icon, label, value, color=BLUE, sub, photoEl }) {
  return (
    <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem", boxShadow:GLOW }}>
      <div style={{ fontSize:"1.5rem", marginBottom:"0.25rem" }}>{photoEl || icon}</div>
      <div style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"2.2rem", color, lineHeight:1, letterSpacing:"0.02em" }}>{value}</div>
      {sub && <div style={{ color:"#888", fontSize:"0.75rem", marginTop:"0.2rem" }}>{sub}</div>}
      <div style={{ color:"#555", fontSize:"0.72rem", marginTop:"0.3rem", textTransform:"uppercase", letterSpacing:"0.05em" }}>{label}</div>
    </div>
  );
}
