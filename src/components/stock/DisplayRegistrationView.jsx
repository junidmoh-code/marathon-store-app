// ─── DISPLAY REGISTRATION — ONE SCREEN, ONE QUESTION ────────────────────────
//
// (Owner, 2026-09-08.) This screen was four tabs in a row — Hub 1, Hub 2,
// Duplicate Displays, Unregistered Displays — and the owner's instruction was
// to remove all of it and leave the wall walk, because the wall walk already
// does what the hub tabs did and there are no duplicates to clean.
//
// WHAT THAT REMOVED, AND WHY EACH ONE WENT
//
//   HUB 1 / HUB 2 — a picker for which warehouse shelf to look at. That was
//     never a question about the WALL. A display is a shoe standing in Marathon
//     PE or Trophy; which shelf it came off is bookkeeping the screen can work
//     out for itself. Both gated hubs are now walked at once, and the hub a row
//     is booked at is the hub that actually holds the size the operator picked
//     (unregisteredAcrossHubs / hubForSize).
//
//   DUPLICATE DISPLAYS — a whole tab for a state that does not exist: measured
//     live on 2026-09-08, ZERO walls hold more than one open row. Its one real
//     job, closing the extras, is here instead: a shoe whose record shows more
//     than one size lists them and closes them one at a time. So nothing is
//     lost, and a tab that is empty every day it is opened is a tab that teaches
//     people not to open tabs.
//
//   THE LABEL SCANNER — removed on the owner's instruction. The search box is
//     the whole finder now.
//
//   THE BRAND FILTER — removed. Chips that narrow a list you are already
//     searching are furniture.
//
// WHAT IS LEFT: pick a wall, type a name, act. Two stores, one input, and the
// two answers the walk actually needs — it is on the wall, or it is not.
//
// ── ONE THING NOTHING DOES ANY MORE, AND IT IS A REAL GAP ───────────────────
// The old Hub 1 / Hub 2 tabs also edited the hub REGISTER
// (/settings/hubSneakerCount/register): register a pair, FIX A WRONG SIZE, and
// remove a row. That is a different record from the display ledger and is not
// what this screen is about.
//
// Registering and removing survive — DisplayRecordsTab in the Stock console
// calls recordDisplayFact and removeDisplayFact. FIXING A SIZE DOES NOT.
// `editDisplaySize` now has no caller anywhere in the app, and an earlier
// version of this comment claimed Display Records covered it. It does not: that
// tab has no size-correction surface at all. Correcting a wrong register size
// is currently a remove-then-record, or nothing.
//
// Left as a stated gap rather than quietly reinstated, because restoring it is
// a product decision about a record this screen deliberately no longer owns.
// (Senior-architect review, which caught the overstatement.)
//
// ── THE ABSOLUTE RULE IS UNTOUCHED ──────────────────────────────────────────
// Nothing here picks, guesses or pre-selects a size. Every size on the record
// comes from a human tapping it, and the picker opens with nothing chosen.
// Pinned by displaySizeNeverPreselected.test.js.

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  unregisteredAcrossHubs, hubForSize, zeroStockCandidates, isWallShoe, registeredDisplays, rowSizeText, openRowIndex,
} from "./displayRowCore";
import { registerDisplayRow, closeDisplayRow } from "./displayRowStore";
import { raiseDivisionDisplayRequest } from "./displayRequestStore";
import { wallRequestsFor, pickDisplaySourceHub, withIndexedRequests, openRequestsToClose } from "./displayRequestCore";
import { useOpenDisplayKeysFor } from "./displayOpenIndexStore";
import { requestClashKeys, divisionRequestKey } from "./displayRowCore";
import { displayDivisions, divisionHubs, mergeMissing, mergeRegistered, mergeRequests, registerShopFor, sameShopDuplicates } from "./displayDivisions";
import { readyPromisedByCell } from "./availabilityCore";
import { serverNowMs } from "../../utils/serverTime";
import { useDisplayRowsState, useStockCellsState } from "./useStock";
import { usePermissions } from "../PermissionsContext";
import { gatedSneakerHubs } from "./availabilityCore";
import { productIsFootwear } from "../../utils/footwearLine";
import { codeMatchesQuery } from "../../utils/productSearch";
import { searchLikeAssistant } from "../assistant/assistantSearch";
import { displayStores, displayHubsForStore } from "./hubCleanupCore";
import { useMySections } from "../../utils/useMySections";
import { sectionOf } from "../../utils/networkRegistry";
import { isDeactivated } from "../../utils/deactivation";
import { assistantCatalogue } from "../assistant/assistantCatalogue";
import { labelFor } from "./locations";
import { formatSize } from "../../utils/sizeLabel";
import { stockSizeKey } from "../../utils/sizeKey";
import { SizePicker, HistoryToggle } from "./displayRowUi";
import { FONT } from "./ui";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryThumbUrl } from "../../utils/primaryPhoto";
import { startLabelPrint } from "./productLabel";
import { enqueueDisplayWrite, setOutboxSender, subscribeOutbox, onOutboxReject, onOutboxSent, myOutboxEntries, setOutboxUidSource, currentOutboxUid, kickOutbox } from "./displayOutbox";
import { auth } from "../../firebase";

// THE WALLS COME FROM THE NETWORK REGISTRY: every shop — Marathon PE, Trophy,
// Marathon Pine and Concrete on the seed (Junid, 7 Nov 2026). A wall's hubs
// are the gated hubs on ITS side of the section wall (Hub 1 and Hub 2 for
// Marathon PE and Trophy, Hub 3 for Pine and Concrete). "Not on the wall" raises
// a display request to that hub, onto the same Display Refill card (Junid asked
// for this on 9 Nov 2026). A wall with no gated hub — its hub switched out of
// service on the Network card — is walked against the hubs that feed it
// (displayHubsForStore), for looking and recording only. Pinned by
// displayWallPineConcrete.render.test.jsx.
const PAGE = 30;

// "11:42", in the shops' own clock whatever the device's timezone says.
const hhmm = (v) => {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  return Number.isFinite(t)
    ? new Date(t).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Johannesburg" })
    : "";
};

// "19 Dec 13:48": the DATE a request line was raised/sent, as well as the time (Junid's standing rule, 18 Oct).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmhm = (v) => {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  if (!Number.isFinite(t)) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "numeric", timeZone: "Africa/Johannesburg" })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${hhmm(t)}`;
};

/** The one line a request prints, from requested → sent → on the wall. */
export function requestLine(r) {
  const hub = r.order?.displayRefillHub || r.hub || null;
  const from = hub ? ` · ${labelFor(hub)}` : "";
  if (r.state === "sent") {
    // S94: a division send registers itself at the picked size, so there is nothing left to confirm.
    const after = r.order?.displayDivision != null ? "registered on the wall at this size (use Different size or Not on the wall any more to correct it)" : "on the wall";
    const sz = r.size ? `size ${formatSize(String(r.size))}` : "registered";
    return `Sent · ${sz} · ${dmhm(r.at)}${from} — ${after}`;
  }
  if (r.state === "depleted") return `Stock depleted${from} · ${dmhm(r.at)} — nothing was sent`;
  const at = dmhm(r.order?.raisedAt || r.order?.createdAt || r.at);
  // A request from before 2026-09-24 was an `incoming` order with no refill
  // schedule: it is in the order queue, NOT on the Display Refill card yet.
  if (r.order && r.order.status === "incoming" && !r.order.displayRefillScheduledAt && r.order.createdAt) {
    return `Display requested${at ? ` · ${at}` : ""}${from} — waiting in the order queue`;
  }
  const due = r.dueAtMs && r.dueAtMs > serverNowMs() ? ` — on its Display Refill card from ${dmhm(r.dueAtMs)}` : " — on its Display Refill card";
  return `Display requested${at ? ` · ${at}` : ""}${from}${due}`;
}

// ── PALETTE ─────────────────────────────────────────────────────────────────
// No amber anywhere (owner: "no orange colour should be used"). One ink, one
// accent, three weights of grey — the restraint IS the design.
const INK = "#F5F6F8";
const DIM = "rgba(245,246,248,.52)";
const FAINT = "rgba(245,246,248,.34)";
const LINE = "1px solid rgba(255,255,255,.09)";
const ACCENT = "#4A7FFF";
const GOOD = "#4ADE80";
const BAD = "#F87171";
const SURFACE = "rgba(255,255,255,.035)";

const sheet = {
  page: { minHeight: "100vh", background: "#000", color: INK, fontFamily: FONT,
          padding: "22px 18px 72px", maxWidth: 640, margin: "0 auto",
          WebkitFontSmoothing: "antialiased", letterSpacing: "-0.01em" },
  h1: { fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", margin: 0 },
  sub: { fontSize: 13, color: DIM, marginTop: 4, lineHeight: 1.45 },
  // One slim full-width bar (store picker, Requested, duplicates) — shorter
  // than a product card (Junid, 8 Dec 2026).
  bar: { width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center",
         justifyContent: "space-between", gap: 8, marginTop: 10, padding: "9px 14px",
         borderRadius: 11, border: LINE, background: SURFACE, color: INK, cursor: "pointer",
         fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, letterSpacing: "-0.01em", textAlign: "left" },
  menu: { marginTop: 4, border: LINE, borderRadius: 11, background: "#111214", overflow: "hidden" },
  menuItem: (on) => ({ display: "block", width: "100%", textAlign: "left", border: "none", cursor: "pointer",
                       fontFamily: "inherit", fontSize: 14, padding: "10px 14px",
                       background: on ? "rgba(255,255,255,.08)" : "transparent", color: on ? INK : DIM }),
  search: { width: "100%", boxSizing: "border-box", marginTop: 10,
            padding: "14px 16px", borderRadius: 14, border: LINE,
            background: SURFACE, color: INK, fontSize: 16, fontFamily: "inherit",
            outline: "none", letterSpacing: "-0.01em" },
  card: { border: LINE, borderRadius: 14, padding: 12, marginTop: 8,
          background: SURFACE, display: "flex", gap: 13, alignItems: "flex-start" },
  name: { fontSize: 15, fontWeight: 600, letterSpacing: "-0.015em", lineHeight: 1.3 },
  meta: { fontSize: 12.5, color: FAINT, marginTop: 3 },
  row: { display: "flex", gap: 8, marginTop: 11, flexWrap: "wrap" },
  btn: (tone) => ({
    border: "none", cursor: "pointer", fontFamily: "inherit", fontWeight: 600,
    padding: "9px 15px", borderRadius: 11, fontSize: 13.5, letterSpacing: "-0.01em",
    background: tone === "primary" ? ACCENT : "rgba(255,255,255,.07)",
    color: tone === "primary" ? "#fff" : INK,
  }),
  note: (tone) => ({ marginTop: 16, padding: "12px 14px", borderRadius: 12, fontSize: 13.5, lineHeight: 1.5,
                     background: tone === "err" ? "rgba(248,113,113,.10)" : "rgba(74,222,128,.10)",
                     color: tone === "err" ? BAD : GOOD }),
  empty: { textAlign: "center", color: FAINT, padding: "56px 12px", fontSize: 13.5, lineHeight: 1.6 },
  thumb: { width: 46, height: 58, objectFit: "cover", borderRadius: 9, flexShrink: 0,
           background: "rgba(255,255,255,.05)" },
  pill: { display: "inline-block", padding: "3px 9px", borderRadius: 999, fontSize: 11.5,
          fontWeight: 600, background: "rgba(255,255,255,.07)", color: DIM, marginRight: 6 },
};

// PRINT LABELS LIVES HERE NOW (Junid, 9 Dec 2026, S46). The home screen's
// separate Print Labels card was removed; everything it did — the batch print
// queue with a quantity per product, any product (clothing too, not only the
// sneakers on the wall), the printer choice and status — opens from the
// "Labels" button in the header as the same screen, unchanged. The one-tap
// "Print label" on a wall row stays as it was.
const LabelPrintView = lazy(() => import("../LabelPrintView"));

// A photo is a MODULE-LEVEL component. It used to be declared inside the screen, so every render of the screen made a new
// component type and React unmounted and re-mounted every photo: blank, reload, again (S129 follow-up, 20 Dec 2026).
// memo + the product's own fields: it re-renders only when its photo actually changes.
const Thumb = React.memo(function Thumb({ p }) {
  return p?.photoUrl
    ? <PrimaryPhoto product={p} alt="" style={sheet.thumb} loading="lazy" decoding="async" />
    : <div style={{ ...sheet.thumb, display: "grid", placeItems: "center", fontSize: 20 }}>👟</div>;
}, (a, b) => a.p === b.p || (a.p?.id === b.p?.id && a.p?.photoUrl === b.p?.photoUrl && primaryThumbUrl(a.p, a.p?.id) === primaryThumbUrl(b.p, b.p?.id)));

export default function DisplayRegistrationView({ products = [], orders = [], ordersScope = null, myShop = null, onExit }) {
  const [labelsOpen, setLabelsOpen] = useState(false);
  if (labelsOpen) {
    return (
      <Suspense fallback={null}>
        <LabelPrintView products={products} myShop={myShop} onExit={() => setLabelsOpen(false)} />
      </Suspense>
    );
  }
  return <DisplayRegistrationWall products={products} orders={orders} ordersScope={ordersScope} onExit={onExit} onOpenLabels={() => setLabelsOpen(true)} />;
}

function DisplayRegistrationWall({ products = [], orders = [], ordersScope = null, onExit, onOpenLabels }) {
  const { permRecord, isSuperAdmin } = usePermissions();
  const isAdmin = isSuperAdmin || permRecord?.stockRole === "admin";

  // The viewer's own sections only: a Pine account opens on Pine's wall, never
  // on Marathon PE's. An owner or a two-section account sees every store.
  const { registry: network, canSee } = useMySections();
  // TWO DIVISIONS, NOT SHOPS (S78, Junid 15 Dec 2026): Marathon = Marathon PE + Trophy, Concrete =
  // Concrete + Pine. `STORES` keeps its old name for the picker's list but now holds divisions.
  const DIVISIONS = useMemo(() => displayDivisions(network, displayStores(network), canSee), [network, canSee]);
  const STORES = useMemo(() => DIVISIONS.map((d) => d.key), [DIVISIONS]);
  const [storePick, setStore] = useState(() => {
    const sec = ordersScope ? sectionOf(network, ordersScope) : null;
    const own = sec === null || sec === undefined ? null : divisionRequestKey(sec);
    return own || null;
  });
  const division = DIVISIONS.find((d) => d.key === storePick) || DIVISIONS[0] || { n: null, key: null, label: "", shops: [] };
  const shops = division.shops;
  // `store` is the division's wall key for the screen's own bookkeeping (taps, pending writes). The
  // stored RECORD still names a shop: see registerShopFor.
  const store = division.key;
  // The (at most two) gated hubs that can supply this wall. Two fixed hooks
  // below read them; Hub 1 and Hub 2 for Marathon PE and Trophy, Hub 3 for Pine
  // and Concrete. A wall with no gated hub (its hub out of service) is read
  // against the hubs that feed it, for recording only: `requestable` is false.
  const GATED_PAIR = useMemo(() => divisionHubs(network, division, gatedSneakerHubs(network)).slice(0, 2), [network, division]);
  const requestable = GATED_PAIR.length > 0;
  const HUB_PAIR = useMemo(
    () => (GATED_PAIR.length ? GATED_PAIR : [...new Set(shops.flatMap((s) => displayHubsForStore(s, network)))].slice(0, 2)),
    [GATED_PAIR, network, shops]
  );
  // SEARCH WAITS 150 ms after the last key (Junid, 8 Dec 2026), and runs on
  // what is already in memory — the box shows every key at once.
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { setQ(qInput); setPage(0); }, 150);
    return () => clearTimeout(t);
  }, [qInput]);
  const [page, setPage] = useState(0);
  const [acting, setActing] = useState(null);      // productId whose picker is open
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [storeMenu, setStoreMenu] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);     // Requested bar — closed by default
  const [dupOpen, setDupOpen] = useState(false);     // duplicates bar — closed by default
  // Taps the outbox has not confirmed yet, so the screen shows them at once:
  // { [store::productId]: { size, entryId } } and a set of closed row ids.
  const [optimistic, setOptimistic] = useState({});
  const [closedIds, setClosedIds] = useState(() => new Set());
  const [pendingN, setPendingN] = useState(0);
  const [toast, setToast] = useState(null);           // print / save result, bottom of the screen
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const flash = (tone, text) => {
    clearTimeout(toastTimer.current);
    setToast({ tone, text });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };
  // What a tap has just done, per `${store}::${productId}`, so the row changes
  // AT ONCE rather than when /orders comes round: { orderId, hub, at } for a
  // request raised, or { noStock: true } for a shoe no hub can give out.
  const [tapped, setTapped] = useState({});

  const { value: rows, settled: rowsLoaded } = useDisplayRowsState(true);
  const hub1 = useStockCellsState(HUB_PAIR[0] || null);
  const hub2 = useStockCellsState(HUB_PAIR[1] || null);

  const productsById = useMemo(() => {
    const m = new Map();
    for (const p of products || []) if (p && p.id) m.set(p.id, p);
    return m;
  }, [products]);
  const productsByIdObj = useMemo(() => Object.fromEntries(productsById), [productsById]);

  // ── THE WALL'S REQUESTS, AND WHAT A HUB CAN GIVE OUT ─────────────────────
  // Both read off what the screen already streams: /orders (the display
  // requests, from either path) and the two hubs' cells. The ready promises
  // are netted off exactly as the order screen nets them, so "holds stock"
  // means a pair the picker can actually send.
  // The feed plus the open-request mirror (S68): a request with no shop (new
  // stock) is not in a shop-bound device's feed, and its shoe must still leave
  // the list.
  const openIndex = useOpenDisplayKeysFor(requestClashKeys({ division: division.n }, network));
  const requestOrders = useMemo(() => withIndexedRequests(orders, openIndex), [orders, openIndex]);
  // One list for the division: either shop's request, or the division's own, once per shoe.
  const requests = useMemo(
    () => mergeRequests(shops.map((sh) => wallRequestsFor(requestOrders, sh, serverNowMs(), { network }))),
    [requestOrders, shops, network]
  );
  const requestedIds = useMemo(() => {
    const ids = new Set(requests.filter((r) => r.state === "requested").map((r) => r.productId));
    // A tap only stands in until the stream has an answer for that shoe. Once
    // /orders knows about it, the stream decides — so a request that ends in
    // Stock Depleted puts the shoe back on the list without a reload.
    // (Architect review.)
    // Handed over by ORDER id, not by product: an older, resolved request for
    // the same shoe must not stand in for the one just raised. (CodeRabbit.)
    const streamed = new Set();
    for (const r of requests) {
      if (r.order?.id != null) streamed.add(String(r.order.id));
      for (const id of r.openIds || []) streamed.add(id);
    }
    for (const [k, v] of Object.entries(tapped)) {
      const i = k.indexOf("::");
      const pid = k.slice(i + 2);
      if (k.slice(0, i) === store && v.orderId && !streamed.has(String(v.orderId))) ids.add(pid);
    }
    return ids;
  }, [requests, tapped, store]);
  const hubData = useMemo(() => Object.fromEntries(
    [[HUB_PAIR[0], hub1.cells, hub1.settled], [HUB_PAIR[1], hub2.cells, hub2.settled]].filter(([h]) => !!h).map(([h, cells, settled]) => [h, {
      cells, ready: !!settled,
      promised: readyPromisedByCell(orders, h, productsByIdObj),
    }])
  // Keyed on the cells and flags, NOT the hook objects: those are new on every
  // render, which re-ran readyPromisedByCell over every order on each key
  // press — the screen's lag (8 Dec 2026).
  ), [hub1.cells, hub1.settled, hub2.cells, hub2.settled, orders, productsByIdObj, HUB_PAIR]);

  // BOTH LEDGER AND CELLS MUST HAVE ANSWERED. With the ledger unanswered every
  // shoe reads as "no display record", and a tap would open a SECOND row beside
  // one already there — the duplicate this screen exists to prevent, created by
  // the screen itself.
  const ready = rowsLoaded && HUB_PAIR.length > 0 && hub1.settled && (!HUB_PAIR[1] || hub2.settled);

  // A shoe is on the missing list only if NEITHER shop of the division has it registered.
  const candidates = useMemo(
    () => (ready
      ? mergeMissing(shops.map((sh) => unregisteredAcrossHubs({
          cellsByHub: Object.fromEntries([[HUB_PAIR[0], hub1.cells], [HUB_PAIR[1], hub2.cells]].filter(([h]) => !!h)),
          rows, store: sh, productsById, hubs: HUB_PAIR,
          // A DEACTIVATED line is never offered a new display; SNEAKERS ONLY (productIsFootwear).
          predicate: (p) => isWallShoe(p) && !isDeactivated(p),
        })))
      : []),
    [ready, hub1.cells, hub2.cells, rows, shops, productsById, HUB_PAIR]
  );

  // Typing searches BOTH sides at once: shoes with no record, and shoes that
  // have one. One box, because "is this on the wall?" is one question and the
  // operator does not know the answer before they ask.
  // A shoe with a display request in flight is OUT of the to-do list until the
  // request is sent or cancelled; it is listed under "Requested" instead.
  // NAME OR BARCODE (Junid, 8 Dec 2026): a code typed in full, or 3+ digits
  // of one, finds the shoe. The codes come off the product records already in
  // memory (the same match the app's product search uses) — no extra read.
  const codeHit = useCallback((p) => codeMatchesQuery(p, q), [q]);
  // S129: THE CARD'S POOL IS THE ASSISTANT'S. Every product the assistant view would offer at this wall (the same
  // assistantCatalogue: not deactivated, a sneaker not clothing, tagged for this wall's hubs or for none), whatever its
  // warehouse stock. Marathon PE / Trophy keep the hub1/hub2 tag rule (servedHubs null); Concrete / Pine use their hubs.
  const wallProducts = useMemo(() => assistantCatalogue({
    products, wantsClothing: false, storeMode: "central", showDeactivated: false, isDeactivated,
    servedHubs: HUB_PAIR.some((h) => h === "hub1" || h === "hub2") ? null : HUB_PAIR,
    // Concrete / Pine: a shoe one of the wall's hubs holds a CELL for (even at zero) is theirs whatever its tag says.
    stockedHere: (p) => [hub1.cells, hub2.cells].some((c) => c && c[p.id] && Object.values(c[p.id]).some((x) => x != null)),
  }), [products, HUB_PAIR, hub1.cells, hub2.cells]);
  // S129 (20 Dec 2026): THE SEARCH IS THE ASSISTANT VIEW'S — one implementation (components/assistant/assistantSearch.js):
  // typos, partial words, any word order, case, hyphens, with or without the brand, product codes and barcodes. It runs
  // in memory over every shoe this card can show (the missing list, the Requested list, the registered shoes, and every
  // active sneaker of this wall even at zero warehouse stock), so there is no read per keystroke. `rank` is the position
  // of each matching shoe in the assistant's own ordering; null when nothing is typed.
  const rank = useMemo(() => {
    if (!ready || !q.trim()) return null;
    const pool = new Map();
    const add = (p) => { if (p && p.id && typeof p.name === "string" && p.name) pool.set(p.id, p); };
    const onRecordIds = new Set();
    for (const key of openRowIndex(rows).keys()) {
      const i = key.indexOf("::");
      if (shops.some((sh) => key.slice(0, i) === sh)) { const pid = key.slice(i + 2); onRecordIds.add(pid); add(productsById.get(pid)); }
    }
    for (const c of candidates) add(c.product);
    for (const c of zeroStockCandidates({ products: wallProducts, candidates, hubs: [], skipIds: onRecordIds, isFootwear: isWallShoe, isDeactivated })) add(c.product);
    for (const r of requests) add(productsById.get(r.productId));
    return new Map(searchLikeAssistant([...pool.values()], q).map((p, i) => [p.id, i]));
  }, [ready, q, rows, shops, productsById, candidates, wallProducts, requests]);
  const rankOf = (id) => (rank.has(id) ? rank.get(id) : Infinity);
  const byRank = (idOf) => (x, y) => (rankOf(idOf(x)) === rankOf(idOf(y)) ? 0 : rankOf(idOf(x)) - rankOf(idOf(y)));
  // Active sneakers with ZERO hub stock (the last pair on the wall) join the stocked ones; they register the same way and
  // move no stock.
  const zeroStock = useMemo(() => {
    if (!rank) return [];
    const onRec = new Set();
    for (const key of openRowIndex(rows).keys()) {
      const i = key.indexOf("::");
      if (shops.some((sh) => key.slice(0, i) === sh)) onRec.add(key.slice(i + 2));
    }
    return zeroStockCandidates({ products: wallProducts, candidates, hubs: [], skipIds: onRec, isFootwear: isWallShoe, isDeactivated })
      .filter((c) => rank.has(c.productId));
  }, [rank, wallProducts, candidates, rows, shops]);
  const found = useMemo(
    () => {
      const keep = (c) => !requestedIds.has(c.productId) && !optimistic[`${store}::${c.productId}`];
      if (!rank) return candidates.filter(keep);
      return [...candidates.filter((c) => rank.has(c.productId)), ...zeroStock].filter(keep).sort(byRank((c) => c.productId));
    },
    [candidates, rank, requestedIds, optimistic, store, zeroStock]
  );
  const searched = useMemo(
    () => (ready && rank
      ? mergeRegistered(shops.map((sh) => registeredDisplays({ rows, store: sh, productsById, q, alsoMatch: codeHit, matcher: (p) => rank.has(p.id) })
          .filter((g) => !g.product || isWallShoe(g.product))), shops).sort(byRank((g) => g.productId))
      : []),
    [ready, rows, shops, productsById, q, codeHit, rank]
  );

  // ── MORE THAN ONE RECORD FOR ONE SHOE ON THIS WALL (owner, 2026-09-24) ───
  // The Duplicate Displays tab went on 2026-09-08 when the live count was zero;
  // its job moved into the search results, which means a duplicate is only
  // seen by someone who happens to search for that shoe. The 2026-09-24 census
  // found one (Marathon PE, two open size-9 records for one Air Force 1). So a
  // wall holding any shoe with more than one open record lists those shoes at
  // the top without a search, on the same card, with the same "Not there —
  // size X" closes. Nothing is listed, and no heading shows, when there are none.
  const duplicates = useMemo(() => {
    if (!ready) return [];
    const out = [];
    const idx = openRowIndex(rows);
    for (const d of sameShopDuplicates(rows, shops)) {
      const product = productsById.get(d.productId) || null;
      // ALL of the division's open rows for the shoe, so the other shop's size is not hidden.
      const all = shops.flatMap((sh) => (idx.get(`${sh}::${d.productId}`) || []).map((r) => ({ ...r, store: r.store || sh })));
      out.push({ productId: d.productId, product, productName: product?.name || d.rows[0].productName || "(name not on file)", rows: all });
    }
    return out.sort((a, b) => String(a.productName).localeCompare(String(b.productName)));
  }, [ready, rows, shops, productsById]);
  // Duplicates sit in their own collapsed bar at the BOTTOM (Junid, 8 Dec
  // 2026: low priority, dealt with as they go); the main list keeps the rest.
  const onRecord = useMemo(() => {
    const seen = new Set(duplicates.map((d) => d.productId));
    return searched.filter((g) => !seen.has(g.productId))
      .map((g) => ({ ...g, rows: g.rows.filter((r) => !closedIds.has(r.rowId)) }))
      .filter((g) => g.rows.length > 0);
  }, [duplicates, searched, closedIds]);
  const shown = found.slice(0, (page + 1) * PAGE);

  // "None in any warehouse" is an answer about the stock AT THE TAP. It stands
  // only while the live cells still say so; the moment either hub can give a
  // pair out, the row and the button come back. (CodeRabbit.)
  const noneAnywhere = (c) => !!tapped[`${store}::${c.productId}`]?.noStock
    && !pickDisplaySourceHub({ product: c.product || { id: c.productId }, hubData, store: shops[0], network }).hub;

  // The Requested list: the stream's answer, plus a tap the stream has not
  // delivered yet (so the row moves the instant the request is written).
  const requestList = useMemo(() => {
    const have = new Set();
    for (const r of requests) {
      if (r.order?.id != null) have.add(String(r.order.id));
      for (const id of r.openIds || []) have.add(id);
    }
    const extra = [];
    for (const [k, v] of Object.entries(tapped)) {
      const i = k.indexOf("::");
      const pid = k.slice(i + 2);
      if (k.slice(0, i) !== store || !v.orderId || have.has(String(v.orderId))) continue;
      extra.push({ productId: pid, state: "requested", order: { id: v.orderId, displayRefillHub: v.hub, createdAt: v.at },
                   dueAtMs: v.at ? Date.parse(v.at) + 15 * 60 * 1000 : null });
    }
    // A tap the stream has not delivered yet replaces any older entry for the
    // same shoe (one row per shoe).
    const tappedPids = new Set(extra.map((e) => e.productId));
    const all = [...extra, ...requests.filter((r) => !tappedPids.has(r.productId))];
    if (!rank) return all;
    // the assistant's search decides for a shoe on file; a request for a shoe not on file falls back to its name
    const needle = q.trim().toLowerCase();
    const at = (r) => (rank.has(r.productId) ? rank.get(r.productId) : Infinity);
    return all.filter((r) => (productsById.get(r.productId)
      ? rank.has(r.productId)
      : String(r.order?.productName || "").toLowerCase().includes(needle))).sort((x, y) => at(x) - at(y));
  }, [requests, tapped, store, q, productsById, rank]);

  const sizesOf = (product) =>
    (Array.isArray(product?.sizes) ? product.sizes : []).map(String).map((x) => x.trim()).filter((x) => x && x !== "_");

  // /orders is store-scoped at the rule layer, so a shop-scoped device cannot
  // see another wall's open requests and must not raise one it cannot fence.
  // A wall with no gated hub raises nothing at all (see the header).
  // A shop-bound device raises only for ITS OWN division (either shop of it): the open-request mirror,
  // read at the tap for the division's key and both shops', is what guards it, not the orders feed.
  const ownDivision = ordersScope && sectionOf(network, ordersScope) !== null && sectionOf(network, ordersScope) !== undefined
    ? divisionRequestKey(sectionOf(network, ordersScope)) : null;
  const canRequest = requestable && (!ordersScope || ownDivision === store);

  // ── WRITES GO THROUGH THE DEVICE OUTBOX (displayOutbox.js) ───────────────
  // The screen changes at once and the sheet closes; the outbox sends in the
  // background with the same store functions, retries when signal returns,
  // and a refusal undoes the change with a toast.
  // A write queued before wallKey existed names only its shop: map it to its division's key.
  const networkRef = useRef(network);
  networkRef.current = network;
  const wallKeyOf = (shop) => { const n = sectionOf(networkRef.current, shop); return n === null || n === undefined ? shop : divisionRequestKey(n); };
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // The uid source is set BEFORE the sender, so the first kick on mount can
  // already send this account's entries (review of #1141).
  useEffect(() => { setOutboxUidSource(() => auth?.currentUser?.uid || null); }, []);
  useEffect(() => setOutboxSender((e) => (e.uid && e.uid !== currentOutboxUid()
    ? { ok: false, message: "offline — waiting for the account that tapped" }   // retryable; never sent as someone else
    : e.kind === "close"
    ? closeDisplayRow({ rows: rowsRef.current, row: e.row, reason: e.reason, via: "wall_walk", detail: { reason: e.reason, store: e.store } })
    : registerDisplayRow({ rows: rowsRef.current, store: e.store, productId: e.productId, productName: e.productName,
                           size: e.size, bookedHub: e.bookedHub ?? null, via: "wall_walk", requests: e.requests || [] }))), []);
  // Products with a write still in the outbox: their record buttons wait, so a
  // close cannot target the row a queued correction is about to replace.
  const [pendingKeys, setPendingKeys] = useState(() => new Set());
  // Only THIS account's entries count (CodeRabbit #1140): another account's
  // unsent write neither shows as pending nor blocks this person's buttons.
  // Re-render on sign-in/out so the pending view follows the account.
  const [uidNow, setUidNow] = useState(() => auth?.currentUser?.uid || null);
  useEffect(() => (typeof auth?.onAuthStateChanged === "function"
    ? auth.onAuthStateChanged((u) => { setUidNow(u?.uid || null); kickOutbox(); })
    : undefined), []);
  useEffect(() => subscribeOutbox(() => {
    const mine = myOutboxEntries();
    setPendingN(mine.length);
    setPendingKeys(new Set(mine.map((e) => `${e.wallKey || wallKeyOf(e.store)}::${e.productId || e.row?.productId}`)));
  }), [uidNow]);
  useEffect(() => {
    const undo = (e) => {
      if (e.kind === "close") setClosedIds((s0) => { const n = new Set(s0); n.delete(e.row?.rowId); return n; });
      else setOptimistic((o) => { const k = `${e.wallKey || wallKeyOf(e.store)}::${e.productId}`; if (o[k]?.entryId !== e.id) return o; const n = { ...o }; delete n[k]; return n; });
    };
    const offReject = onOutboxReject((e, msg) => {
      undo(e);
      flash("err", `${e.productName || e.row?.productName || "Display"}: not saved — ${msg}`);
    });
    const offSent = onOutboxSent((e, res) => {
      // A register is echoed into the local copy (pendingWrites); a close is
      // not, so its row stays hidden — a closed row id never reopens.
      if (e.kind !== "close") undo(e);
      if (res?.warning) flash("err", res.warning);
    });
    return () => { offReject(); offSent(); };
  }, []);

  const onWall = (candidate, size, existingRow = null) => {
    setNote(null); setActing(null);
    // The hub that HOLDS the picked size — not a hub the operator guessed at.
    // For a correction the row keeps the hub it already had, including null.
    const bookedHub = existingRow ? (existingRow.bookedHub ?? null) : hubForSize(candidate, size);
    const productName = candidate.productName || candidate.product?.name || "";
    // The record keeps a shop (the tills and sale triggers read it): the shop that has had a record for
    // this shoe, else the division's first. A correction keeps its own row's shop.
    const shop = registerShopFor(division, rowsRef.current, candidate.productId, existingRow);
    // S129: registering closes every open display request for the shoe at this wall (the warehouse must not send a pair
    // for a display that is already there) — the stream's, the open-request mirror's, and a tap it has not delivered yet.
    const toClose = openRequestsToClose(requestOrders, { division: division.n, productId: candidate.productId, network });
    const tp = tapped[`${store}::${candidate.productId}`];
    if (tp?.orderId && !toClose.some((r) => r.id === String(tp.orderId)) && !requestOrders.some((o) => String(o.id) === String(tp.orderId))) toClose.push({ id: String(tp.orderId), createdAt: tp.at || null, destShop: null });
    const e = enqueueDisplayWrite({ kind: "register", store: shop, wallKey: store, productId: candidate.productId, productName, size, bookedHub, requests: toClose });
    if (!existingRow) setOptimistic((o) => ({ ...o, [`${store}::${candidate.productId}`]: { size, entryId: e.id } }));
    setNote({ tone: "ok", text: `${productName} · size ${formatSize(size)} is on ${division.label}'s record. No stock moved.` });
    return true;
  };

  // ── LABEL PRINT IN THE DISPLAY CHECK (Junid, 8 Dec 2026) ─────────────────
  // The Print Labels label (name · price · barcode) through the same printer
  // path. Fire-and-forget: the printer is opened inside the tap (Bluetooth
  // needs the gesture), the record write never waits for it, and a print
  // failure only shows a toast — it never undoes a confirm.
  const firePrint = (print, product) => {
    print(product).then(
      (res) => flash("ok", res.unconfirmed
        ? `Label sent to ${res.routeLabel || "the printer"} · ${product.name}`
        : `Label printed · ${product.name}`),
      (e) => flash("err", `Label did not print: ${String(e?.message || e)}`),
    );
  };
  const printNow = (product) => { setActing(null); firePrint(startLabelPrint(), product); };
  const confirmAndPrint = (candidate, size, existingRow = null) => {
    const print = startLabelPrint();          // inside the tap (Bluetooth needs the gesture)
    const product = candidate.product;
    if (onWall(candidate, size, existingRow) && product) firePrint(print, product);
  };
  // A plain function, not a component: a component declared in render would
  // remount on every stream update and lose the picked size.
  const printPicker = (product, productId) => (
    <SizePicker sizes={sizesOf(product)} busy={busy === productId}
                title="Which size is on the wall?"
                note="Confirm the size, then the label prints. Nothing is recorded."
                confirmLabel="Print label"
                onPick={() => printNow(product)}
                onCancel={() => setActing(null)} />
  );

  const notOnWall = async (candidate) => {
    // The button is disabled when this is false; the handler refuses as well,
    // so no path from this screen raises a request for a wall without one.
    if (!canRequest) return;
    setBusy(candidate.productId); setNote(null);
    const key = `${store}::${candidate.productId}`;
    const res = await raiseDivisionDisplayRequest({
      orders: requestOrders, division, hubData, network,
      product: candidate.product || { id: candidate.productId, name: candidate.productName },
    });
    setBusy(null);
    if (res.ok) {
      setTapped((t) => ({ ...t, [key]: { orderId: res.orderId, hub: res.hub, at: res.order?.createdAt || null } }));
      setNote({ tone: res.warning ? "err" : "ok",
        text: res.warning || `${candidate.productName}: display requested from ${labelFor(res.hub)} — order #${res.orderId}. The picker chooses the size when they send it.` });
    } else if (res.noStock) {
      setTapped((t) => ({ ...t, [key]: { noStock: true } }));
      setNote({ tone: "err", text: `${candidate.productName}: none in any warehouse. Nothing was requested.` });
    } else if (res.already) {
      if (res.orderId) setTapped((t) => ({ ...t, [key]: { orderId: res.orderId, hub: null, at: null } }));
      setNote({ tone: "ok", text: `${res.message} It stays on the list under Requested.` });
    } else {
      setNote({ tone: "err", text: res.message });
    }
  };

  const closeRow = (row, reason) => {
    setNote(null); setActing(null);
    enqueueDisplayWrite({ kind: "close", store: row.store || shops[0], wallKey: store, row, reason, productName: row.productName || "" });
    setClosedIds((s0) => new Set(s0).add(row.rowId));
    setNote({ tone: "ok", text: `Closed the size ${formatSize(rowSizeText(row))} record. No stock moved.` });
  };

  // One card for a shoe already on the record — the main list and the
  // duplicates bar share it, so the buttons work the same in both.
  const recordCard = (g) => (
        <div key={`r-${g.productId}`} style={sheet.card}>
          <Thumb p={g.product} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={sheet.name}>{g.productName}</div>
            <div style={sheet.meta}>
              {g.rows.map((r) => <span key={r.rowId} style={sheet.pill}>Size {formatSize(rowSizeText(r))}</span>)}
              {g.rows.length > 1 && new Set(g.rows.map((r) => r.store)).size > 1
                ? `registered at ${[...new Set(g.rows.map((r) => labelFor(r.store)))].join(" and ")} — close the one that is not there`
                : g.rows.length > 1
                ? "more than one record — close the ones that are not there"
                : g.rows[0].openedVia === "send"
                  ? `on the record · sent${g.rows[0].bookedHub ? ` from ${labelFor(g.rows[0].bookedHub)}` : ""} at ${hhmm(g.rows[0].openedAt)}`
                  : "on the record"}
            </div>
            {acting === `fix-${g.productId}` ? (
              <SizePicker sizes={sizesOf(g.product)} busy={busy === g.productId}
                          title="Which size is actually on the wall?"
                          note={`The record says ${g.rows.map((r) => formatSize(rowSizeText(r))).join(", ")}. Picking replaces it. No stock moves.`}
                          confirmLabel="Register"
                          altLabel={g.product ? "Confirm + print label" : null}
                          onAltPick={(sz) => confirmAndPrint({ productId: g.productId, productName: g.productName, product: g.product, sizes: [] }, sz, g.rows[0])}
                          onPick={(sz) => onWall({ productId: g.productId, productName: g.productName, product: g.product, sizes: [] }, sz, g.rows[0])}
                          onCancel={() => setActing(null)} />
            ) : acting === `print-${g.productId}` && g.product ? (
              printPicker(g.product, g.productId)
            ) : (
              <div style={sheet.row}>
                <button style={sheet.btn()} disabled={!!busy || pendingKeys.has(`${store}::${g.productId}`)} onClick={() => setActing(`fix-${g.productId}`)}>Different size</button>
                {g.rows.map((r) => (
                  <button key={r.rowId} style={sheet.btn()} disabled={!!busy || pendingKeys.has(`${store}::${g.productId}`)}
                          onClick={() => closeRow(r, "returned")}>
                    {g.rows.length > 1 ? `Not there — size ${formatSize(rowSizeText(r))}${new Set(g.rows.map((x) => x.store)).size > 1 ? ` (${labelFor(r.store)})` : ""}` : "Not on the wall any more"}
                  </button>
                ))}
                <button style={sheet.btn()} disabled={!!busy || !g.product}
                        onClick={() => setActing(`print-${g.productId}`)}>Print label</button>
                <HistoryToggle row={g.rows[0]} />
              </div>
            )}
          </div>
        </div>
  );

  return (
    <div style={sheet.page}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={sheet.h1}>Display Registration</h1>
          <div style={sheet.sub}>What is standing on the wall, and what is not.</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <button onClick={onOpenLabels} style={{ ...sheet.btn(), padding: "8px 14px" }}>Labels</button>
          <button onClick={onExit} style={{ ...sheet.btn(), padding: "8px 14px", color: DIM }}>Exit</button>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <button type="button" style={sheet.bar} aria-expanded={storeMenu}
                onClick={() => STORES.length > 1 && setStoreMenu((o) => !o)}>
          <span>{division.label}{pendingN > 0 && (
            <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 500, color: DIM }}>
              <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 7, background: ACCENT, marginRight: 5 }} />
              {pendingN} pending
            </span>
          )}</span>
          {STORES.length > 1 && <span style={{ color: DIM }}>{storeMenu ? "▴" : "▾"}</span>}
        </button>
        {storeMenu && (
          <div style={sheet.menu} role="listbox">
            {DIVISIONS.map((d) => (
              <button key={d.key} type="button" role="option" aria-selected={store === d.key} style={sheet.menuItem(store === d.key)}
                      onClick={() => { setStore(d.key); setStoreMenu(false); setActing(null); setNote(null); setPage(0); }}>
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <input value={qInput} onChange={(e) => setQInput(e.target.value)}
             placeholder="Search a shoe or barcode…" style={sheet.search} />

      {note && <div style={sheet.note(note.tone)}>{note.text}</div>}

      {!ready && <div style={sheet.empty}>Loading…</div>}

      {/* ── REQUESTED — in flight to this wall, and sent in the last day ───── */}
      {ready && requestList.length > 0 && (
        <button type="button" style={sheet.bar} aria-expanded={reqOpen || !!q.trim()} onClick={() => setReqOpen((o) => !o)}>
          <span>{`Requested for ${division.label} · ${requestList.length}`}</span>
          <span style={{ color: DIM }}>{reqOpen || q.trim() ? "▾" : "▸"}</span>
        </button>
      )}
      {ready && (reqOpen || !!q.trim()) && requestList.map((r) => {
        const p = productsById.get(r.productId);
        return (
          <div key={`q-${r.productId}`} style={sheet.card}>
            <Thumb p={p} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={sheet.name}>{p?.name || r.order?.productName || r.productId}</div>
              <div style={{ ...sheet.meta, color: r.state === "sent" ? GOOD : r.state === "depleted" ? BAD : DIM }}>
                {requestLine(r)}{r.order?.id ? ` · #${r.order.id}` : ""}
              </div>
              {r.openIds?.length > 1 && (
                <div style={{ ...sheet.meta, color: BAD }}>
                  {`${r.openIds.length} open requests for this wall (${r.openIds.map((id) => `#${id}`).join(", ")}) — send one; mark the others Stock Depleted.`}
                </div>
              )}
              {/* S129: a shoe with a request in flight can still be on the wall. Same size pick and same write as the
                  missing list; registering also closes this shoe's open request(s). */}
              {isAdmin && r.state === "requested" && (acting === `req-${r.productId}` ? (
                <SizePicker sizes={sizesOf(p)} busy={busy === r.productId}
                            title="Which size is on the wall?"
                            note="Nothing is chosen for you — pick the size you are looking at. No stock moves. This also closes its open display request."
                            confirmLabel="Register"
                            onPick={(sz) => onWall({ productId: r.productId, productName: p?.name || r.order?.productName || "", product: p, sizes: candidates.find((c) => c.productId === r.productId)?.sizes
                              || (r.order?.displayRefillHub ? sizesOf(p).map((x) => ({ sizeKey: stockSizeKey(x), hub: r.order.displayRefillHub })) : []) }, sz)}
                            onCancel={() => setActing(null)} />
              ) : (
                <div style={sheet.row}>
                  <button style={sheet.btn("primary")} disabled={!!busy || pendingKeys.has(`${store}::${r.productId}`)} onClick={() => setActing(`req-${r.productId}`)}>On the wall</button>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* ── ALREADY ON THE RECORD ─────────────────────────────────────────── */}
      {ready && onRecord.map(recordCard)}

      {/* ── NOT ON THE RECORD — the walk ──────────────────────────────────── */}
      {ready && shown.map((c) => (
        <div key={c.productId} style={sheet.card}>
          <Thumb p={c.product} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={sheet.name}>{c.productName}</div>
            <div style={sheet.meta}>
              {c.zeroStock
                ? "none in the warehouse · no display record here"
                : noneAnywhere(c)
                ? "none in any warehouse — nothing to send"
                : `${c.hubUnits} in the warehouse · no display record here`}
            </div>
            {acting === c.productId ? (
              <SizePicker sizes={sizesOf(c.product)} busy={busy === c.productId}
                          title="Which size is on the wall?"
                          note="Nothing is chosen for you — pick the size you are looking at. No stock moves."
                          confirmLabel="Register"
                          altLabel={c.product ? "Confirm + print label" : null}
                          onAltPick={(sz) => confirmAndPrint(c, sz)}
                          onPick={(sz) => onWall(c, sz)}
                          onCancel={() => setActing(null)} />
            ) : acting === `print-${c.productId}` && c.product ? (
              printPicker(c.product, c.productId)
            ) : (
              <div style={sheet.row}>
                <button style={sheet.btn("primary")} disabled={!!busy} onClick={() => setActing(c.productId)}>On the wall</button>
                <button style={sheet.btn()} disabled={!!busy || !canRequest || noneAnywhere(c) || !!c.zeroStock}
                        title={canRequest ? "" : requestable
                          ? `Switch to ${division.label} on that device to request for this wall.`
                          : `Display requests are not switched on for ${division.label}.`}
                        onClick={() => notOnWall(c)}>Not on the wall</button>
                <button style={sheet.btn()} disabled={!!busy || !c.product}
                        onClick={() => setActing(`print-${c.productId}`)}>Print label</button>
              </div>
            )}
          </div>
        </div>
      ))}

      {ready && found.length > shown.length && (
        <button style={{ ...sheet.btn(), width: "100%", marginTop: 12 }} onClick={() => setPage((p) => p + 1)}>
          Show {Math.min(PAGE, found.length - shown.length)} more
        </button>
      )}

      {ready && !shown.length && !onRecord.length && !(q.trim() && requestList.length) && (
        <div style={sheet.empty}>
          {q
            ? "Nothing matches that here."
            : `Every shoe in the warehouse already has a display record for ${division.label}. Search to correct one.`}
          {!q && (
            <div style={{ marginTop: 10, color: "rgba(245,246,248,.24)" }}>
              This list shows the shoes the warehouse holds. Type a name or the barcode to find any other sneaker, even one with no warehouse stock.
            </div>
          )}
        </div>
      )}

      {/* ── MORE THAN ONE RECORD — a muted, collapsed bar at the bottom ───── */}
      {ready && duplicates.length > 0 && (
        <button type="button" style={{ ...sheet.bar, marginTop: 22, color: DIM }} aria-expanded={dupOpen}
                onClick={() => setDupOpen((o) => !o)}>
          <span>{`${duplicates.length === 1 ? "1 shoe" : `${duplicates.length} shoes`} with duplicate records`}</span>
          <span>{dupOpen ? "▾" : "▸"}</span>
        </button>
      )}
      {ready && dupOpen && duplicates.length > 0 && (
        <div style={{ ...sheet.meta, marginTop: 8 }}>Keep the true size, close the rest.</div>
      )}
      {ready && dupOpen && duplicates
        .map((g) => ({ ...g, rows: g.rows.filter((r) => !closedIds.has(r.rowId)) }))
        .filter((g) => g.rows.length > 0).map(recordCard)}

      {toast && (
        <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)",
                                    bottom: "calc(18px + env(safe-area-inset-bottom, 0px))", zIndex: 50,
                                    padding: "9px 14px", borderRadius: 11, fontSize: 13, maxWidth: "88vw",
                                    background: toast.tone === "err" ? "#2a1414" : "#10241a",
                                    color: toast.tone === "err" ? BAD : GOOD, border: LINE }}>
          {toast.text}
        </div>
      )}

      {!isAdmin && <div style={{ ...sheet.empty, paddingTop: 24 }}>Registering is admin-only.</div>}
    </div>
  );
}
