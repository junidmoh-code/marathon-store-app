// ─── ENGINE of DisplayRegistrationView.jsx ───
// Moved out of DisplayRegistrationView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDisplayWallEngine: registering what is on the wall
// makeRequestedOnWall: a requested shoe that is on the wall after all
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { unregisteredAcrossHubs, hubForSize, filterCandidates, zeroStockSearchCandidates, registeredDisplays, rowSizeText, openRowIndex } from "./displayRowCore";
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
import { productIsDisplayShoe, buildDisplayAssistant, displayAssistantIds } from "./displayShoe";
import { codeMatchesQuery, numberRank } from "../../utils/productSearch";
import { displayStores, displayHubsForStore } from "./hubCleanupCore";
import { useMySections } from "../../utils/useMySections";
import { sectionOf } from "../../utils/networkRegistry";
import { isDeactivated } from "../../utils/deactivation";
import { labelFor } from "./locations";
import { formatSize } from "../../utils/sizeLabel";
import { stockSizeKey } from "../../utils/sizeKey";
import { SizePicker } from "./displayRowUi";
import { startLabelPrint } from "./productLabel";
import { enqueueDisplayWrite, setOutboxSender, subscribeOutbox, onOutboxReject, onOutboxSent, myOutboxEntries, setOutboxUidSource, currentOutboxUid, kickOutbox } from "./displayOutbox";
import { auth } from "../../firebase";

/*@lift core1*/

// THE WALLS COME FROM THE NETWORK REGISTRY: every shop — Marathon PE, Trophy,
// Marathon Pine and Concrete on the seed (Junid, 7 Nov 2026). A wall's hubs
// are the gated hubs on ITS side of the section wall (Hub 1 and Hub 2 for
// Marathon PE and Trophy, Hub 3 for Pine and Concrete). "Not on the wall" raises
// a display request to that hub, onto the same Display Refill card (Junid asked
// for this on 9 Nov 2026). A wall with no gated hub — its hub switched out of
// service on the Network card — is walked against the hubs that feed it
// (displayHubsForStore), for looking and recording only. Pinned by
// displayWallPineConcrete.render.test.jsx.
const PAGE = 30;/*@end core1*/

export {
  PAGE,
};

export function useDisplayWallEngine({ products = [], orders = [], ordersScope = null, onExit, onOpenLabels }) {/*@lift useDisplayWallEngine*/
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
          // A DEACTIVATED line is never offered a new display; SHOES ONLY (productIsDisplayShoe).
          predicate: (p) => productIsDisplayShoe(p) && !isDeactivated(p),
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
  // SAME QUERY, SAME SHOES AS THE ASSISTANT'S SNEAKERS TAB (Junid, 20 Dec 2026): the typed search is the assistant's own
  // (assistantTextSearch) run over the assistant's own pool for this wall; whatever it finds, the card finds. The card's
  // own name/code match above stays first; the assistant's extra hits (a typo, a fuzzy name, a brand) follow.
  const assistantCtx = useMemo(() => buildDisplayAssistant({ products, hubPair: HUB_PAIR, isDeactivated }), [products, HUB_PAIR]);
  const assistantIds = useMemo(() => displayAssistantIds(assistantCtx, q), [assistantCtx, q]);
  const codeHit = useCallback((p) => codeMatchesQuery(p, q) || !!(assistantIds && assistantIds.has(p.id)), [q, assistantIds]);
  // S129 follow-up: typing also reaches the active sneakers of this wall whose hub stock is ZERO (the last pair on the wall),
  // listed after the stocked ones; they register exactly the same way and move no stock.
  const zeroStock = useMemo(() => {
    if (!ready || !q.trim()) return [];
    const onRecord = new Set();
    for (const key of openRowIndex(rows).keys()) {
      const i = key.indexOf("::");
      if (shops.some((sh) => key.slice(0, i) === sh)) onRecord.add(key.slice(i + 2));
    }
    return zeroStockSearchCandidates({ products, candidates, q, alsoMatch: codeHit, hubs: HUB_PAIR, skipIds: onRecord,
      isFootwear: productIsDisplayShoe, isDeactivated });
  }, [ready, q, products, candidates, codeHit, HUB_PAIR, rows, shops]);
  const found = useMemo(
    () => {
      const keep = (c) => !requestedIds.has(c.productId) && !optimistic[`${store}::${c.productId}`];
      const stocked = filterCandidates(candidates, { q, alsoMatch: codeHit }).filter(keep);
      // the exact label number first, whichever list it is in; then stocked before zero-stock
      return [...stocked, ...zeroStock.filter(keep)]
        .map((c, i) => [c, i]).sort((a, b) => numberRank(b[0].product, q) - numberRank(a[0].product, q) || a[1] - b[1]).map((x) => x[0]);
    },
    [candidates, q, codeHit, requestedIds, optimistic, store, zeroStock]
  );
  const searched = useMemo(
    () => (ready
      ? mergeRegistered(shops.map((sh) => registeredDisplays({ rows, store: sh, productsById, q, alsoMatch: codeHit })
          .filter((g) => !g.product || productIsDisplayShoe(g.product))), shops)
      : []),
    [ready, rows, shops, productsById, q, codeHit]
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
    const needle = q.trim().toLowerCase();
    return needle
      ? all.filter((r) => {
          const p = productsById.get(r.productId);
          return String(p?.name || r.order?.productName || "").toLowerCase().includes(needle) || (p && codeHit(p));
        })
      : all;
  }, [requests, tapped, store, q, productsById, codeHit]);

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
  };/*@end useDisplayWallEngine*/
  return {
    permRecord, isSuperAdmin, isAdmin, network, canSee, DIVISIONS, STORES, storePick, setStore, division, shops, store, GATED_PAIR, requestable,
    HUB_PAIR, qInput, setQInput, q, setQ, page, setPage, acting, setActing, busy, setBusy, note, setNote, storeMenu, setStoreMenu, reqOpen, setReqOpen,
    dupOpen, setDupOpen, optimistic, setOptimistic, closedIds, setClosedIds, pendingN, setPendingN, toast, setToast, toastTimer, flash, tapped,
    setTapped, rows, rowsLoaded, hub1, hub2, productsById, productsByIdObj, openIndex, requestOrders, requests, requestedIds, hubData, ready, candidates,
    assistantCtx, assistantIds, codeHit, zeroStock, found, searched, duplicates, onRecord, shown, noneAnywhere, requestList, sizesOf, ownDivision,
    canRequest, networkRef, wallKeyOf, rowsRef, pendingKeys, setPendingKeys, uidNow, setUidNow, onWall, firePrint, printNow, confirmAndPrint,
    printPicker, notOnWall, closeRow,
  };
}

export function makeRequestedOnWall({ onWall, r, p, candidates, sizesOf }) {
  return /*@lift makeRequestedOnWall*/(sz) => onWall({ productId: r.productId, productName: p?.name || r.order?.productName || "", product: p, sizes: candidates.find((c) => c.productId === r.productId)?.sizes
                              || (r.order?.displayRefillHub ? sizesOf(p).map((x) => ({ sizeKey: stockSizeKey(x), hub: r.order.displayRefillHub })) : []) }, sz)/*@end makeRequestedOnWall*/;
}
