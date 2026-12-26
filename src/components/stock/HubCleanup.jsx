// ─── HUB STOCK CLEANUP — the combined Display Register + Hub Sneaker Count ────
// ONE card, one module, three passes over a hub's sneakers (owner spec
// 2026-08-06). Phone-first: this is used standing in a warehouse, at speed, by
// five people in parallel — so the size picker dominates, hit areas are big,
// and every flow is one decision per screen.
//
//   REGISTER (pass one)  FIND the shoe first — name search or the not-yet-
//                        registered list (a barcode scan is only an optional
//                        shortcut; nothing is created, every shoe already has
//                        a product record). One panel then captures TWO facts
//                        in ONE save: the style number off the label INSIDE
//                        the tongue (readStyleCodeLabel OCR or typed), and the
//                        size on display. The unit is ADDED to the hub's
//                        quantity — a `received` movement through
//                        applyMovement with a deterministic id (idempotent).
//   COUNT (pass two)     Scan-first stock count. Scan → confirm quantity →
//                        continue. A scan nothing owns is NOT an error — it is
//                        how we learn the item was never registered; it goes to
//                        its own calm list. Writes reuse the proven
//                        hubCountStore fences (confirm / adjust / flag).
//   LEFTOVERS            Everything holding stock at this hub that was never
//                        seen on the floor — one bold card per product, every
//                        location's quantity, and a Merge action.
//
// SCOPE: every hub in the network registry (cleanupHubs) — Hub 1, Hub 2 and
// Hub 3 on the seed (Junid, 7 Nov 2026). A display's shop is one of the shops
// its hub feeds (displayStoresForHub): Hub 3's are Marathon Pine and Concrete.
//
// READ MODEL: one-shot get()s, frozen into state, same as HubSneakerCount. The
// catalogue arrives as a prop (already filtered of merged-away products at the
// useProducts chokepoint).

import { SheetBack, useInnerBack } from "../sky/innerBack.js";
import { useKept, useOnChange } from "../sky/wayBack.js";
import { useOpenAtTop } from "../sky/openAtTop.js";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy } from "../../update/updateChecker";
import { searchProducts } from "../../utils/productSearch";
import { SizeTag } from "../SizeTag.jsx";
import { FONT, BG, CARD, BORDER, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, bBlue, bGray, bGhost, input, tabOn, tabOff } from "./ui";
import { Toast } from "./widgets";
import { labelFor } from "./locations";
import { installBarcodeListener, subscribeBarcode } from "./barcodeListener";
import { canAdjustHubCount } from "../../config/hubSneakerCount";
import { httpsCallable } from "../../utils/callable.js";
import { functions } from "../../firebase";
import { formatStyleCodeForDisplay, normaliseStyleCode } from "../../utils/styleCode";
import { perSizeAutoCandidate } from "../../utils/perSizeStyleCode";
import { buildLinkSuggestions, codeSuggestions, TIER_SCORES } from "../../utils/linkSuggestions";
import { isMergedAway } from "../../utils/mergedProducts";
import { listLocations, TRANSIT_ID } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import {
  cleanupHubs, isCleanupHub, cleanupHubLabel, resolveCleanupScan, openDuplicateFor,
  buildLeftovers, buildFinishedLines, buildUnregisteredElsewhere, buildDeactivatedRows, locationsHolding, registrationProgress, realSizes,
  registerPanelFor, styleStepSatisfied, styleCodeOwners, collisionQuestion,
  STYLE_SKIP_REASONS, countPanelFor, resolveStyleNumber, registerSearchPool,
  displayStoresForHub, displayStoreLabel,
  labelTokenSet, mergeTokenCandidates,
} from "./hubCleanupCore";
import {
  loadRegister, loadUnresolved, registerDisplayUnit, addExtraDisplayUnit,
  recordUnresolvedScan, lookupBarcode, loadAllStock, loadDuplicateCandidates,
  fetchProductFollowingMerge, lookupStyleClaim, matchLabelAlias, addLabelAlias,
  answerStyleCodeSibling, lookupCodeAlias, resolveAnyCodes, recordLabelCodes, unresolvedScanKey,
  fetchColourwayAnswers, recordColourwayAnswer, deactivateProduct, reactivateProduct,
} from "./hubCleanupStore";
import { deactivationLine } from "../../utils/deactivation.js";
import { buildTwinIndex, suggestTwin } from "./duplicateGroups.js";
import { allRegisteredSiblings, claimOwnerIds } from "../../utils/styleCodeSiblings";
import {
  extractDominantColours, orderByColourAffinity, selectByColourAffinity, matchColourwayAnswers,
} from "../../utils/dominantColours";
import {
  loadHubStock, openOrResumeSession, loadCounted, publishSessionTotal,
  confirmCell, adjustCell, flagCell, useLocationRegistryOnce, rememberHub, rememberedHub,
} from "./hubCountStore";
import { isCountableSizeKey, isCountableCellKey, isOneSizeCountable, countsAllCategories, ALL_CATEGORY_COUNT_HUBS, cellKey, sizeLabelOf, recordIsCurrent } from "./hubCountCore";
import { loadOffShelfSources, offShelfForCell, expectedOnShelf } from "./offShelf";
import { loadDisplaySlots } from "./displaySlots";
import { stockSizeKey } from "../../utils/sizeKey";
import CameraScanner from "./CameraScanner.jsx";
import { productIsFootwear } from "../../utils/footwearLine";
import CandidateCards from "../shared/CandidateCards.jsx";
import IdentityLine from "../shared/IdentityLine.jsx";
import { identityFor } from "../../utils/labelIdentity";
import { useLabelIdentity, invalidateIdentity, noteRegistered } from "../../utils/labelIdentityStore";
import { TongueLabelReader } from "./TongueLabelReader.jsx";
import MergeProducts from "./MergeProducts.jsx";
import HubSneakerCount from "./HubSneakerCount.jsx";
import { CountModeToggle } from "./CountModeToggle.jsx";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";

const qtyOf = (cell) => (cell && typeof cell.qty === "number" ? cell.qty : 0);

// The SHOP codes a product carries — the printed sticker and the SKU, not the
// manufacturer's label number. A leftover has no label identity by definition,
// but it may well have one of these, and it is the only string on the card an
// operator can carry to the merge search.
function shopCodesOf(product) {
  const out = [];
  for (const v of [product && product.barcode, product && product.sku, product && product.printedBarcode]) {
    const s = v == null ? "" : String(v).trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}


// ─── Shared bits ─────────────────────────────────────────────────────────────

function Photo({ product, size = 96, radius = 14, full = false }) {
  const empty = <div style={{ width: size, height: size, borderRadius: radius, background: "rgba(120,150,255,.08)",
                         display: "flex", alignItems: "center", justifyContent: "center", fontSize: size / 3, flexShrink: 0 }}>👟</div>;
  return <PrimaryPhoto product={product} fallback={empty} size={full ? "full" : "thumb"}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
              style={{ width: size, height: size, objectFit: "cover", borderRadius: radius, flexShrink: 0,
                       border: "1px solid rgba(255,255,255,.1)" }} />;
}

// The DOMINANT size picker — the one control the operator must never miss.
function SizeGrid({ sizes, chosen, onPick, marks = {}, disabled }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 10 }}>
      {sizes.map((s) => {
        const active = chosen === s;
        const mark = marks[s];
        return (
          <button key={s} type="button" disabled={disabled} onClick={() => onPick(s)}
            style={{ minHeight: 64, borderRadius: 14, cursor: "pointer", position: "relative",
                     fontSize: 22, fontWeight: 900, fontFamily: FONT, letterSpacing: "-0.01em",
                     background: active ? "rgba(74,222,128,.22)" : "rgba(74,127,255,.13)",
                     border: active ? "2px solid rgba(74,222,128,.9)" : "2px solid rgba(74,127,255,.45)",
                     color: active ? "#B7F0CC" : "#D7E3FF" }}>
            <SizeTag size={s} />
            {mark != null && (
              <span style={{ position: "absolute", top: 5, right: 7, fontSize: 10.5, fontWeight: 800, color: GREEN }}>{mark}</span>
            )}
          </button>
        );
      })}
      {sizes.length === 0 && (
        <div style={{ gridColumn: "1/-1", fontSize: 13, color: AMBER }}>This product has no sizes on record.</div>
      )}
    </div>
  );
}

function BigButton({ children, onClick, tone = "blue", disabled, style }) {
  const tones = {
    blue: { background: "rgba(74,127,255,.18)", border: "2px solid rgba(74,127,255,.55)", color: "#D7E3FF" },
    green: { background: "rgba(74,222,128,.18)", border: "2px solid rgba(74,222,128,.6)", color: "#B7F0CC" },
    ghost: { background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.75)" },
    red: { background: "rgba(248,113,113,.14)", border: "2px solid rgba(248,113,113,.5)", color: "#FFC9C9" },
  };
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      style={{ width: "100%", minHeight: 58, borderRadius: 15, fontSize: 17, fontWeight: 800, fontFamily: FONT,
               cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
               ...tones[tone], ...style }}>
      {children}
    </button>
  );
}

// ─── THE EXIT FOR A LEFTOVER — MERGE FIRST, DEACTIVATE SECOND ────────────────
// (Owner spec 2026-09-05, BUILD 2.) Every leftovers card — INCLUDING the
// zero-stock ones, which used to offer Deactivate and nothing else — offers
// both exits, in this order and no other:
//
//   MERGE is primary. When a twin exists it is strictly better: the bad NAME
//   leaves the system and the loser's barcodes are repointed onto the survivor,
//   so a scan of the old sticker still finds the shoe. Deactivating instead
//   leaves that name in the catalogue forever.
//
//   DEACTIVATE is the fallback, for a line with no twin — the honest end of a
//   product that simply finished.
//
// Nothing about a merge requires the loser to hold units: the server plans zero
// cells, moves nothing, repoints the barcodes and marks the loser mergedInto.
// (functions/lib/product-merge.cjs — no quantity precondition anywhere.)
//
// THE TWIN ROW, when one is known, is the whole point: the candidate's PHOTO,
// its name, its stock and why it was nominated, as ONE TAP that opens the merge
// screen with both sides already chosen. It is never a merge — the merge screen
// still shows the plan and still asks. `Choose another…` stays right beside it,
// because a photo the operator does not recognise must never be the only door.
function LeftoverExits({ product, twin, busy, onMerge, onDeactivate }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
      {twin && (
        <button type="button" disabled={busy} onClick={() => onMerge(product, twin.product)}
          style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left",
                   padding: 10, borderRadius: 15, fontFamily: FONT, cursor: busy ? "not-allowed" : "pointer",
                   opacity: busy ? 0.45 : 1, background: "rgba(74,127,255,.13)",
                   border: "2px solid rgba(74,127,255,.55)", color: "#D7E3FF" }}>
          <Photo product={twin.product} size={56} radius={12} />
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: "block", fontSize: 12, fontWeight: 800, letterSpacing: ".04em", color: BLUE_L }}>
              ⇄ MERGE INTO THIS ONE
            </span>
            <span style={{ display: "block", fontSize: 15, fontWeight: 800, color: "#fff", lineHeight: 1.25, marginTop: 2 }}>
              {twin.product.name}
            </span>
            <span style={{ display: "block", fontSize: 11.5, color: GRAY, marginTop: 2 }}>
              {twin.units > 0 ? `holds ${twin.units} unit${twin.units === 1 ? "" : "s"} · ` : "holds no stock · "}
              {twin.reason}
            </span>
          </span>
        </button>
      )}
      <BigButton tone="blue" disabled={busy} onClick={() => onMerge(product, null)}
                 style={twin ? { minHeight: 46, fontSize: 15 } : undefined}>
        {twin ? "⇄ Choose another product to merge into…" : "⇄ Merge into another product…"}
      </BigButton>
      <BigButton tone="ghost" disabled={busy} onClick={() => onDeactivate(product)}
                 style={{ minHeight: 46, fontSize: 15 }}>
        ⏸ Deactivate — finished line, stop refills &amp; ordering
      </BigButton>
    </div>
  );
}

// One overlay to rule the flow: everything for the tapped product happens HERE —
// scan result, size, quantity, photo — never as a separate step at the bottom
// of the screen (the defect this rebuild removes).
function Panel({ title, onClose, busy = false, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, background: "#05070C", overflowY: "auto",
                  fontFamily: FONT, color: "#fff", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}><SheetBack onClose={onClose} can={!busy} />
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 60px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0 14px" }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: BLUE_L, letterSpacing: ".02em" }}>{title}</div>
          <button type="button" onClick={onClose}
            style={{ ...bGhost, padding: "10px 18px", fontSize: 14, borderRadius: 12 }}>✕ Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ─── The module ──────────────────────────────────────────────────────────────

// The card's hubs: every registry hub (cleanupHubs — Hub 3 included since
// 7 Nov 2026), plus every all-category count hub, which today adds nothing
// new (#858 added Hub 3 here before cleanupHubs offered it). Hub 3 opens on
// the Count tab.
const countCardHubs = () => [...new Set([...cleanupHubs(), ...ALL_CATEGORY_COUNT_HUBS])];
const isCountCardHub = (h) => isCleanupHub(h) || countsAllCategories(h);

export default function HubCleanup({ products = [], actorRole, viewer, onExit }) {
  const registry = useLocationRegistryOnce();
  const [hub, setHubRaw] = useState(() => {
    const h = rememberedHub();
    return isCountCardHub(h) ? h : "";
  });
  const [tab, setTab] = useKept("HubCleanup.tab", () => (countsAllCategories(rememberedHub()) ? "count" : "register"));
  useOpenAtTop(tab);
  const setHub = useCallback((id) => { rememberHub(id); setHubRaw(id); if (countsAllCategories(id)) setTab("count"); }, []);

  const [busy, setBusy] = useState(false);
  useInnerBack(hub ? () => setHub("") : null, "Hubs", { can: !busy }); // inside a hub, Back goes to the choice of hubs first
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const flash = useCallback((kind, text, ms = 4000) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ kind, text });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  // ── Frozen one-shot data for the chosen hub ────────────────────────────────
  const [hubStock, setHubStock] = useState(null);       // /stock/{hub}, raw encoded keys
  const [registered, setRegistered] = useState({});
  const [unresolved, setUnresolved] = useState({});
  const [duplicates, setDuplicates] = useState({});
  const [session, setSession] = useState(null);
  const [counted, setCounted] = useState({});
  const [allStock, setAllStock] = useState(null);       // lazy — Leftovers / Merge only
  // Off-shelf sources (offShelf.js): display slots, legacy register rows, ready
  // orders, the layby blind-spot count. Loaded when the count session opens and
  // frozen like the stock snapshot; the SLOT half is re-read per cell inside
  // CountPanel so a display changing size mid-count is read at its CURRENT size.
  // A FAILED load blocks counting (never a silent booked-totals fallback) and
  // the panel offers this retry.
  const [offSources, setOffSources] = useState(null);
  const [offError, setOffError] = useState("");
  const loadOffShelf = useCallback((forHub) => {
    setOffError("");
    loadOffShelfSources(forHub, new Map((products || []).map((p) => [p?.id, p])))
      .then((src) => setOffSources(src))
      .catch((err) => setOffError(String(err?.message || err)));
    // products identity churns with the live catalogue; the map is rebuilt per call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!hub) return;
    let cancelled = false;
    // A hub switch is a fresh world: the count session, its records, the
    // all-location snapshot and any open panel all belong to the OLD hub and
    // must not leak — a stale sessionId here would file the new hub's counts
    // under the old hub's session.
    setSession(null);
    setCounted({});
    setAllStock(null);
    setOffSources(null);
    setOffError("");
    setPanel(null);
    setLoading(true);
    setLoadError("");
    setUpdateBusy(true);
    Promise.all([loadHubStock(hub), loadRegister(hub), loadUnresolved(hub), loadDuplicateCandidates()])
      .then(([stock, reg, unres, dups]) => {
        if (cancelled) return;
        setHubStock(stock);
        setRegistered(reg);
        setUnresolved(unres);
        setDuplicates(dups);
      })
      .catch((err) => { if (!cancelled) setLoadError(String(err?.message || err)); })
      .finally(() => { if (!cancelled) { setLoading(false); setUpdateBusy(false); } });
    return () => { cancelled = true; setUpdateBusy(false); };
  }, [hub]);

  // Count session opens the first time the Count tab is entered for this hub.
  useEffect(() => {
    if (!hub || tab !== "count" || session || !hubStock) return;
    let cancelled = false;
    (async () => {
      try {
        const s = await openOrResumeSession(hub);
        if (cancelled) return;
        setSession(s);
        // The off-shelf picture loads WITH the session: without it the panel
        // would show booked totals and the count would destroy display units —
        // the exact bug this rework removes. A failed load BLOCKS counting
        // (the panel offers a retry); partial data is never presented as
        // complete (CodeRabbit, PR #347).
        loadOffShelf(hub);
        const c = await loadCounted(hub, s.sessionId);
        if (cancelled) return;
        setCounted(c || {});
        // Every category at Hub 3 (countsAllCategories): a non-footwear
        // product's one-size "_" cell counts too.
        const all = countsAllCategories(hub);
        const byId = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
        const total = Object.entries(hubStock).reduce(
          (n, [pid, cells]) => n + Object.keys(cells || {}).filter((k) => isCountableCellKey(k, byId.get(pid), all)).length, 0);
        publishSessionTotal(hub, s.sessionId, total).catch(() => {});
      } catch (err) {
        if (!cancelled) flash("err", `Could not open the count session: ${err?.message || err}`);
      }
    })();
    return () => { cancelled = true; };
  }, [hub, tab, session, hubStock, flash, loadOffShelf]);

  // All-location stock loads once, when Leftovers (or Merge) first needs it.
  const ensureAllStock = useCallback(async () => {
    if (allStock) return allStock;
    const ids = Object.keys(registry || {});
    // The registry's own locations when /locations is unreadable — every
    // section, Hub 3, Pine and Concrete included.
    const fallback = [...listLocations(currentNetwork()).map((l) => l.id), TRANSIT_ID];
    const loaded = await loadAllStock(ids.length ? ids : fallback);
    setAllStock(loaded);
    return loaded;
  }, [allStock, registry]);

  useEffect(() => {
    if (tab === "leftovers" && !allStock && hub) ensureAllStock().catch(() => {});
  }, [tab, allStock, hub, ensureAllStock]);

  // ── Scanning (camera + hardware + typed) ───────────────────────────────────
  const [cameraOpen, setCameraOpen] = useState(false);
  const [manual, setManual] = useState("");
  const [panel, setPanel] = useState(null);   // { mode, product, size, code } | { mode:"duplicate", ... }
  const [merge, setMerge] = useState(null);   // { loser, other } — the merge overlay
  const [fullList, setFullList] = useState(false);
  useInnerBack(fullList ? () => setFullList(false) : null, "Hub count"); // the full list: Back closes it first, as its own button does

  const handleCode = useCallback(async (raw) => {
    const code = String(raw ?? "").trim();
    if (!code || !hub) return;
    setBusy(true);
    try {
      const barcodeRow = await lookupBarcode(code).catch(() => null);
      let out = resolveCleanupScan(code, { products, barcodeRow });
      if (out.kind === "unresolved" && barcodeRow && barcodeRow.productId) {
        // A barcode row whose product is not in this session's (filtered)
        // catalogue: it may have been merged away — before this catalogue
        // loaded, or on another device minutes ago. Ask /products directly and
        // follow the mergedInto chain to whoever answers for it today.
        const survivor = await fetchProductFollowingMerge(barcodeRow.productId).catch(() => null);
        if (survivor) out = { kind: "product", product: survivor, size: barcodeRow.size != null ? String(barcodeRow.size) : null };
      }
      if (out.kind === "product") {
        // Register mode builds its panel through registerPanelFor — the SAME
        // constructor the search results and the unregistered list use, so the
        // optional barcode shortcut lands on the identical screen.
        if (tab === "count") {
          // SCAN + QUANTITY (Hub 3, Junid 6 Nov 2026): every scan of the same
          // product+size while its panel is open adds ONE to that size's count;
          // a scan of anything else opens that item at 1. The count still goes
          // in through Adjust / Shelf matches — an absolute set, never a delta.
          const size = out.size != null ? String(out.size) : null;
          setPanel((prev) => (prev && prev.mode === "count" && prev.product && prev.product.id === out.product.id && (prev.size ?? null) === size
            ? { ...prev, tally: (Number(prev.tally) || 0) + 1 }
            : { ...countPanelFor(out.product, size), tally: 1 }));
        } else {
          setPanel(registerPanelFor(out.product, out.size));
          // The panel shows stock by location — the shortcut must start that
          // load just like the search and list paths do.
          ensureAllStock().catch(() => {});
        }
      } else if (out.kind === "duplicate") {
        // 2+ products answer to this code. NEVER resolve silently — the picker
        // shows them side by side. The index says whether they are registered
        // colourway SIBLINGS (legitimate, no merge banner) or an unexplained
        // collision (merge stays on offer).
        const claim = await lookupStyleClaim(normaliseStyleCode(code)).catch(() => null);
        // Index owners this device has not loaded must be SURFACED, exactly as
        // the style-number path surfaces them — otherwise this entry point
        // presents a partial list as a complete one.
        const loadedIds = new Set(out.products.map((p) => p.id));
        const unloadedIds = claimOwnerIds(claim).filter((id) =>
          !loadedIds.has(id) && !(products || []).some((x) => x && x.id === id));
        setPanel({
          mode: "choose", code, claimants: out.products,
          siblings: allRegisteredSiblings(claim, out.products.map((p) => p.id)) && !unloadedIds.length,
          unloadedIds,
        });
      } else if (tab === "count") {
        const noted = await recordUnresolvedScan({ hub, code, context: tab });
        if (noted.ok) {
          setUnresolved((u) => ({ ...u, [unresolvedScanKey(code)]: { code, context: tab } }));
          flash("warn", `Nothing owns “${code}” — noted as never registered. Carry on.`);
        } else {
          flash("err", `Nothing owns “${code}”, but the note could not be saved (${noted.message || "write failed"}) — try again.`);
        }
      } else {
        // The register shortcut missing is no event at all — the primary paths
        // (search, the unregistered list) are right there.
        flash("warn", `No product matches “${code}” — find the shoe by name instead.`);
      }
    } finally { setBusy(false); }
  }, [hub, tab, products, flash, ensureAllStock]);

  // ── The COUNT pass's primary entry: a STYLE NUMBER off the tongue label ──
  // (owner reversal 2026-08-06 — the count works exactly like registration
  // now). Resolution order: the /style_code_index claim (THE authority on who
  // owns a code, followed through any merge pointer), then the local catalogue
  // match. A number that reads cleanly but resolves to NOTHING is the
  // never-registered signal — recorded calmly in its own list, because that
  // detection is the point of this pass.
  const handleStyleNumber = useCallback(async (display, meta = null) => {
    if (!hub) return;
    setBusy(true);
    try {
      const normalised = normaliseStyleCode(display);
      // EVERY code-shaped token this label carries, the read one FIRST. One
      // set, used for the gather below, for the filing, and for the toast — so
      // the three can never disagree about what "this label" means.
      const labelTokens = labelTokenSet(display, meta && meta.allCodes);
      const multiToken = labelTokens.length > 1;
      // The label printed MORE than one code-shaped token (tapped or
      // auto-picked). Once the shoe resolves, EVERY token files as an identity
      // of that product — a conflict (a token another product owns) surfaces
      // through the duplicate flow, never silently (owner spec 2026-08-08).
      const fileAllCodes = async (productId) => {
        // GATED ON THE TOKEN SET, not on meta.allCodes (CodeRabbit, PR #371).
        // labelTokens includes the read code itself, so a read whose `display`
        // is absent from meta.allCodes still has other tokens worth filing —
        // and the resolved branch's "Linked; the next scan resolves by itself"
        // toast must never be a claim that nothing backs.
        const others = labelTokens.filter((c) => c && c !== normalised);
        if (!others.length || !productId || !normalised) return;
        try {
          const res = await recordLabelCodes({
            productId, chosenCode: normalised, otherCodes: others,
          });
          if (res && res.conflicts && res.conflicts.length) {
            const codes = res.conflicts.map((c) => formatStyleCodeForDisplay(c.code) || c.code).join(", ");
            flash("warn", `${codes} on this label already belongs to another product — flagged as a possible duplicate for review.`, 9000);
          }
        } catch { /* best-effort — the count itself must never block on this */ }
      };

      // ── EVERY TOKEN ON THE LABEL, ONE MERGED LIST (owner spec 2026-08-15) ──
      // THE BUG THIS REPLACES: the reader auto-picks ONE code-shaped token off
      // a multi-token label (a learned layout rule, or tier 2's preference —
      // chooseFromLabelRead), and everything below used to run against that
      // token ALONE. Whatever the label's OTHER numbers owned was invisible:
      // the branches below return on the first hit, and meta.allCodes was not
      // consulted until they had all failed. A Timberland label printing
      // A6CWNEN3 and A8425 showed only the first token's products.
      //
      // The admin intake gate never had this problem — its candidate list is
      // built from the token SET while the auto-pick only fills the text field
      // (StyleCodeGate.jsx: buildLinkSuggestions with allCodes + one
      // resolveAnyCode over [primary, ...others]). This is that gather, ported.
      // One list, no auto-pick: more than one candidate ALWAYS asks.
      // (labelTokens / multiToken are built above, beside fileAllCodes.)
      //
      // Every token's index claim — single-key /style_code_index reads, in
      // parallel. lookupStyleClaim already swallows its own errors (null), so
      // the primary token's semantics below are exactly what they always were.
      const claimResults = await Promise.all(labelTokens.map((t) => lookupStyleClaim(t)));
      const claimByToken = {};
      labelTokens.forEach((t, i) => { claimByToken[t] = claimResults[i]; });
      const claim = claimByToken[normalised] || null;
      // True once the any-token sweep has run over the WHOLE token set — the
      // later alternates block would then be asking the same question twice.
      let anyTokenSwept = false;
      // Candidates the merged gather PROVED, hoisted so EVERY exit can carry
      // them — including openLink() far below (Sonnet architect review,
      // PR #371). Without this the sweep-failed road drops a known owner: the
      // gather finds it via a secondary token's index claim, declines to
      // resolve it silently, falls through a chain that cannot see it, and
      // hands the operator a link panel that has forgotten it exists.
      let knownOwners = null;

      if (multiToken) {
        // The server half — the ONLY way an alias-only owner is visible (a code
        // filed against a product that never stamped it), and the only way an
        // owner this device cannot show becomes `unloadedIds`.
        //
        // COST, ACCEPTED DELIBERATELY: labelAlias's resolveAnyCode reads
        // /label_aliases whole-node, and this runs once per MULTI-TOKEN scan
        // instead of only on the failure path. It is NOT conditional on the
        // local gather coming up short — that shortcut was written first and
        // removed: with two local owners already found, skipping the call hid
        // a THIRD owner, and a hidden owner turns the collision framing into
        // the sibling framing, which offers a Merge that would destroy a real
        // colourway. Single-token labels still make zero calls here, and the
        // duplicate call the alternates block below used to make is suppressed
        // (`anyTokenSwept`), so the failure path costs exactly what it did.
        let sweep = null;
        try { sweep = await resolveAnyCodes(labelTokens); anyTokenSwept = true; } catch { sweep = null; }
        const serverOwners = sweep ? sweep.owners : [];
        // A REJECTED sweep is not "no other owner" (CodeRabbit, PR #371). It
        // means ownership is UNKNOWN, and an alias-only owner — one that never
        // stamped a product row — is invisible to the local gather by
        // construction. Resolving a single local candidate on that evidence
        // would open the wrong count panel with no sign anything was missed.
        // So a failed sweep may still WIDEN (2+ candidates still ask) but may
        // never NARROW to a silent answer: one candidate falls through to the
        // untouched pre-port chain below, which retries the sweep in the
        // alternates block and degrades to the link panel exactly as it did.
        const sweepFailed = !sweep;
        // Ids nothing local answers for — followed through their merge pointer
        // once each, exactly as the single-token branches below do. A failed
        // fetch leaves the id UNLOADED; it is never silently dropped.
        const localIds = new Set((products || []).map((p) => p && p.id));
        const wanted = [...new Set([
          ...serverOwners.map((o) => o && o.productId),
          ...labelTokens.flatMap((t) => claimOwnerIds(claimByToken[t] || null)),
        ])].filter((id) => id && !localIds.has(id));
        // In PARALLEL (CodeRabbit, PR #371): each fetch can follow up to five
        // merge hops, and this sits in the operator's hot path between the
        // shutter and the picker. Semantics are unchanged — every call already
        // degrades to null on its own.
        const fetchedList = await Promise.all(
          wanted.map((id) => fetchProductFollowingMerge(id).catch(() => null)));
        const resolvedById = {};
        wanted.forEach((id, i) => { if (fetchedList[i]) resolvedById[id] = fetchedList[i]; });
        const merged = mergeTokenCandidates({
          tokens: labelTokens, products, claims: claimByToken, serverOwners, resolved: resolvedById,
        });
        // The link context every escape from the picker needs. It is NOT
        // byte-identical to openLink()'s payload — an earlier comment claimed
        // it was, and that was wrong (Sonnet architect review, PR #371):
        // openLink() also carries `aliasCandidates` from the token fallback,
        // which does not exist here. What the two DO share is the part that
        // matters — the token set and `owners` — so neither road can hand the
        // operator a list that has forgotten a product.
        //
        knownOwners = merged.candidates.map((c) => ({ product: c.product, codes: c.codes }));
        // `owners` is load-bearing (CodeRabbit, PR #371). buildLinkSuggestions
        // ranks the IN-MEMORY catalogue, so an alias-only owner — a product a
        // code identifies without ever being stamped on it — cannot appear
        // there. Without carrying the picker's own candidates across, "show me
        // everything" would be a NARROWER list than the picker the operator
        // escaped from, which is the one thing this whole change forbids. This
        // is the admin gate's addServerOwners, ported (StyleCodeGate.jsx).
        const linkContext = {
          display, normalised,
          // The FULL token set, not raw meta.allCodes — see fileAllCodes.
          allCodes: labelTokens,
          modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
          tokens: meta && Array.isArray(meta.tokens) ? meta.tokens : null,
          owners: knownOwners,
        };

        if (!merged.candidates.length && merged.unloadedIds.length) {
          // Owners are PROVEN to exist but NOT ONE can be shown. This is
          // checked before the picker: a picker with no rows and a "reload
          // first" footnote is a worse answer than saying the read failed.
          // Falling through instead would invite a duplicate or a false
          // never-registered note.
          flash("err", merged.unloadedIds.length > 1
            ? "This label's numbers match registered products, but none could be loaded — try again."
            : "A number on this label matches a registered product, but it couldn't be loaded — try again.");
          return;
        }

        if (merged.candidates.length + merged.unloadedIds.length > 1) {
          // MORE THAN ONE — never a silent pick, and never only one token's
          // half of the list. Every row carries the number(s) that found it.
          const single = merged.ownerCodes.length === 1 ? merged.ownerCodes[0] : null;
          setPanel({
            mode: "choose",
            // One shared owner code names the set honestly; several means the
            // label's own numbers disagree, and the display code is the anchor.
            code: single ? (formatStyleCodeForDisplay(single) || display) : display,
            claimants: merged.candidates.map((c) => c.product),
            matchedCodes: Object.fromEntries(merged.candidates.map((c) => [c.product.id, c.codes])),
            // Two DIFFERENT numbers naming two products is the duplicate
            // question, not a colourway choice — the copy must say so.
            multiToken: merged.ownerCodes.length > 1,
            // SIBLINGS only when every owner rode ONE code and the index
            // vouches for all of them (same rule as the alternates block
            // below): the collision framing offers the live Merge affordance,
            // and merging two legitimate colourways destroys stock history.
            siblings: !!single && !merged.unloadedIds.length
              && allRegisteredSiblings(claimByToken[single], merged.candidates.map((c) => c.product.id)),
            unloadedIds: merged.unloadedIds,
            // THE FULL TOKEN SET (CodeRabbit, PR #371) — raw meta.allCodes can
            // omit `display`, and every exit from this panel files through
            // panel.allCodes. Storing the derived set is what makes a picked
            // row record the WHOLE label identity, not the part the OCR
            // happened to repeat.
            allCodes: labelTokens,
            // Ownership could not be fully checked — say so rather than let
            // the list read as complete.
            sweepFailed,
            link: linkContext,
          });
          return;
        }

        if (merged.candidates.length === 1 && !merged.unloadedIds.length && !sweepFailed) {
          // EXACTLY ONE candidate across every token, unambiguous — it still
          // resolves in one step, as it always did.
          const only = merged.candidates[0];
          const cp = countPanelFor(only.product);
          if (cp) {
            if (!only.codes.includes(normalised)) {
              const via = formatStyleCodeForDisplay(only.codes[0]) || only.codes[0];
              flash("ok", `${display} isn't registered, but another number on this label (${via}) is — “${only.product.name}”. Linked; the next scan resolves by itself.`, 6500);
            }
            fileAllCodes(only.product.id);
            setPanel(cp);
            return;
          }
        }

        // Either nothing owns ANY of this label's numbers, or the sweep failed
        // and the answer is not safe to give silently. Every fallback below
        // (alias lookup, the per-size rule, token overlap, the link panel) is
        // untouched and still runs.
        //
        // ── WHY THE FALL-THROUGH IS NOT SEALED OFF (CodeRabbit, PR #371) ─────
        // The review is right that `sweepFailed` alone does not stop the chain
        // below from resolving the PRIMARY token's single local owner — and
        // proposed routing straight to the link panel instead. That fix is not
        // taken, because it would break a working flow for the sake of a risk
        // the operator can already see: with the index unreachable, EVERY
        // multi-token scan whose primary token is properly registered would
        // stop resolving and dump the operator into a browse list mid-count,
        // and it would skip the per-size auto-link rule and the alias
        // fallbacks on the way. This file's own doctrine is the opposite —
        // "a gate whose failure mode is 'nobody can work' is worse than the
        // duplicate it was guarding against" (StyleCodeGate.jsx), and a scan
        // must never dead-end.
        //
        // A primary-token hit is also DIRECT evidence: the code is stamped on
        // that product, and the count panel then shows its name and photo, so
        // a wrong shoe is visible to the human holding it. The only thing we
        // genuinely cannot vouch for is whether ANOTHER of this label's
        // numbers owns something else. So the answer is kept and the silence
        // is removed: say plainly what could not be checked.
        if (sweepFailed) {
          flash("warn", "The label-code index couldn't be reached, so this label's other numbers weren't checked — if this isn't the shoe in your hand, search by name.", 8000);
        }
      }

      const out = resolveStyleNumber(display, { products, claim });
      if (out.kind === "claim") {
        // The visible catalogue is pre-filtered of merged-away records, but the
        // guard costs nothing and this component must not depend on its caller
        // for that invariant.
        const local = products.find((x) => x && x.id === out.productId && !isMergedAway(x)) || null;
        let p = local;
        if (!p) {
          try {
            p = await fetchProductFollowingMerge(out.productId);
          } catch (err) {
            // A FAILED read is not a ghost — recording it as never-registered
            // would pollute the pass's primary signal with a false positive.
            flash("err", `Couldn't look that product up (${err?.message || err}) — try again.`);
            return;
          }
        }
        const cp = countPanelFor(p);
        if (cp) { fileAllCodes(p.id); setPanel(cp); return; }
        // A claim pointing at a ghost or id-less record falls through to
        // never-registered — with the toast, never a silent dead end.
      } else if (out.kind === "product") {
        fileAllCodes(out.product.id);
        setPanel(countPanelFor(out.product));
        return;
      } else if (out.kind === "choose") {
        // 2+ owners — colourway siblings or a genuine collision, the picker
        // shows them LARGE and the operator picks. Never silent (owner spec
        // 2026-08-07): a wrong silent pick is count corruption.
        setPanel({
          mode: "choose", code: display, claimants: out.products,
          siblings: out.siblings, unloadedIds: out.unloadedIds || [],
          // The FULL derived token set on every choose panel, not raw
          // meta.allCodes — some panels getting the deduped set and some
          // the raw one is exactly the inconsistency a later reader trips
          // over (Sonnet architect review, PR #371).
          allCodes: labelTokens,
        });
        return;
      }
      // Nothing claims or carries this code — but it may be the OTHER token of
      // a multi-token label someone already resolved: the exact code-alias
      // store answers (owner spec 2026-08-08 — whichever token a colleague
      // tapped, this one lands on the same product).
      // A FAILED lookup is not "no alias" — swallowing it would write a false
      // never-registered note for a code the alias store may well know
      // (CodeRabbit, PR #334).
      let aliasOwner = null;
      try {
        aliasOwner = await lookupCodeAlias(normalised);
      } catch (err) {
        flash("err", `Couldn't check ${display} against the label-code index (${err?.message || err}) — try again.`);
        return;
      }
      if (aliasOwner) {
        let p = products.find((x) => x && x.id === aliasOwner && !isMergedAway(x)) || null;
        if (!p) {
          try {
            p = await fetchProductFollowingMerge(aliasOwner);
          } catch (err) {
            // A FAILED read is not a ghost — a KNOWN identity must never land
            // on the never-registered list because the network blinked (Kimi
            // review, PR #334; same rule as the claim branch above).
            flash("err", `${display} is a known label code, but its product couldn't be loaded (${err?.message || err}) — try again.`);
            return;
          }
        }
        const cp = p ? countPanelFor(p) : null;
        if (cp) { fileAllCodes(p.id); setPanel(cp); return; }
        // p is genuinely gone (alias points at nothing live) — fall through
        // to the link offer; the operator decides what this code is.
      }
      // ── ANY-TOKEN RESOLUTION (owner spec 2026-08-13) ────────────────────────
      // The tapped token resolved to nothing — but the label printed OTHERS,
      // and the very same shoe may be registered under one of THEM (the OCR
      // used to keep one line, and which line varied between registrations:
      // "Lacoster white" holds its production line, not its article code). One
      // round trip checks every other token against the index, the alias store
      // and the stamped-products index. One owner resolves; several ask; a
      // failed call degrades to the link panel, never to a false
      // never-registered note.
      // `anyTokenSwept` — the merged gather above already asked this exact
      // question over the whole token set and found nothing; asking again is a
      // second whole-node read of /label_aliases for the same answer.
      const alternates = (meta && Array.isArray(meta.allCodes) ? meta.allCodes : [])
        .map(normaliseStyleCode).filter((c) => c && c !== normalised);
      if (alternates.length && !anyTokenSwept) {
        let anyTok = null;
        try { anyTok = await resolveAnyCodes(alternates); } catch { /* degrade to the panel below */ }
        if (anyTok && anyTok.resolved) {
          let p = products.find((x) => x && x.id === anyTok.resolved && !isMergedAway(x)) || null;
          if (!p) {
            try {
              p = await fetchProductFollowingMerge(anyTok.resolved);
            } catch (err) {
              // A FAILED read is not a ghost — the server just PROVED an owner
              // exists; falling through to the link panel would invite the
              // operator to mint a duplicate or a false never-registered note
              // (review, PR #354; same rule as the claim and alias branches).
              flash("err", `Another number on this label matches a registered product, but it couldn't be loaded (${err?.message || err}) — try again.`);
              return;
            }
          }
          const cp = p ? countPanelFor(p) : null;
          if (cp) {
            const matched = anyTok.owners[0] && anyTok.owners[0].code;
            flash("ok", `${display} isn't registered, but another number on this label (${formatStyleCodeForDisplay(matched) || matched}) is — “${p.name}”. Linked; the next scan resolves by itself.`, 6500);
            fileAllCodes(p.id);
            setPanel(cp);
            return;
          }
        } else if (anyTok && anyTok.owners.length > 1) {
          // Two tokens, two owners — the human decides, never a coin-flip.
          // An owner whose record cannot be loaded is NOT silently dropped
          // (architect review, PR #354): it rides `unloadedIds`, which the
          // panel surfaces as "N more products own this … reload before
          // trusting this list" and which forces the collision framing — a
          // hidden third owner behind a sibling picker could invite a merge
          // of the wrong pair. All owners unloadable = an error, never the
          // link panel: the server just proved owners exist.
          const claimants = [];
          const anyTokUnloaded = [];
          for (const o of anyTok.owners) {
            const p = products.find((x) => x && x.id === o.productId && !isMergedAway(x))
              || await fetchProductFollowingMerge(o.productId).catch(() => null);
            if (p && !claimants.some((c) => c.id === p.id)) claimants.push(p);
            else if (!p) anyTokUnloaded.push(o.productId);
          }
          if (!claimants.length) {
            flash("err", "This label's numbers match registered products, but none could be loaded — try again.");
            return;
          }
          if (claimants.length + anyTokUnloaded.length > 1) {
            // SIBLINGS, NOT COLLISION, when every owner rode ONE code and the
            // index registers them as that code's colourway set (review,
            // PR #354): the collision framing offers the live Merge
            // affordance, and merging two legitimate colourways destroys
            // stock history. Cross-code owners keep the collision framing —
            // one label naming two products IS the duplicate question.
            const ownerCodes = [...new Set(anyTok.owners.map((o) => normaliseStyleCode(o.code)).filter(Boolean))];
            let siblingSet = false;
            // An unloaded owner also blocks the sibling framing — the claim
            // may vouch for the VISIBLE ones while the hidden one is the
            // genuine collision (same rule as resolveStyleNumber's
            // `!unloadedIds.length`).
            if (ownerCodes.length === 1 && !anyTokUnloaded.length) {
              try {
                const sharedClaim = await lookupStyleClaim(ownerCodes[0]);
                siblingSet = allRegisteredSiblings(sharedClaim, claimants.map((c) => c.id));
              } catch { /* unknown stays collision framing — fail closed on merge, not on ask */ }
            }
            setPanel({
              mode: "choose", code: ownerCodes.length === 1 ? (formatStyleCodeForDisplay(ownerCodes[0]) || display) : display,
              claimants, siblings: siblingSet, unloadedIds: anyTokUnloaded,
              // Same rule as the branch above — one token set everywhere.
              allCodes: labelTokens,
            });
            return;
          }
        }
      }
      // THE PER-SIZE RULE (owner spec 2026-08-12, utils/perSizeStyleCode.js):
      // Lacoste prints a different article reference per SIZE — same prefix,
      // same colourway suffix, one article digit moved. When exactly ONE
      // registered product is a per-size sibling of this code, that IS the
      // shoe: file the alias without asking and count it. Two candidates, or
      // a conflict the server can see that this client cannot, drop to the
      // link panel — never a guess. A DIFFERENT colourway suffix never gets
      // here (the rule refuses it), because same fit in another colour is a
      // different product.
      const openLink = (aliasCandidates = null) => setPanel({
        mode: "link", kind: "code", display, normalised,
        // The full derived token set, not raw meta.allCodes — a pick here files
        // through panel.allCodes, and the read code belongs in that identity
        // (CodeRabbit, PR #371; same reasoning as fileAllCodes).
        allCodes: labelTokens,
        // The label's printed model line, when the OCR carried one — the
        // panel's second-strongest suggestion source (linkSuggestions.js).
        modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
        // The label's stable word set (owner spec 2026-08-13) — feeds the
        // panel's name tier even on a code-ful read.
        tokens: meta && Array.isArray(meta.tokens) ? meta.tokens : null,
        // The alias store's own candidates, when the token fallback below ran
        // — they surface through the panel's alias tier.
        aliasCandidates,
        // ANY OWNER THE MERGED GATHER ALREADY PROVED (Sonnet architect review,
        // PR #371). This road is reached with a known candidate in hand when
        // the sweep FAILED: the gather found an owner through a secondary
        // token's index claim, declined to resolve it silently, and fell
        // through a chain that cannot see it. buildLinkSuggestions ranks the
        // catalogue by CODE and NAME, so an owner known only from an index
        // claim scores nothing there and would be demoted to a filler row —
        // the panel would have forgotten a product it was just told about.
        // Null on the ordinary dead-end road, where nothing was ever proved.
        owners: knownOwners,
      });
      const p = perSizeAutoCandidate(normalised, products);
      if (p) {
        try {
          const res = await recordLabelCodes({
            productId: p.id, chosenCode: normalised,
            otherCodes: (meta && Array.isArray(meta.allCodes) ? meta.allCodes : [])
              .filter((c) => normaliseStyleCode(c) !== normalised),
          });
          if (res && res.conflicts && res.conflicts.some((c) => c.code === normalised)) {
            // The server knows an owner this client could not see — flagged
            // for review over there; over here the human decides, never the rule.
            flash("warn", `${display} already belongs to another product — flagged for review. Pick the shoe yourself.`, 8000);
            openLink();
            return;
          }
          const otherClashes = (res && res.conflicts ? res.conflicts : []).filter((c) => c.code !== normalised);
          if (otherClashes.length) {
            const codes = otherClashes.map((c) => formatStyleCodeForDisplay(c.code) || c.code).join(", ");
            flash("warn", `${codes} on this label already belongs to another product — flagged as a possible duplicate for review.`, 9000);
          } else {
            flash("ok", `${display} is “${p.name}” — this brand prints a different code per size. Linked; the next scan resolves by itself.`, 6500);
          }
        } catch (err) {
          flash("warn", `${display} matched “${p.name}” (per-size label), but the link could not be saved (${err?.message || err}) — the next scan will match again.`, 8000);
        }
        setPanel(countPanelFor(p));
        return;
      }
      // ── THE TOKEN-OVERLAP FALLBACK (review, PR #354) ───────────────────────
      // Labels registered BEFORE the widening as code-less token readings
      // (t-map aliases) can now extract their serial as a single candidate —
      // which lands here instead of the token flow, and without this step the
      // alias store's HIGH-band answer would never be consulted: registered
      // stock would read as unrecognised until a human re-linked every label.
      // Same bands as handleAliasTokens: HIGH resolves silently; anything
      // else rides the panel's alias tier as candidates.
      let aliasCandidates = null;
      const fallbackTokens = meta && Array.isArray(meta.tokens) ? meta.tokens.filter(Boolean) : [];
      if (fallbackTokens.length >= 2) {
        try {
          const match = await matchLabelAlias(fallbackTokens);
          if (match.band === "high" && match.candidates[0]) {
            const p2 = products.find((x) => x && x.id === match.candidates[0].productId && !isMergedAway(x))
              || await fetchProductFollowingMerge(match.candidates[0].productId).catch(() => null);
            const cp2 = p2 ? countPanelFor(p2) : null;
            if (cp2) {
              flash("ok", `${display} isn't registered as a number, but this label's wording is — “${p2.name}”.`, 6000);
              fileAllCodes(p2.id);
              setPanel(cp2);
              return;
            }
          }
          if (Array.isArray(match.candidates) && match.candidates.length) aliasCandidates = match.candidates;
        } catch { /* the panel below is the degrade path — never a dead end */ }
      }
      // A clean read nothing owns NEVER dead-ends (the Lacoste labels blocked
      // a live count exactly here). The operator is holding a real shoe —
      // offer "this is the same shoe as…" with a product search; the pick
      // files a code alias through the existing labelAlias door, so the next
      // scan of this size resolves silently. "Note as never registered"
      // survives inside the panel as the deliberate answer, not the automatic
      // one.
      openLink(aliasCandidates);
    } finally { setBusy(false); }
  }, [hub, products, flash]);

  // ── The count's LABEL-READING path (owner design fix 2026-08-06) ──────────
  // A reading with no printed code is matched against the alias store by token
  // OVERLAP, never re-derived equality. Three bands: HIGH resolves silently;
  // MID shows the candidate LARGE and asks (a yes files the reading as another
  // alias, so the next scan of it is silent); LOW is the calm never-registered
  // path. A network failure is an error, never a false never-registered.
  const [aliasConfirm, setAliasConfirm] = useState(null);  // { tokens, candidates:[product], index, modelName }
  const handleAliasTokens = useCallback(async (tokens, meta = null) => {
    if (!hub) return;
    // A code-less read still often prints the MODEL NAME — it rides the meta
    // and feeds the link panel's name tier (CodeRabbit, PR #349).
    const modelName = meta && typeof meta.modelName === "string" ? meta.modelName : null;
    setBusy(true);
    try {
      let match;
      try {
        match = await matchLabelAlias(tokens);
      } catch (err) {
        flash("err", `Couldn't check that reading (${err?.message || err}) — try again.`);
        return;
      }
      const resolveCandidate = async (pid) => {
        const local = products.find((x) => x && x.id === pid && !isMergedAway(x)) || null;
        return local || await fetchProductFollowingMerge(pid).catch(() => null);
      };
      if (match.band === "high" && match.candidates[0]) {
        const p = await resolveCandidate(match.candidates[0].productId);
        if (p) { setPanel(countPanelFor(p)); return; }
      }
      if (match.band === "high" || match.band === "mid") {
        const candidates = [];
        for (const c of match.candidates) {
          const p = await resolveCandidate(c.productId);
          if (p) candidates.push(p);
        }
        if (candidates.length) { setAliasConfirm({ tokens, candidates, index: 0, modelName }); return; }
      }
      // A reading nothing matches NEVER dead-ends (same rule as the
      // style-number path): offer the link panel — the pick files this reading
      // as a token alias, so the next read of this label resolves. The match
      // call's own candidates ride along: below-band scores were previously
      // DISCARDED here, which is how the panel opened blank on the floor —
      // now they seed the suggestion list (linkSuggestions.js, alias tier).
      const preview = `reading (${tokens.length} tokens): ${tokens.slice(0, 5).join(" ")}`;
      setPanel({ mode: "link", kind: "tokens", tokens, preview, modelName,
                 aliasCandidates: match && Array.isArray(match.candidates) ? match.candidates : null });
    } finally { setBusy(false); }
  }, [hub, products, flash]);

  useEffect(() => {
    const uninstall = installBarcodeListener();
    const unsub = subscribeBarcode((value) => { handleCode(value); });
    return () => { unsub(); uninstall(); };
  }, [handleCode]);

  // Secondary path: type a name/code. Scan stays primary.
  const [query, setQuery] = useKept("HubCleanup.query", "");
  // UNCAPPED (owner fix: the old { limit: 12 } silently truncated name
  // searches — the full set only ever appeared via a barcode hit). Every match
  // is reachable; RENDERING is paged (SEARCH_PAGE at a time) so a broad query
  // cannot stall the phone.
  const SEARCH_PAGE = 60;
  const [searchShown, setSearchShown] = useKept("HubCleanup.searchShown", SEARCH_PAGE);
  useOnChange(() => { setSearchShown(SEARCH_PAGE); }, [query, tab]);
  const searchHits = useMemo(() => {
    if (!query.trim()) return [];
    // The REGISTER search lists footwear ONLY — sneakers, soccer boots and the
    // rest of the footwear group — through the ONE cross-app classifier
    // (productIsFootwear, src/utils/footwearLine.js; soccer-boots is already a
    // FOOTWEAR_CATEGORY_KEYS member). Clothing, perfume, bags and accessories
    // can never appear. The classifier is preferred over the raw category
    // field, and it is deliberately NOT widened here: it is mirrored byte-for-
    // byte in marathon-pos-app, where it decides hub-vs-shop deduction.
    const pool = tab === "register" ? registerSearchPool(products) : products;
    return searchProducts(pool, query, { limit: Infinity });
  }, [products, query, tab]);

  // ── Derived views ──────────────────────────────────────────────────────────
  const progress = useMemo(
    () => registrationProgress({ products, hubStock: hubStock || {}, registered }),
    [products, hubStock, registered],
  );
  const countDone = Object.keys(counted).length;
  const countTotal = useMemo(() => {
    if (!hubStock) return 0;
    const all = countsAllCategories(hub);
    const byId = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    return Object.entries(hubStock).reduce((n, [pid, cells]) => n + Object.keys(cells || {}).filter((k) => isCountableCellKey(k, byId.get(pid), all)).length, 0);
  }, [hubStock, hub, products]);

  // ── LEFTOVERS RECOMPUTE, THEY ARE NOT A SNAPSHOT ──────────────────────────
  // Every input is live state: `products` is the app's subscribed catalogue,
  // `registered` is refetched after each registration, and `identity.map` is
  // dropped and refetched whenever anything files a code or an alias
  // (invalidateIdentity below). Nothing here is stored, so registering a shoe
  // takes it off this list in the same session with no reload — the owner's
  // rule. `identity.ready` gates the FIRST paint only: listing a product as
  // unregistered before the identity stores have answered would show a card
  // and then snatch it away.
  const identity = useLabelIdentity();
  const leftovers = useMemo(() => {
    if (!hubStock || !identity.ready) return [];
    return buildLeftovers({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  // "We don't know yet" and "there is nothing" must never look the same on a
  // warehouse phone: a green "Nothing left over" tick shown while the identity
  // stores are still answering reads as "the pass is finished". `ready` goes
  // true once and never back, so this covers the FIRST load only — a later
  // refresh keeps the list on screen and says so beside it.
  const leftoversUnknown = !identity.ready;

  // Finished lines (zero stock everywhere, cells at this hub) and the
  // Deactivated list — same live inputs as `leftovers`, so a deactivation
  // moves a card between sections the moment /products echoes the write.
  const finishedLines = useMemo(() => {
    if (!hubStock || !identity.ready || !allStock) return [];
    return buildFinishedLines({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  // THE THIRD SECTION (owner spec 2026-08-31, BUG 2): every unregistered
  // footwear product the other two lists structurally cannot carry — stock only
  // outside the cleanup hubs, or no cells at all. 174 products live on
  // 2026-08-31, visible in NO list before this.
  const unregisteredElsewhere = useMemo(() => {
    if (!hubStock || !identity.ready || !allStock) return [];
    return buildUnregisteredElsewhere({ hub, products, hubStock, registered, allStock, identityMap: identity.map });
  }, [hub, products, hubStock, registered, allStock, identity.map, identity.ready]);
  const deactivatedRows = useMemo(
    () => buildDeactivatedRows({ products, allStock }),
    [products, allStock]);

  // ── THE LIKELY TWIN, PER LEFTOVER CARD (owner spec 2026-09-05, BUILD 2) ────
  // Built from ONE index over the catalogue (buildTwinIndex) rather than a scan
  // per card: with 300 rows on screen a per-card scan of ~4k products would
  // lock a warehouse phone up. Only the rows actually rendered are asked, and
  // only when the network stock picture is in (the ranking is evidence-based —
  // units, locations, photo, code — and ranking on a null allStock would
  // nominate on the wrong evidence). Never merges anything: the row is a
  // one-tap route into the existing merge screen, which still asks.
  const twinIndex = useMemo(
    () => (allStock ? buildTwinIndex({ products, identityMap: identity.map }) : null),
    [products, identity.map, allStock]);
  const twinFor = useMemo(() => {
    if (!twinIndex) return () => null;
    const cache = new Map();
    return (product) => {
      if (!product || !product.id) return null;
      if (!cache.has(product.id)) {
        cache.set(product.id, suggestTwin(product, { index: twinIndex, allStock, identityMap: identity.map }));
      }
      return cache.get(product.id);
    };
  }, [twinIndex, allStock, identity.map]);

  // One route into the merge overlay from every leftovers card, with the
  // pre-picked survivor when the card offered one. `ensureAllStock` first: the
  // merge screen refuses to enable its commit without the network picture.
  const openMerge = useCallback(async (loser, other) => {
    await ensureAllStock().catch(() => {});
    setMerge({ loser, other: other || null });
  }, [ensureAllStock]);
  // One tap each way. No confirm dialog by design — the action is reversible
  // in one tap, and the flash says what happened and what it means.
  const doDeactivate = useCallback(async (product) => {
    setBusy(true);
    try {
      const res = await deactivateProduct(product.id);
      if (res.ok) flash("ok", `${product.name} deactivated — no refills, not orderable. Reactivate below, or receive stock into it.`);
      else flash("err", `Could not deactivate: ${res.reason || "unknown"}`);
    } finally { setBusy(false); }
  }, [flash]);
  const doReactivate = useCallback(async (product) => {
    setBusy(true);
    try {
      const res = await reactivateProduct(product.id);
      if (res.ok) flash("ok", `${product.name} is active again — refills and ordering resume.`);
      else flash("err", `Could not reactivate: ${res.reason || "unknown"}`);
    } finally { setBusy(false); }
  }, [flash]);

  const refreshAfterMerge = useCallback(async () => {
    setMerge(null);
    setPanel(null);
    setAllStock(null);
    // A merge repoints every claim and every alias the loser owned onto the
    // survivor — the identity map is stale the moment it lands.
    invalidateIdentity();
    if (hub) {
      const [stock, reg] = await Promise.all([loadHubStock(hub), loadRegister(hub)]);
      setHubStock(stock);
      setRegistered(reg);
    }
  }, [hub]);

  // ── Registration writes ────────────────────────────────────────────────────
  const doRegister = useCallback(async ({ product, size, qty, styleCode = null, store = null }) => {
    setBusy(true);
    try {
      // ALL the facts ride this one call — size, style number AND the shop
      // the display stands at (the slot the count reads).
      const res = await registerDisplayUnit({ hub, product, size, qty, styleCode, store });
      if (!res.ok) { flash("err", res.message || "Could not register."); return; }
      // A registration may have filed a style code, a code alias or a wording
      // alias. The identity map is what Leftovers reads to decide "registered",
      // so it is PATCHED here with exactly what was written — that takes the
      // card off the list in the same session, with no reload and with no
      // round trip (owner rule 2026-08-23). A 200-shoe pass used to be 200
      // refetches of two whole nodes, each one briefly emptying the list.
      if (styleCode) {
        noteRegistered(product.id, {
          // NORMALISED, like the server map's own entries — a raw and a
          // normalised spelling of one code would otherwise show as two chips.
          codes: [styleCode.code, ...(styleCode.allCodes || [])].map((c) => normaliseStyleCode(c)).filter(Boolean),
          tokens: styleCode.aliasTokens || null,
        });
      }
      setRegistered(await loadRegister(hub));
      setHubStock(await loadHubStock(hub));
      if (res.warning) flash("warn", res.warning, 9000);
      else if (res.already) flash("ok", `${product.name} — size ${size} was already registered.`);
      else flash("ok", `${product.name} — size ${size}: ${qty} added to ${cleanupHubLabel(hub)}.`);
      setPanel(null);
      setQuery("");
    } finally { setBusy(false); }
  }, [hub, flash]);

  const doExtra = useCallback(async ({ product, size, store = null }) => {
    setBusy(true);
    try {
      const res = await addExtraDisplayUnit({ hub, product, size, store });
      if (!res.ok) { flash("err", res.message || "Could not add."); return; }
      setRegistered(await loadRegister(hub));
      setHubStock(await loadHubStock(hub));
      if (res.warning) flash("warn", res.warning, 8000);
      else flash("ok", `One more size ${size} added.`);
    } finally { setBusy(false); }
  }, [hub, flash]);

  // ── Count writes (the proven fences) ───────────────────────────────────────
  const canAdjust = canAdjustHubCount(viewer);
  // `actual` is the SHELF count; `offShelf` the units the system knows stand
  // elsewhere (displays at shops, ready orders). The stores compute every
  // delta as shelf + offShelf − booked, so an honest count never destroys an
  // off-shelf unit (owner spec 2026-08-12).
  const doCount = useCallback(async ({ product, sizeKey, expected, actual, offShelf = 0, offShelfNote = null }) => {
    if (!session) return;
    setBusy(true);
    try {
      const args = { hub, sessionId: session.sessionId, productId: product.id, sizeKey, expected, offShelf, offShelfNote };
      const shelfExpected = expected - offShelf;
      const res = actual === shelfExpected
        ? await confirmCell(args)
        : canAdjust
          ? await adjustCell({ ...args, actual, actorRole })
          : await flagCell({ ...args, actual });
      if (!res.ok) {
        flash(res.stale ? "warn" : "err", res.message || "Could not record.", 6500);
        // The fence rejected because the cell moved (a POS sale, a released
        // shipment). Pull that ONE cell back into the frozen snapshot so the
        // panel's next attempt is against the number the fence will accept —
        // without this a released-then-recounted cell loops on the same toast.
        if (res.stale && typeof res.live === "number") {
          setHubStock((s) => {
            if (!s) return s;
            const node = { ...(s[product.id] || {}) };
            node[sizeKey] = { ...(node[sizeKey] || {}), qty: res.live };
            return { ...s, [product.id]: node };
          });
        }
        return;
      }
      setCounted((c) => ({ ...c, [cellKey(product.id, sizeKey)]: res.record }));
      if (res.warning) flash("warn", res.warning, 9000);
      else flash("ok", actual === shelfExpected ? "Confirmed." : canAdjust ? `Shelf adjusted to ${actual}${offShelf ? ` (+${offShelf} off-shelf stays booked)` : ""}.` : `Flagged for an admin (${actual}).`);
    } finally { setBusy(false); }
  }, [hub, session, canAdjust, actorRole, flash]);

  // ── The LINK panel's two exits (owner spec 2026-08-12) ─────────────────────
  // A pick files the reading through the EXISTING labelAlias door — a code
  // files as an exact code alias (recordLabelCodes), a token reading as a
  // token alias (addLabelAlias) — then counting continues on the picked
  // product. Filing is best-effort: a failed write warns and still opens the
  // count (the human vouched for the identity; blocking the count on a network
  // blink is the exact dead-end this panel removes). Note-as-never-registered
  // is the deliberate second exit, with the same failed-write honesty as ever.
  const doLinkPick = useCallback(async (p) => {
    if (!panel || panel.mode !== "link" || !p) return;
    setBusy(true);
    // What was ACTUALLY persisted. The local identity patch below must describe
    // only that — a failed write, or a code that clashed and was filed as a
    // duplicate flag rather than a link, must not take the product off
    // Leftovers on the strength of a registration that never landed.
    let filedCodes = [];
    let filedTokens = null;
    try {
      if (panel.kind === "code") {
        const shown = formatStyleCodeForDisplay(panel.normalised) || panel.display;
        try {
          const res = await recordLabelCodes({
            productId: p.id, chosenCode: panel.normalised,
            otherCodes: (panel.allCodes || []).filter((c) => normaliseStyleCode(c) !== panel.normalised),
          });
          const conflicts = new Set(((res && res.conflicts) || []).map((c) => c && c.code).filter(Boolean));
          filedCodes = [...new Set([panel.normalised, ...(panel.allCodes || [])]
            .map((c) => normaliseStyleCode(c)).filter(Boolean))]
            .filter((c) => !conflicts.has(c));
          const clash = conflicts.has(panel.normalised);
          if (clash) {
            flash("warn", `${shown} already belongs to another product — flagged as a possible duplicate for review. Counting “${p.name}” anyway.`, 9000);
          } else {
            flash("ok", `${shown} linked to “${p.name}” — the next scan of this label resolves by itself.`);
          }
        } catch (err) {
          flash("warn", `Counting “${p.name}”, but the link could not be saved (${err?.message || err}) — the next scan of ${shown} will ask again.`, 8000);
        }
      } else {
        try {
          await addLabelAlias({ productId: p.id, tokens: panel.tokens });
          filedTokens = panel.tokens || null;
          flash("ok", `Label linked to “${p.name}” — the next read of it resolves by itself.`);
        } catch (err) {
          flash("warn", `Counting “${p.name}”, but the link could not be saved (${err?.message || err}) — the next read will ask again.`, 8000);
        }
      }
      // If a code or a wording was actually filed against p, p is REGISTERED
      // and must leave Leftovers immediately. Patched, not refetched: the
      // client knows exactly what it just wrote — and only that. A failed write
      // leaves the card where it is (the next scan will ask again, as the
      // warning says), so the list never hides a product on a promise.
      if (filedCodes.length || (filedTokens && filedTokens.length)) {
        noteRegistered(p.id, { codes: filedCodes, tokens: filedTokens });
      }
      setPanel(countPanelFor(p));
      setQuery("");
    } finally { setBusy(false); }
  }, [panel, flash]);

  const doLinkNote = useCallback(async () => {
    if (!panel || panel.mode !== "link") return;
    const label = panel.kind === "code" ? panel.display : panel.preview;
    setBusy(true);
    try {
      const noted = await recordUnresolvedScan({ hub, code: label, context: "count" })
        .catch((e) => ({ ok: false, message: String(e?.message || e) }));
      if (noted.ok) {
        setUnresolved((u) => ({ ...u, [unresolvedScanKey(label)]: { code: label, context: "count" } }));
        setPanel(null);
        flash("warn", `${label} noted as never registered. Carry on.`);
      } else {
        flash("err", `The note could not be saved (${noted.message || "write failed"}) — try again.`);
      }
    } finally { setBusy(false); }
  }, [panel, hub, flash]);

  // ── Screens ────────────────────────────────────────────────────────────────

  if (fullList) {
    return <HubSneakerCount products={products} actorRole={actorRole} viewer={viewer}
                            onExit={() => setFullList(false)} />;
  }

  const header = (
    <div className="hc-head" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px var(--id-edge, 16px)" }}>
      <div className="id-chip id-chip--icon b2-dup" role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") { if (hub) setHub(""); else if (onExit) onExit(); } }} onClick={() => (hub ? setHub("") : onExit && onExit())}
           >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg><span className="id-sr">{hub ? "Hubs" : "Back"}</span>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, color: "var(--id-quiet, rgba(255,255,255,.6))" }}>Hub Stock Cleanup</div>
        <div style={{ fontSize: 20, fontWeight: 500, lineHeight: 1.2, color: "var(--sky-ink-deep, #fff)" }}>{hub ? cleanupHubLabel(hub) : "Choose hub"}</div>
      </div>
    </div>
  );

  // Hub choice — one decision, two giant targets.
  if (!hub) {
    return (
      <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT }}>
        {header}
        <div className="id-bento" style={{ maxWidth: 560, margin: "0 auto", padding: "16px 16px 20px" }}>
          {countCardHubs().map((h) => (
            <button key={h} type="button" className="id-tile sky-stock-hub" onClick={() => setHub(h)}>
              <span className="id-tile__n">{cleanupHubLabel(h)}</span>
            </button>
          ))}
          <div className="id-quiet" style={{ gridColumn: "1 / -1", padding: "4px 2px" }}>
            Displays on the shop floor ARE hub stock. Register them here, then count the hub.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, paddingBottom: 50 }}>
      {header}
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "0 16px" }}>

        {/* Tabs + zone progress: scanned versus expected, always visible. */}
        <div style={{ display: "flex", gap: 8, margin: "8px 0 6px" }}>
          {[["register", "Register"], ["count", "Count"], ["leftovers", `Leftovers${hubStock && !leftoversUnknown ? ` · ${leftovers.length}` : ""}`]].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              style={{ ...(tab === id ? tabOn : tabOff), flex: 1, minHeight: 46, fontSize: 14, borderRadius: 12 }}>
              {label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 12.5, color: GRAY, margin: "0 2px 14px", fontVariantNumeric: "tabular-nums" }}>
          {tab === "register" && <>Scanned <strong style={{ color: progress.seen >= progress.expected && progress.expected > 0 ? GREEN : BLUE_L }}>{progress.seen}</strong> of {progress.expected} products holding stock here · {progress.units} display units added</>}
          {tab === "count" && <>Counted <strong style={{ color: countDone >= countTotal && countTotal > 0 ? GREEN : BLUE_L }}>{countDone}</strong> of {Math.max(countTotal, countDone)} size cells</>}
          {tab === "leftovers" && (leftoversUnknown
            ? <>checking which products carry a code, a claim or a label alias…</>
            : <>{leftovers.length} products hold stock here and carry no style code, claim or label alias</>)}
        </div>

        {/* Hub 3 count mode — admin stock accounts (Junid, 6 Nov 2026). */}
        {hub === "hub3" && canAdjust && (
          <div style={{ margin: "0 0 14px" }}><CountModeToggle hub={hub} /></div>
        )}

        {loading && <div style={{ color: GRAY, fontSize: 13, padding: "18px 2px" }}>Loading {cleanupHubLabel(hub)}…</div>}
        {loadError && <div style={{ color: RED, fontSize: 13, padding: "10px 2px" }}>Could not load: {loadError}</div>}

        {/* ── REGISTER — find the shoe FIRST (owner correction 2026-08-06) ──
            Nothing is created here: every shoe already has a product record.
            The two equal ways in are the name search and the not-yet-registered
            list; both build their panel through registerPanelFor. A barcode
            scan survives only as a clearly-subordinate shortcut. ─────────── */}
        {!loading && tab === "register" && (
          <>
            <input value={query} onChange={(e) => setQuery(e.target.value)}
                   placeholder="Search the catalogue by name…"
                   autoFocus={false}
                   style={{ ...input, width: "100%", boxSizing: "border-box", minHeight: 58, fontSize: 17, fontWeight: 600 }} />
            {searchHits.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 10 }}>
                {searchHits.slice(0, searchShown).map((p) => (
                  <button key={p.id} type="button"
                    onClick={() => { setPanel(registerPanelFor(p)); setQuery(""); ensureAllStock().catch(() => {}); }}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", textAlign: "left", cursor: "pointer",
                             background: CARD, border: BORDER, borderRadius: 13 }}>
                    <Photo product={p} size={52} radius={10} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                      <div style={{ fontSize: 11.5, color: GRAY }}>
                        {p.styleCodeNormalised ? `style № on file · ` : ""}{realSizes(p).length} sizes
                      </div>
                    </div>
                  </button>
                ))}
                {searchHits.length > searchShown && (
                  <button type="button" onClick={() => setSearchShown((n) => n + SEARCH_PAGE)}
                    style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)", color: "rgba(233,238,255,.75)",
                             borderRadius: 12, minHeight: 46, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                    Show more — {searchHits.length - searchShown} of {searchHits.length} matches below
                  </button>
                )}
              </div>
            )}

            {/* The other equal way in: what this hub holds that nobody has
                registered yet. Tap a shoe you are holding. */}
            {!query.trim() && (
              <div style={{ marginTop: 18 }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase",
                              color: "rgba(233,238,255,.55)", marginBottom: 8 }}>
                  Not yet registered — holds stock at {cleanupHubLabel(hub)}
                </div>
                {leftoversUnknown && (
                  <div style={{ fontSize: 13, color: AMBER, padding: "8px 2px" }}>
                    Checking which products are registered…
                  </div>
                )}
                {!leftoversUnknown && leftovers.length === 0 && (
                  <div style={{ fontSize: 13, color: GRAY, padding: "8px 2px" }}>
                    Everything holding stock here has been registered. Search above for anything else on the floor.
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {leftovers.map(({ product, hubQty }) => (
                    <button key={product.id} type="button"
                      onClick={() => { setPanel(registerPanelFor(product)); ensureAllStock().catch(() => {}); }}
                      style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", textAlign: "left", cursor: "pointer",
                               background: "rgba(12,16,30,.7)", border: "1px solid rgba(120,150,255,.22)", borderRadius: 13 }}>
                      <Photo product={product} size={52} radius={10} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{product.name}</div>
                        <div style={{ fontSize: 11.5, color: GRAY }}>{hubQty} in stock here · not seen on the floor yet</div>
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 800, color: BLUE_L }}>Register →</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Optional shortcut only — never the default, never required. */}
            <div style={{ marginTop: 22, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,.07)" }}>
              <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginBottom: 8 }}>
                Shortcut, if this shoe happens to carry one of our shop barcode stickers:
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" disabled={busy} onClick={() => setCameraOpen(true)}
                  style={{ ...bGhost, fontSize: 12.5, minHeight: 42, padding: "0 14px" }}>
                  Scan a shop barcode
                </button>
                <form onSubmit={(e) => { e.preventDefault(); const v = manual.trim(); setManual(""); if (v) handleCode(v); }}
                      style={{ display: "flex", gap: 6, flex: 1 }}>
                  <input value={manual} onChange={(e) => setManual(e.target.value)}
                         placeholder="…or type its digits"
                         style={{ ...input, flex: 1, minHeight: 42, fontSize: 12.5, opacity: 0.85 }} />
                  <button type="submit" style={{ ...bGhost, minHeight: 42, padding: "0 12px", fontSize: 12.5 }}>Go</button>
                </form>
              </div>
            </div>
          </>
        )}

        {/* ── COUNT — the TONGUE LABEL is the way in (owner reversal
            2026-08-06; this replaces barcode-scan-first). Same shared reader
            as registration: photo of the label inside the tongue, typed style
            number as the built-in fallback. Then name search, then the
            subordinate barcode shortcut. ───────────────────────────────────── */}
        {!loading && tab === "count" && (
          <>
            {countsAllCategories(hub) ? (
              <div data-testid="all-category-help" style={{ fontSize: 12.5, color: "#D7E3FF", margin: "0 2px 10px", lineHeight: 1.55,
                            background: "rgba(74,127,255,.08)", border: "1px solid rgba(74,127,255,.3)", borderRadius: 11, padding: "9px 11px" }}>
                <strong>{cleanupHubLabel(hub)} counts everything — shoes, clothing, one-size.</strong> Scan an item's shop
                barcode: each scan of the same item and size adds one. When that shelf is done, tap{" "}
                {canAdjust ? "Adjust" : "Flag"} (or Shelf matches). Shoes without a barcode: photograph the tongue label.
              </div>
            ) : (
              <div style={{ fontSize: 12, color: GRAY, margin: "0 2px 10px" }}>
                Pick up a shoe and photograph the label <u>inside the tongue</u> — the style number
                brings up its count. Not the shop barcode sticker, not the box.
              </div>
            )}
            {/* The layby blind spot, said plainly rather than hidden: those
                pulls carry no product or size, so no cell's shelf number can
                ever include them (offShelf.js header). */}
            {offSources && offSources.laybyItems > 0 && (
              <div style={{ fontSize: 11.5, color: AMBER, margin: "0 2px 10px", lineHeight: 1.5,
                            background: "rgba(251,191,36,.06)", border: "1px solid rgba(251,191,36,.22)",
                            borderRadius: 10, padding: "8px 11px" }}>
                {offSources.laybyItems} layby unit{offSources.laybyItems === 1 ? "" : "s"} pulled to shops are
                still booked at this hub, and the layby records carry no product or size — a shelf here can be
                short by units this screen cannot name. If a shortfall looks layby-shaped, flag it rather than
                adjusting.
              </div>
            )}
            <TongueLabelReader big busy={busy} onCode={(code, meta) => handleStyleNumber(code, meta)} onTokens={handleAliasTokens} />

            {/* Fallback 2 — search by name, small on purpose. */}
            <input value={query} onChange={(e) => setQuery(e.target.value)}
                   placeholder="…or search by name"
                   style={{ ...input, width: "100%", boxSizing: "border-box", marginTop: 10, fontSize: 13.5, opacity: 0.85 }} />
            {searchHits.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                {searchHits.slice(0, searchShown).map((p) => (
                  <button key={p.id} type="button"
                    onClick={() => { setPanel(countPanelFor(p)); setQuery(""); }}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", textAlign: "left", cursor: "pointer",
                             background: CARD, border: BORDER, borderRadius: 12 }}>
                    <Photo product={p} size={40} radius={9} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: GRAY }}>{realSizes(p).length} sizes</div>
                    </div>
                  </button>
                ))}
                {searchHits.length > searchShown && (
                  <button type="button" onClick={() => setSearchShown((n) => n + SEARCH_PAGE)}
                    style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)", color: "rgba(233,238,255,.75)",
                             borderRadius: 12, minHeight: 46, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                    Show more — {searchHits.length - searchShown} of {searchHits.length} matches below
                  </button>
                )}
              </div>
            )}

            {/* Fallback 3 — the shop-barcode shortcut. Optional, never the default. */}
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,.07)" }}>
              <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginBottom: 8 }}>
                Shortcut, if this shoe happens to carry one of our shop barcode stickers:
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" disabled={busy} onClick={() => setCameraOpen(true)}
                  style={{ ...bGhost, fontSize: 12.5, minHeight: 42, padding: "0 14px" }}>
                  Scan a shop barcode
                </button>
                <form onSubmit={(e) => { e.preventDefault(); const v = manual.trim(); setManual(""); if (v) handleCode(v); }}
                      style={{ display: "flex", gap: 6, flex: 1 }}>
                  <input value={manual} onChange={(e) => setManual(e.target.value)}
                         placeholder="…or type its digits"
                         style={{ ...input, flex: 1, minHeight: 42, fontSize: 12.5, opacity: 0.85 }} />
                  <button type="submit" style={{ ...bGhost, minHeight: 42, padding: "0 12px", fontSize: 12.5 }}>Go</button>
                </form>
              </div>
            </div>

            <button type="button" onClick={() => setFullList(true)}
              style={{ ...bGhost, width: "100%", marginTop: 14, minHeight: 46, borderRadius: 12, fontSize: 13 }}>
              Full list &amp; variance (browse every cell) →
            </button>

            {/* The calm "never registered" list — the point of pass two's misses. */}
            {Object.keys(unresolved).length > 0 && (
              <div style={{ marginTop: 22 }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(233,238,255,.5)", marginBottom: 8 }}>
                  Scans nothing owns — never registered
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {Object.entries(unresolved).map(([k, row]) => (
                    <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px",
                                          background: "rgba(251,191,36,.06)", border: "1px solid rgba(251,191,36,.22)", borderRadius: 11 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: "#FDE9B0", flex: 1, overflowWrap: "anywhere" }}>{row?.code || k}</span>
                      <span style={{ fontSize: 10.5, color: GRAY }}>{row?.context || ""}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ── LEFTOVERS ───────────────────────────────────────────────────── */}
        {!loading && tab === "leftovers" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {!allStock && <div style={{ color: GRAY, fontSize: 13 }}>Loading every location…</div>}
            {leftoversUnknown && (
              <div style={{ color: AMBER, fontSize: 13 }}>Checking which products are registered…</div>
            )}
            {identity.refreshing && !leftoversUnknown && (
              <div style={{ color: GRAY, fontSize: 12 }}>Refreshing registrations…</div>
            )}
            {allStock && !leftoversUnknown && leftovers.length === 0 && (
              <div style={{ textAlign: "center", padding: "40px 16px", color: "rgba(233,238,255,.5)" }}>
                <div style={{ fontSize: 30, marginBottom: 10 }}>✅</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>Nothing left over.</div>
                <div style={{ fontSize: 13, marginTop: 6 }}>Every product holding stock at {cleanupHubLabel(hub)} was seen on the floor.</div>
              </div>
            )}
            {leftovers.map(({ product, hubQty, locations }) => (
              <div key={product.id}
                   style={{ background: "rgba(12,16,30,.75)", border: "1px solid rgba(120,150,255,.28)", borderRadius: 18, padding: 16 }}>
                <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                  <Photo product={product} size={92} radius={14} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>{product.name}</div>
                    <div style={{ fontSize: 12.5, color: GRAY, marginTop: 4 }}>
                      Holds <strong style={{ color: AMBER }}>{hubQty}</strong> at {cleanupHubLabel(hub)}, and carries no
                      style code, claim or label alias
                    </div>
                    {/* The spec line: style code and every label alias, on the
                        leftovers card too, copyable in one tap. A leftover
                        carries no LABEL identity by construction, so on this
                        list that part is normally empty — unless the identity
                        read failed and a coded product is shown here by
                        fail-soft, in which case its code is exactly what the
                        operator needs to see. After it come the SHOP codes
                        (sticker barcode, SKU), which a leftover CAN carry and
                        which are the one string on the card that finds the
                        twin in the merge search. */}
                    <IdentityLine codes={[...identityFor(product, identity.map).codes, ...shopCodesOf(product)]}
                                  aliases={identityFor(product, identity.map).aliases} compact
                                  emptyText="No style code, label alias or shop barcode — find the twin by photo" />
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7, margin: "12px 0" }}>
                  {(locations || locationsHolding(product.id, allStock || {})).map(({ loc, qty }) => (
                    <span key={loc} style={{ fontSize: 13, fontWeight: 800, padding: "7px 12px", borderRadius: 10,
                                             fontVariantNumeric: "tabular-nums",
                                             background: qty < 0 ? "rgba(248,113,113,.12)" : "rgba(74,127,255,.12)",
                                             border: qty < 0 ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(74,127,255,.35)",
                                             color: qty < 0 ? "#FFC9C9" : "#CFE0FF" }}>
                      {labelFor(loc, registry)} · {qty}
                    </span>
                  ))}
                </div>
                {/* Merge first, deactivate second — and the likely twin, with
                    its photo, above both. Deactivating is reversible and never
                    a delete: the card leaves this list (buildLeftovers skips
                    deactivated) and reappears in the Deactivated section below
                    with its stock chips, so a deactivated product holding stock
                    is never invisible. */}
                <LeftoverExits product={product} twin={twinFor(product)} busy={busy}
                               onMerge={openMerge} onDeactivate={doDeactivate} />
              </div>
            ))}

            {/* ── FINISHED LINES — zero stock everywhere, cells ANYWHERE ─────
                The census gap: sold-to-zero unregistered footwear appears in no
                list, yet its empty cells still arm the engine (and under the
                Hub 1 sneaker policy a stray unit would wake it). NETWORK-WIDE
                by owner order — PE/Pine/hub3-only lines show here too. */}
            {allStock && !leftoversUnknown && finishedLines.length > 0 && (
              <>
                <div style={{ marginTop: 18, fontSize: 14, fontWeight: 800, color: AMBER }}>
                  Finished lines · {finishedLines.length}
                </div>
                <div style={{ fontSize: 12.5, color: GRAY, marginTop: -6 }}>
                  No stock at any location, never registered — network-wide, wherever their empty cells sit.
                  The engine still watches those cells. Deactivate the ones that are done.
                </div>
                {finishedLines.map(({ product, cellLocs }) => (
                  <div key={product.id}
                       style={{ background: "rgba(12,16,30,.75)", border: "1px dashed rgba(255,196,107,.4)", borderRadius: 18, padding: 16 }}>
                    <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                      <Photo product={product} size={64} radius={12} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15.5, fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>{product.name}</div>
                        <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>
                          Zero stock everywhere · cells at {(cellLocs || []).map((l) => labelFor(l, registry)).join(", ")}
                        </div>
                      </div>
                    </div>
                    {/* ZERO STOCK IS NOT A REASON TO OFFER ONLY DEACTIVATE.
                        A merge needs no units to move — it removes the bad name
                        and repoints the barcodes, which deactivating never
                        does. (Owner spec 2026-09-05, BUILD 2.) */}
                    <LeftoverExits product={product} twin={twinFor(product)} busy={busy}
                                   onMerge={openMerge} onDeactivate={doDeactivate} />
                  </div>
                ))}
              </>
            )}

            {/* ── UNREGISTERED, NOT HELD HERE (owner spec 2026-08-31) ────────
                The hole: buildLeftovers needs stock AT THIS HUB and
                buildFinishedLines needs zero EVERYWHERE, so an unregistered
                product holding stock only at PE/Trophy/Pine/Hub 3 — or holding
                no cells at all — was in NEITHER list, and therefore in no list
                this app renders. */}
            {allStock && !leftoversUnknown && unregisteredElsewhere.length > 0 && (
              <>
                <div style={{ marginTop: 18, fontSize: 14, fontWeight: 800, color: BLUE_L }}>
                  Unregistered, not held here · {unregisteredElsewhere.length}
                </div>
                <div style={{ fontSize: 12.5, color: GRAY, marginTop: -6 }}>
                  No style code, no claim, no label alias — and nothing on this hub's floor, so the
                  list above cannot show them. Their stock sits elsewhere, or they hold none at all.
                </div>
                {unregisteredElsewhere.map(({ product, net, cellLocs, locations }) => (
                  <div key={product.id}
                       style={{ background: "rgba(12,16,30,.6)", border: "1px dashed rgba(120,150,255,.35)", borderRadius: 18, padding: 16 }}>
                    <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                      <Photo product={product} size={64} radius={12} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15.5, fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>{product.name}</div>
                        <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>
                          {net > 0
                            ? `${net} unit${net === 1 ? "" : "s"} — none of it here`
                            : cellLocs.length
                              ? `No stock · cells at ${cellLocs.map((l) => labelFor(l, registry)).join(", ")}`
                              : "No stock and no cells anywhere"}
                        </div>
                      </div>
                    </div>
                    {(locations || []).length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, margin: "10px 0 0" }}>
                        {locations.map(({ loc, qty }) => (
                          <span key={loc} style={{ fontSize: 12.5, fontWeight: 800, padding: "6px 10px", borderRadius: 10,
                                                   fontVariantNumeric: "tabular-nums",
                                                   background: "rgba(74,127,255,.1)", border: "1px solid rgba(74,127,255,.32)", color: BLUE_L }}>
                            {labelFor(loc, registry)} · {qty}
                          </span>
                        ))}
                      </div>
                    )}
                    <LeftoverExits product={product} twin={twinFor(product)} busy={busy}
                                   onMerge={openMerge} onDeactivate={doDeactivate} />
                  </div>
                ))}
              </>
            )}

            {/* ── DEACTIVATED — the visibility guarantee ──────────────────────
                Every deactivated product, stock-holders first with location
                chips: deactivated stock can never be silently lost. One tap
                reactivates; receiving stock reactivates automatically too. */}
            {/* Gated on allStock like Finished lines: rendered earlier, every
                row would read units:0 / no chips — a stock-holder would LOOK
                empty, the exact impression this section exists to prevent. */}
            {allStock && deactivatedRows.length > 0 && (
              <>
                <div style={{ marginTop: 18, fontSize: 14, fontWeight: 800, color: GRAY }}>
                  Deactivated · {deactivatedRows.length}
                </div>
                <div style={{ fontSize: 12.5, color: GRAY, marginTop: -6 }}>
                  No refills, sizes not orderable. Receiving stock into one reactivates it automatically
                  (a merge does not — tap Reactivate).
                </div>
                {deactivatedRows.map(({ product, units, locations }) => (
                  <div key={product.id}
                       style={{ background: "rgba(12,16,30,.55)", border: "1px solid rgba(150,160,190,.25)", borderRadius: 18, padding: 16, opacity: .92 }}>
                    <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                      <Photo product={product} size={64} radius={12} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15.5, fontWeight: 800, color: "#D7DCEF", lineHeight: 1.25 }}>{product.name}</div>
                        <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>{deactivationLine(product)}</div>
                        {units > 0 && (
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: AMBER, marginTop: 3 }}>
                            Still holds {units} unit{units !== 1 ? "s" : ""} — reactivate or move it
                          </div>
                        )}
                      </div>
                    </div>
                    {locations.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, margin: "10px 0 0" }}>
                        {locations.map(({ loc, qty }) => (
                          <span key={loc} style={{ fontSize: 12.5, fontWeight: 800, padding: "6px 10px", borderRadius: 10,
                                                   fontVariantNumeric: "tabular-nums",
                                                   background: "rgba(255,196,107,.1)", border: "1px solid rgba(255,196,107,.35)", color: "#FFD9A0" }}>
                            {labelFor(loc, registry)} · {qty}
                          </span>
                        ))}
                      </div>
                    )}
                    <div style={{ marginTop: 10 }}>
                      <BigButton tone="green" disabled={busy} onClick={() => doReactivate(product)}>
                        ▶ Reactivate
                      </BigButton>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* ── The one panel per product ───────────────────────────────────────── */}
      {/* Keyed by product+size so a NEW scan REMOUNTS the panel — the hardware
          listener stays live while a panel is open, and a carried-over size or
          quantity from the previous product is exactly the mis-registration
          this screen exists to prevent. */}
      {panel && panel.mode === "register" && (
        <RegisterPanel key={`reg_${panel.product.id}_${panel.size ?? ""}`}
                       panel={panel} hub={hub} registered={registered} duplicates={duplicates}
                       products={products} busy={busy}
                       allStock={allStock} registry={registry} identityMap={identity.map}
                       onRegister={doRegister} onExtra={doExtra}
                       onMerge={(loser, other) => setMerge({ loser, other })}
                       onClose={() => setPanel(null)} />
      )}
      {panel && panel.mode === "count" && (
        <CountPanel key={`cnt_${panel.product.id}_${panel.size ?? ""}`}
                    panel={panel} hub={hub} hubStock={hubStock || {}} counted={counted}
                    busy={busy} canAdjust={canAdjust}
                    offSources={offSources} offError={offError} onRetryOffShelf={() => loadOffShelf(hub)}
                    registry={registry} identityMap={identity.map}
                    onRecord={doCount} onClose={() => setPanel(null)} />
      )}
      {/* ── THE PICKER — one code, several products, the HUMAN decides ──────
          (Owner spec 2026-08-07.) A code owning 2+ products NEVER resolves
          silently: every candidate is shown LARGE with its photo, side by
          side, and the operator taps the shoe in their hand or says "none of
          these". When the index vouches for all of them (registered colourway
          siblings) this is routine, not an error, and no merge banner appears;
          an UNexplained collision keeps the merge route available — but
          subordinate, because counting the shoe is the job at hand. */}
      {panel && panel.mode === "choose" && (
        <ChoosePanel panel={panel} tab={tab} busy={busy}
                     onPick={(p) => {
                       // Whichever way the pick landed (tap, photo auto-select,
                       // remembered answer), a multi-token label's OTHER codes
                       // file as identities of the picked product too.
                       if (panel.allCodes && panel.allCodes.length > 1 && panel.code) {
                         const chosen = normaliseStyleCode(panel.code);
                         recordLabelCodes({
                           productId: p.id, chosenCode: chosen,
                           otherCodes: panel.allCodes.filter((c) => normaliseStyleCode(c) !== chosen),
                         }).catch(() => {});
                       }
                       if (tab === "count") { setPanel(countPanelFor(p)); }
                       else { setPanel(registerPanelFor(p)); ensureAllStock().catch(() => {}); }
                     }}
                     onNone={async () => {
                       // "None of these — new colourway." Creating products
                       // happens in Add Sneaker (admin), not here — record the
                       // sighting so the pass's ledger knows, and say what to do.
                       // A FAILED write must not be confirmed as "Noted": the
                       // panel stays open and says so, because a sighting that
                       // silently vanished is a hole in the pass's ledger.
                       const label = `${panel.code} (new colourway)`;
                       const noted = await recordUnresolvedScan({ hub, code: label, context: tab }).catch((e) => ({ ok: false, message: String(e?.message || e) }));
                       if (!noted?.ok) {
                         flash("err", `Couldn't save the new-colourway sighting (${noted?.message || "write failed"}) — try again.`);
                         return;
                       }
                       setUnresolved((u) => ({
                         ...u,
                         [unresolvedScanKey(label)]: { code: label, context: tab },
                       }));
                       setPanel(null);
                       flash("warn", `Noted — “${panel.code}” on a colourway we don't have. Register it in Admin → Add Sneaker; the code will attach as a sibling.`);
                     }}
                     onMerge={async () => {
                       await ensureAllStock().catch(() => {});
                       setMerge({ loser: panel.claimants[0], other: panel.claimants[1] || null });
                       setPanel(null);
                     }}
                     onShowAll={tab === "count" ? () => {
                       // "IT'S NOT ONE OF THESE" — the admin gate's escape,
                       // ported (owner spec 2026-08-15). Admin answers it with
                       // "none of these — open the form"; the count's
                       // equivalent full list is the LINK PANEL: every token
                       // pooled and ranked, padded to ten rows, uncapped free
                       // search, and "genuinely not in the catalogue" at the
                       // bottom. COUNT ONLY — a link files an alias and
                       // continues the COUNT, which is not what the register
                       // pass is doing.
                       setPanel({
                         mode: "link", kind: "code", everything: true,
                         display: (panel.link && panel.link.display) || panel.code,
                         normalised: (panel.link && panel.link.normalised) || normaliseStyleCode(panel.code),
                         allCodes: panel.allCodes || null,
                         modelName: (panel.link && panel.link.modelName) || null,
                         tokens: (panel.link && panel.link.tokens) || null,
                         // Everything the picker had — including any owner the
                         // catalogue ranking cannot see on its own.
                         owners: (panel.link && panel.link.owners) || null,
                       });
                     } : null}
                     onClose={() => setPanel(null)} />
      )}

      {/* ── THE LINK PANEL — a scan must NEVER dead-end (owner spec
          2026-08-12) ── a clean label read nothing owns offers "this is the
          same shoe as…" with a product search. The pick files the reading
          through the existing labelAlias mechanism so the next scan resolves
          silently; "never registered" survives as the deliberate answer. */}
      {panel && panel.mode === "link" && (
        <LinkPanel key={`lnk_${panel.kind === "code" ? panel.normalised : (panel.tokens || []).join("_")}`}
                   panel={panel} products={products} busy={busy}
                   onPick={doLinkPick} onNote={doLinkNote} onClose={() => setPanel(null)} />
      )}

      {merge && (
        <MergeProducts initialLoser={merge.loser} initialSurvivor={merge.other}
                       products={products} allStock={allStock} registry={registry}
                       onEnsureStock={ensureAllStock}
                       onScanLookup={lookupBarcode}
                       onClose={() => setMerge(null)}
                       onMerged={refreshAfterMerge} />
      )}

      {/* MID-BAND CONFIRM — the candidate LARGE, one question, one tap. A yes
          files this reading as a further alias, so the next scan of it
          resolves silently; a no moves to the next candidate, then to search. */}
      {aliasConfirm && (() => {
        const cand = aliasConfirm.candidates[aliasConfirm.index];
        if (!cand) return null;
        return (
          <Panel busy={busy} title="Is this the shoe?" onClose={() => setAliasConfirm(null)}>
            <div style={{ textAlign: "center" }}>
              <Photo product={cand} size={220} radius={20} full />
              <div style={{ fontSize: 22, fontWeight: 900, margin: "16px 0 6px", lineHeight: 1.3 }}>{cand.name}</div>
              <div style={{ fontSize: 12.5, color: GRAY, marginBottom: 20 }}>
                Matched by this label's wording — confirm it and this reading files itself for next time.
              </div>
              <BigButton tone="green" disabled={busy} style={{ minHeight: 68, fontSize: 19 }}
                onClick={async () => {
                  const { tokens } = aliasConfirm;
                  setAliasConfirm(null);
                  addLabelAlias({ productId: cand.id, tokens }).catch(() => {});
                  setPanel(countPanelFor(cand));
                }}>
                ✓ YES — this is the shoe
              </BigButton>
              <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                <button type="button" disabled={busy}
                  onClick={() => {
                    const next = aliasConfirm.index + 1;
                    if (next < aliasConfirm.candidates.length) setAliasConfirm({ ...aliasConfirm, index: next });
                    else {
                      // Every candidate said no — same rule as everywhere else:
                      // never a dead end. The link panel takes over. The
                      // rejected candidates must NOT resurface as suggestions:
                      // the operator just said, one by one, that none of them
                      // is this shoe.
                      const { tokens, candidates, modelName } = aliasConfirm;
                      setAliasConfirm(null);
                      setPanel({ mode: "link", kind: "tokens", tokens, modelName: modelName || null,
                                 preview: `reading (${tokens.length} tokens): ${tokens.slice(0, 5).join(" ")}`,
                                 excludeIds: candidates.map((p) => p.id) });
                    }
                  }}
                  style={{ ...bGray, flex: 1, minHeight: 52, fontSize: 14 }}>
                  No — {aliasConfirm.index + 1 < aliasConfirm.candidates.length ? "show the next match" : "none of these"}
                </button>
                <button type="button" onClick={() => setAliasConfirm(null)}
                  style={{ ...bGhost, flex: 1, minHeight: 52, fontSize: 14 }}>Cancel</button>
              </div>
            </div>
          </Panel>
        );
      })()}

      {cameraOpen && (
        <CameraScanner title={tab === "register" ? "Scan the display" : "Scan the shoe"}
                       onScan={(code) => { setCameraOpen(false); handleCode(code); }}
                       onClose={() => setCameraOpen(false)} />
      )}

      <Toast msg={toast} />
    </div>
  );
}

// ─── LINK PANEL — a scan must NEVER dead-end (owner spec 2026-08-12) ─────────
// The Lacoste incident: the brand prints a DIFFERENT article reference per
// size (745SMA004-21G is the UK 6.5, 745SMA006-21G the UK 9.5 of ONE shoe), so
// a product registered off one size's label rejected every other size during
// the live hub count. This panel is the generic unblocking move for every
// brand that does this, known or not: a clean read nothing owns offers "this
// is the same shoe as…" with a product search. The pick files the reading
// through the EXISTING label-alias mechanism (PR #329/#334 — recordLabelCodes
// for a printed code, addLabelAlias for a token reading), so the next scan of
// this label resolves silently. No product record is created, merged or
// modified here — an alias row is the ONLY write. "Never registered" stays
// available as the deliberate second exit.
function LinkPanel({ panel, products, busy, onPick, onNote, onClose }) {
  const [q, setQ] = useState("");
  // UNCAPPED, like every other search in this file (the { limit: 12 } cap
  // silently truncated name searches once already — see the count search's
  // comment). Rendering is paged so a broad query cannot stall the phone.
  const LINK_PAGE = 12;
  const [linkShown, setLinkShown] = useState(LINK_PAGE);
  useEffect(() => { setLinkShown(LINK_PAGE); }, [q]);
  const hits = useMemo(() => (q.trim() ? searchProducts(products, q, { limit: Infinity }) : []), [products, q]);
  const shown = panel.kind === "code" ? (formatStyleCodeForDisplay(panel.normalised) || panel.display) : null;

  // ── RANKED SUGGESTIONS — the panel must NEVER be empty (owner spec
  // 2026-08-13, hardened same day after the SFA/SMA floor case) ── an empty
  // search box sent the operator hunting BY NAME, the exact duplicate-creating
  // behaviour the style-code system removes. buildLinkSuggestions ranks the
  // in-memory catalogue against everything this label gave us — code family,
  // same colour code, near-miss codes, shared code fragments, the printed
  // model name, the alias store's own candidates — with zero extra reads, and
  // fillToMin pads the tail with the closest catalogue rows (honestly worded)
  // so the operator ALWAYS gets photos to compare before falling back to
  // search. Tapping one goes through the SAME onPick as a search hit: the
  // operator decides, nothing auto-links (the tight auto-link threshold lives
  // in perSizeStyleCode.js and is untouched by any of this).
  const SUGGEST_PAGE = 10; // the owner asked for at least 10 on screen
  const suggestions = useMemo(() => {
    const ranked = buildLinkSuggestions({
    kind: panel.kind, normalised: panel.normalised, modelName: panel.modelName,
    tokens: panel.tokens, aliasCandidates: panel.aliasCandidates,
    // EVERY code-shaped token the label printed pools into this one ranked
    // list (owner spec 2026-08-13) — each row's reason names which token
    // found it, and the operator picks by photo.
    allCodes: panel.allCodes,
    // "Show me everything" must not silently drop the exact owners the picker
    // had just listed — the operator asked for the WHOLE list, and a list that
    // hides the rows they came from is a narrower answer than the one they
    // escaped (owner spec 2026-08-15). Off on the dead-end road, where exact
    // owners are by definition absent.
      includeExact: !!panel.everything,
      excludeIds: panel.excludeIds, products, fillToMin: SUGGEST_PAGE,
    });
    // ── OWNERS THE CATALOGUE RANKING CANNOT SEE (CodeRabbit, PR #371) ────────
    // buildLinkSuggestions ranks the in-memory catalogue, so a product a label
    // code identifies through the ALIAS store — never stamped on the product
    // row — cannot appear above. When this panel is the picker's "show me
    // everything" exit, dropping those owners would make the full list
    // NARROWER than the short list it replaced. They go in FIRST, as what they
    // are. This is the intake gate's addServerOwners, ported.
    const ex = new Set(panel.excludeIds || []);
    for (const o of [...(panel.owners || [])].reverse()) {
      if (!o || !o.product || ex.has(o.product.id)) continue;
      // It may ALREADY be here — but as a `fillToMin` filler reading "no code
      // or name overlap", which is the opposite of the truth for a product one
      // of these numbers actually identifies. A proven owner outranks anything
      // the catalogue ranking inferred, so the weaker row is replaced (its own
      // reasons ride along); a row that already scored exact is left alone.
      const at = ranked.findIndex((s) => s.product.id === o.product.id);
      if (at >= 0 && ranked[at].score >= TIER_SCORES.exact) continue;
      const prior = at >= 0 ? ranked.splice(at, 1)[0] : null;
      const codes = (o.codes || []).filter(Boolean);
      ranked.unshift({
        product: o.product,
        code: codes.length === 1 ? codes[0] : (prior && prior.code) || null,
        field: codes.length === 1 ? "confirmed" : (prior && prior.field) || null,
        tier: "exact", score: TIER_SCORES.exact, weak: false,
        reasons: [
          codes.length
            ? `a number on this label already identifies this product — matched ${codes.map((c) => formatStyleCodeForDisplay(c) || c).join(" · ")}`
            : "a number on this label already identifies this product",
          // Only a REAL prior tier is worth keeping; a filler's "no overlap"
          // line beside "already identifies this product" reads as a
          // contradiction.
          ...(prior && !prior.weak ? prior.reasons : []),
        ],
      });
    }
    return ranked;
  }, [panel, products]);
  const [suggestShown, setSuggestShown] = useState(SUGGEST_PAGE);
  // weak rows are BROWSING evidence (linkSuggestions.js) — when they are all
  // there is, the heading must say "closest we have", not claim a match
  // (substitute review, PR #353: prefix-cousins under "is it one of these?"
  // dressed weak rows up as suggestions).
  const anyRealMatch = suggestions.some((s) => !s.weak);

  // REACHED FROM THE PICKER ("show me everything") the opening claim would be
  // a lie — something DOES own one of this label's numbers, the operator just
  // said it isn't the shoe in their hand. Same panel, same mechanics, honest
  // words (owner spec 2026-08-15).
  const everything = !!panel.everything;

  return (
    <Panel busy={busy} title={everything ? "Everything close to this label" : "Nothing owns this label — link it"} onClose={onClose}>
      <div style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.5, marginBottom: 6 }}>
        {everything
          ? <>Every product close to this label's numbers — the ones that own them, and the ones that nearly do.</>
          : shown ? <>“{shown}” reads cleanly but isn't registered to any product.</>
                  : <>This label's wording doesn't match anything registered.</>}
      </div>
      <div style={{ fontSize: 12.5, color: GRAY, lineHeight: 1.55, marginBottom: 14 }}>
        Some brands print a different code on every size of the same shoe. If this is a shoe
        we already have, link it — the next scan of this label will resolve by itself.
      </div>

      {suggestions.length > 0 ? (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase",
                        color: "rgba(233,238,255,.55)", marginBottom: 8 }}>
            {anyRealMatch
              ? "Is it one of these? Compare the shoe in your hand to the photo."
              : "Nothing matched closely — the closest we have. Compare the photos carefully."}
          </div>
          {/* THE SHARED PICKER ROW (shared/CandidateCards, 2026-08-23) — the
              same renderer the choose panel, the intake gate, the merge
              picker and the assistant finder use. Photo large, name, code,
              and the reason naming which token found the row. A row is a
              button; the tap goes to onPick, which owns the filing. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <CandidateCards suggestions={suggestions} limit={suggestShown} photoSize={110} cta="Link →"
                            disabled={busy} onPick={(p) => onPick(p)} />
          </div>
          {suggestions.length > suggestShown && (
            <button type="button" onClick={() => setSuggestShown((n) => n + SUGGEST_PAGE)}
              style={{ width: "100%", marginTop: 8, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)",
                       color: "rgba(233,238,255,.75)", borderRadius: 12, minHeight: 44, fontSize: 13, fontWeight: 700,
                       cursor: "pointer", fontFamily: FONT }}>
              Show {suggestions.length - suggestShown} more suggestion{suggestions.length - suggestShown === 1 ? "" : "s"}
            </button>
          )}
        </div>
      ) : (
        // Reachable when the catalogue is empty OR excludeIds/merges have
        // exhausted it (closestCandidates honours both) — the honest last
        // resort, not dead code.
        <div style={{ fontSize: 12.5, color: AMBER, lineHeight: 1.5, marginBottom: 14,
                      background: "rgba(251,191,36,.06)", border: "1px solid rgba(251,191,36,.22)",
                      borderRadius: 10, padding: "8px 11px" }}>
          No registered code or label reading is close to this one — no suggestions to offer.
          If the shoe is in the catalogue, find it by name below.
        </div>
      )}

      <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", margin: "0 0 6px" }}>
        {suggestions.length > 0 ? "Not one of these? Search by name — the last resort:" : "Search by name:"}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={suggestions.length === 0}
             placeholder="This is the same shoe as…"
             style={{ ...input, width: "100%", boxSizing: "border-box", minHeight: 54, fontSize: 16, fontWeight: 600 }} />
      {hits.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 10 }}>
          {hits.slice(0, linkShown).map((p) => (
            <button key={p.id} type="button" disabled={busy} onClick={() => onPick(p)}
              style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", textAlign: "left",
                       cursor: "pointer", background: CARD, border: BORDER, borderRadius: 13 }}>
              <Photo product={p} size={52} radius={10} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                <div style={{ fontSize: 11.5, color: GRAY }}>
                  {p.styleCodeNormalised ? `${formatStyleCodeForDisplay(p.styleCodeNormalised)} · ` : ""}{realSizes(p).length} sizes
                </div>
              </div>
              <span style={{ fontSize: 12, fontWeight: 800, color: BLUE_L }}>Link →</span>
            </button>
          ))}
          {hits.length > linkShown && (
            <button type="button" onClick={() => setLinkShown((n) => n + LINK_PAGE)}
              style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)", color: "rgba(233,238,255,.75)",
                       borderRadius: 12, minHeight: 46, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
              Show more — {hits.length - linkShown} of {hits.length} matches below
            </button>
          )}
        </div>
      )}
      {q.trim() && hits.length === 0 && (
        <div style={{ fontSize: 13, color: GRAY, padding: "10px 2px" }}>No product matches “{q}”.</div>
      )}
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,.07)" }}>
        <BigButton tone="ghost" disabled={busy} onClick={onNote} style={{ minHeight: 52, fontSize: 14 }}>
          It's genuinely not in the catalogue — note as never registered
        </BigButton>
      </div>
    </Panel>
  );
}

// ─── CHOOSE PANEL — one code, several products: let the MACHINE look first ───
// (Owner spec 2026-08-08, superseding the 2026-08-07 ordering-only rule for
// REGISTERED SIBLING sets.) The code alone can never say which colourway the
// operator is holding — an automatic choice from the code would be wrong half
// the time, silently. So the decision comes from the SHOE:
//
//   1. quick photo → dominant colours (the existing capture + extraction path);
//   2. a previously ANSWERED question for this code whose stored palette
//      matches this photo resolves SILENTLY — the same physical shoe is never
//      asked twice (matchColourwayAnswers, fail-closed on any disagreement);
//   3. else the photo auto-selects ONLY when one candidate wins by a clear
//      margin over the runner-up (selectByColourAffinity — any missing stored
//      palette, washed-out photo or near tie refuses);
//   4. else the side-by-side picker asks, ordered likeliest-first — and the
//      human's tap (with its palette) is STORED so step 2 answers next time.
//
// UNexplained collisions (siblings=false) keep the human-only flow: those
// candidates may be the same shoe twice, and the merge question is not one a
// photo can answer. "None of these" is always present — a colourway we have
// no record for is a real answer, not a failure.
//
// ── EVERY TOKEN'S OWNERS, ONE LIST (owner spec 2026-08-15) ───────────────────
// The claimants handed in may now come from SEVERAL of a multi-token label's
// numbers, so each row names the number(s) that found it and the header stops
// claiming "one code" when the label's own numbers disagree. The rows render
// through shared/CandidateCards.jsx — the SAME renderer the admin intake gate
// uses for its "is it one of these?" list — so there is one card in the app,
// not two. Ordering (colour affinity) and the leader's highlight survive as
// the list order and `highlightId`.
function ChoosePanel({ panel, tab, busy, onPick, onNone, onMerge, onShowAll, onClose }) {
  const [photoColours, setPhotoColours] = useState(null);
  const [shooting, setShooting] = useState(false);
  const [autoNote, setAutoNote] = useState(null);
  const fileRef = useRef(null);
  const siblings = !!panel.siblings;

  // Candidates enriched with palettes. Most existing products carry no stored
  // dominantColours (the field only lands when a shoe photo was taken at
  // registration) — without this, the margin decision would fail closed on
  // every legacy product forever. The palette is computed once from the
  // product's own stored photo (CORS-enabled bucket) and kept in-session;
  // nothing is written back. A photo that cannot be read stays palette-less,
  // and selectByColourAffinity then refuses to auto-pick — fail closed.
  const paletteCache = useRef({});
  const [enriched, setEnriched] = useState(null);
  const enrichCandidates = async () => {
    const list = await Promise.all(panel.claimants.map(async (p) => {
      if (!p) return p;
      if (Array.isArray(p.dominantColours) && p.dominantColours.length) return p;
      if (!(p.id in paletteCache.current)) {
        paletteCache.current[p.id] = p.photoUrl ? await extractDominantColours(p.photoUrl).catch(() => []) : [];
      }
      const dc = paletteCache.current[p.id];
      return dc && dc.length ? { ...p, dominantColours: dc } : p;
    }));
    setEnriched(list);
    return list;
  };
  const candidates = enriched || panel.claimants;
  const ordered = photoColours ? orderByColourAffinity(candidates, photoColours) : candidates;

  // Earlier answers for this code — fetched once; a failed fetch degrades to
  // asking (never to a broken picker). Only sibling sets use them.
  const [answers, setAnswers] = useState(null);
  useEffect(() => {
    if (!siblings || !panel.code) return;
    let cancelled = false;
    fetchColourwayAnswers(normaliseStyleCode(panel.code))
      .then((rows) => { if (!cancelled) setAnswers(rows); })
      .catch(() => { if (!cancelled) setAnswers([]); });
    return () => { cancelled = true; };
  }, [siblings, panel.code]);

  // The pick IS the answer — store it against the shoe's signature (code +
  // the palette of the photo that DROVE this pick) so the question is never
  // asked twice for this physical shoe. The palette is passed EXPLICITLY by
  // the photo handler: the auto path decides before setPhotoColours commits,
  // so reading the state here would record the PREVIOUS photo's palette (or
  // none) against this answer — a stale signature that could silently
  // resolve a different shoe to the wrong colourway later (Kimi review,
  // PR #334). Best-effort: a failed store just means one more ask.
  const pick = (p, { remember = true, palette = photoColours } = {}) => {
    if (remember && siblings && panel.code && palette) {
      recordColourwayAnswer({
        code: normaliseStyleCode(panel.code), productId: p.id, palette,
      }).catch(() => {});
    }
    onPick(p);
  };

  async function handleShoePhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setShooting(true);
    try {
      const colours = await extractDominantColours(file);
      if (!colours.length) { setPhotoColours(null); return; }
      if (siblings) {
        // Step 2 — the remembered answer. Already human-vouched, so it needs
        // no re-remembering; fail-closed matching inside.
        const remembered = matchColourwayAnswers(answers || [], colours);
        const rememberedProduct = remembered ? panel.claimants.find((c) => c && c.id === remembered) : null;
        if (rememberedProduct) { pick(rememberedProduct, { remember: false }); return; }
        // Step 3 — the margin decision, against every candidate's stored
        // image (palettes computed on the fly where not stored). `auto` only
        // on a clear win — and an auto pick is NEVER stored as an answer:
        // the answer store is human decisions only, or a margin-cleared guess
        // could later bypass the margin through step 2 (CodeRabbit, PR #334).
        // Only the HUMAN's tap below is remembered.
        const withPalettes = await enrichCandidates();
        const decided = selectByColourAffinity(withPalettes, colours);
        if (decided.kind === "auto") { pick(decided.product, { remember: false }); return; }
        setAutoNote("The photo can't separate these on colour — tap the shoe in your hand.");
      }
      setPhotoColours(colours);
    } finally { setShooting(false); }
  }

  // The card rows, in the shared renderer's shape. `reasons` carries WHICH of
  // the label's numbers found this product — the whole point of the merged
  // list — and the colour leader's hint, which used to be a separate line.
  const rows = ordered.map((p, i) => {
    const codes = (panel.matchedCodes && panel.matchedCodes[p.id]) || [];
    // A single-code picker (a barcode duplicate, one claimed code) still names
    // its number on every row: the operator should never have to infer it.
    const shownCodes = codes.length ? codes : (panel.code ? [panel.code] : []);
    const reasons = [];
    if (shownCodes.length) {
      reasons.push(`matched ${shownCodes.map((c) => formatStyleCodeForDisplay(c) || c).join(" · ")}`);
    }
    if (photoColours && i === 0) reasons.push("closest colour match — check it, don't trust it");
    return {
      product: p,
      code: shownCodes.length === 1 ? shownCodes[0] : null,
      field: shownCodes.length === 1 ? "confirmed" : null,
      reasons,
    };
  });

  return (
    <Panel busy={busy} title={siblings ? "Which colourway is it?"
                 : panel.multiToken ? "This label's numbers name more than one product"
                 : "One code, more than one product"} onClose={onClose}>
      <div style={{ fontSize: 14.5, color: siblings ? "#CFE0FF" : "#FDE9B0", lineHeight: 1.5, marginBottom: 14 }}>
        {siblings ? (
          <>“{panel.code}” is on <strong>{panel.claimants.length} colourways</strong> — the label can't
            tell them apart, but you can. Tap the shoe in your hand.</>
        ) : panel.multiToken ? (
          <>This label prints more than one number, and between them they name{" "}
            <strong>{panel.claimants.length + (panel.unloadedIds?.length || 0)} products</strong> —
            every one of them is below. Tap the shoe in your hand; nothing is guessed for you.</>
        ) : (
          <>“{panel.code}” is on <strong>{panel.claimants.length + (panel.unloadedIds?.length || 0)} products</strong>.
            Tap the one in your hand — nothing is guessed for you.</>
        )}
      </div>

      <input ref={fileRef} type="file" accept="image/*" capture="environment"
             onChange={handleShoePhoto} style={{ display: "none" }} />
      <button type="button" disabled={busy || shooting} onClick={() => fileRef.current && fileRef.current.click()}
        style={{ ...bGhost, fontSize: 12.5, minHeight: 44, marginBottom: 12, width: "100%" }}>
        {shooting ? "Reading the colours…"
          : photoColours ? "📷 Photo taken — likely match is first. Retake?"
          : siblings ? "📷 Photo the shoe — a clear colour match picks it for you"
          : "📷 Quick photo of the shoe (optional) — puts the likely match first"}
      </button>
      {autoNote && (
        <div style={{ fontSize: 12, color: AMBER, margin: "-4px 0 10px", lineHeight: 1.5 }}>{autoNote}</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <CandidateCards suggestions={rows} onPick={(p) => pick(p)} disabled={busy}
                        limit={rows.length} photoSize={120} cta="TAP"
                        highlightId={photoColours && rows[0] ? rows[0].product.id : null} />
      </div>

      {/* Ownership could not be fully checked. The list still stands — every
          candidate below is real — but it must not read as complete
          (CodeRabbit, PR #371). */}
      {panel.sweepFailed && (
        <div style={{ fontSize: 12, color: AMBER, marginTop: 10, lineHeight: 1.5 }}>
          The label-code index couldn't be reached, so a product registered only under one of
          this label's other numbers may be missing here. Use “show me everything” if none of
          these is the shoe.
        </div>
      )}

      {(panel.unloadedIds || []).length > 0 && (
        <div style={{ fontSize: 12, color: AMBER, marginTop: 10, lineHeight: 1.5 }}>
          {panel.unloadedIds.length} more product{panel.unloadedIds.length > 1 ? "s" : ""} own this code but
          {panel.unloadedIds.length > 1 ? " aren't" : " isn't"} loaded on this device — reload before trusting this list.
        </div>
      )}

      {/* ── THE TWO "NOT ONE OF THESE" ANSWERS ────────────────────────────
          They are DIFFERENT answers and both must survive. "Show me
          everything" (the admin gate's escape, ported 2026-08-15) says the
          shoe is probably in the catalogue but not on this short list — it
          opens the link panel's full ranked list, pooling every token, with
          free search under it. "It's a new colourway" says the catalogue has
          no record of this shoe at all, and files the sighting. Offering only
          the second one is what made an incomplete list look like a complete
          one. */}
      {onShowAll && (
        <div style={{ marginTop: 14 }}>
          <BigButton tone="blue" disabled={busy} onClick={onShowAll}>
            It's not one of these — show me everything
          </BigButton>
        </div>
      )}

      <div style={{ marginTop: 14 }}>
        <BigButton tone="ghost" disabled={busy} onClick={onNone}>
          None of these — it's a new colourway
        </BigButton>
      </div>

      {/* The merge route survives ONLY for unexplained collisions. Registered
          siblings are two real products — offering to merge them invites
          destroying a colourway. */}
      {!siblings && (
        <button type="button" disabled={busy} onClick={onMerge}
          style={{ ...bGhost, fontSize: 12.5, minHeight: 44, marginTop: 10, width: "100%" }}>
          ⇄ These are the SAME product twice — review &amp; merge…
        </button>
      )}
    </Panel>
  );
}

// ─── REGISTER PANEL — one screen, two facts, one save ────────────────────────
// The operator found the shoe already (search / the unregistered list / the
// optional barcode shortcut). This panel attaches BOTH facts to the existing
// product in a single action: the manufacturer STYLE NUMBER read off the label
// INSIDE the tongue, and the SIZE currently on display. The size grid stays
// visually dominant; nothing here creates a product.
function RegisterPanel({ panel, hub, registered, duplicates, products, busy, allStock, registry, identityMap,
                         onRegister, onExtra, onMerge, onClose }) {
  const { product } = panel;
  const sizes = realSizes(product);
  const [size, setSize] = useState(panel.size && sizes.includes(String(panel.size)) ? String(panel.size) : null);
  const [qty, setQty] = useState(1);
  // FACT 3 — which shop floor the display stands on (owner spec 2026-08-12:
  // one display SLOT per product per store; the count reads the slot). Required
  // for a NEW registration; on an already-registered display it is the way to
  // attach the store a legacy row never captured.
  const [dispStore, setDispStore] = useState(null);

  // ── The style-number step's state ──────────────────────────────────────────
  const codeOnFile = product.styleCodeNormalised || null;
  const [chosenCode, setChosenCode] = useState(null);      // display form, chosen or typed
  const [codeSource, setCodeSource] = useState(null);      // "label" | "manual"
  const [labelPhoto, setLabelPhoto] = useState(null);      // prepareLabelPhoto result, evidence
  const [skipReason, setSkipReason] = useState(null);
  const [skipOpen, setSkipOpen] = useState(false);
  const [aliasTokens, setAliasTokens] = useState(null);    // a label READING (no printed code)
  const [allCodes, setAllCodes] = useState(null);          // every code token on a multi-token label
  const [onFileReaderOpen, setOnFileReaderOpen] = useState(false); // optional alias capture for coded products

  // The shared tongue-label reader hands back the chosen code — one capture
  // path for BOTH passes (owner reversal 2026-08-06), never a second build.
  const takeCode = (code, { source, labelPhoto: photo, allCodes: codes = null, tokens = null, tokensAgreed = false }) => {
    setChosenCode(code);
    setCodeSource(source);
    setLabelPhoto(source === "label" ? photo : null);
    // Every code-shaped token the label printed (multi-token labels) — the
    // save files them ALL as identities of this product (owner spec 2026-08-08).
    setAllCodes(Array.isArray(codes) && codes.length > 1 ? codes : null);
    // The label's WORDING files as an alias beside the codes ONLY when it
    // passed the ≥2-of-3 frame agreement (the reader says so in
    // tokensAgreed). A coded read's wording is one frame's OCR — it ranks
    // suggestions, it is never written as a permanent identity (review, PR
    // #417: a glare-frame "MOTI0N" in /label_aliases is forever). Never into
    // styleCodeNormalised either way; a typed code carries no wording.
    setAliasTokens(source === "label" && tokensAgreed && Array.isArray(tokens) && tokens.length >= 2 ? tokens : null);
    setSkipReason(null);
  };
  // A reading with no printed article number: filed as an ALIAS on save —
  // never into styleCodeNormalised, so a product that already carries a code
  // simply gains another way to be found (no immutability dead end, ever).
  const takeTokens = (tokens) => {
    setAliasTokens(tokens);
    setChosenCode(null);
    setCodeSource(null);
    setLabelPhoto(null);
    setSkipReason(null);
  };

  // The collision fence — but no longer a wall. A code some OTHER live product
  // carries CHANGES MEANING here (owner spec 2026-08-07): the operator has
  // already found and selected this product, a human has vouched for the
  // identity, so the collision is a QUESTION — "same shoe, or a different
  // colourway?" — never an automatic duplicate and never a silent save.
  //   same shoe          → the genuine duplicate: route to the existing merge.
  //   different colourway → registered as a SIBLING owner via styleCodeSibling;
  //                         both keep the code, neither is flagged.
  const conflictOwners = chosenCode ? styleCodeOwners(chosenCode, products, product.id) : [];
  // Confident code-relatives of OTHER products (family / misread / truncated /
  // pending-exact) — the non-blocking wrong-shoe heads-up below. Exact owners
  // are the collision question's job, colourway near-misses are normal stock.
  const nearRelatives = useMemo(() => {
    const norm = chosenCode ? normaliseStyleCode(chosenCode) : null;
    if (!norm) return [];
    return codeSuggestions(norm, products)
      .filter((s) => s.product.id !== product.id
        && (s.tier === "family" || s.tier === "misread" || s.tier === "truncated" || s.tier === "pendingExact"))
      // codeSuggestions returns catalogue-iteration order; the note shows ONE
      // relative, so it must be the STRONGEST, not the first encountered
      // (Sonnet + Kimi substitute review, PR #351 — their one shared finding).
      .sort((a, b) => b.score - a.score);
  }, [chosenCode, products, product.id]);
  // Answered "different colourway" for THIS code (or the index already lists
  // this product as a sibling owner — checked below). Keyed by the normalised
  // code so re-entering a different code re-asks.
  const [siblingOkFor, setSiblingOkFor] = useState(null);
  const [siblingBusy, setSiblingBusy] = useState(false);
  const [siblingErr, setSiblingErr] = useState(null);
  const chosenNormalised = chosenCode ? normaliseStyleCode(chosenCode) : null;
  const siblingOk = !!chosenNormalised && siblingOkFor === chosenNormalised;

  // If the index ALREADY registers this product and the conflicting owner(s)
  // as siblings of this code — a previously answered pair — don't re-ask.
  useEffect(() => {
    let stale = false;
    if (!chosenNormalised || !conflictOwners.length || siblingOk) return undefined;
    lookupStyleClaim(chosenNormalised).then((claim) => {
      if (stale || !claim) return;
      const ids = [product.id, ...conflictOwners.map((p) => p.id)];
      if (allRegisteredSiblings(claim, ids)) setSiblingOkFor(chosenNormalised);
    }).catch(() => {});
    return () => { stale = true; };
    // conflictOwners is derived from chosenCode+products; the code is the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenNormalised, product.id, siblingOk]);

  // Order matters: a captured READING outranks the null default even when a
  // code is on file — the store files it as an alias alongside the code.
  const styleCodePayload = skipReason
    ? { skipped: skipReason }
    : chosenCode
      ? { code: chosenCode, source: codeSource || "manual", labelPhoto: codeSource === "label" ? labelPhoto : null,
          ...(allCodes ? { allCodes } : {}),
          // The wording files as an alias ALONGSIDE the code (registerDisplayUnit
          // files aliasTokens whenever present, code or no code).
          ...(aliasTokens ? { aliasTokens } : {}) }
      : aliasTokens
        ? { aliasTokens }
        : null;
  const styleReady = styleStepSatisfied(product, styleCodePayload)
    && collisionQuestion({ conflictOwners, siblingOk }) !== "ask";

  const regFor = (s) => registered[`${product.id}__${stockSizeKey(s)}`] || null;
  const marks = {};
  for (const s of sizes) { const r = regFor(s); if (r) marks[s] = `✓${r.qty > 1 ? ` ${r.qty}` : ""}`; }

  const dup = openDuplicateFor(product.id, duplicates);
  const dupOther = dup ? products.find((p) => p && p.id === dup.otherId) : null;
  const existing = size ? regFor(size) : null;

  const stockLocs = allStock ? locationsHolding(product.id, allStock) : null;

  const SKIP_LABELS = {
    label_unreadable: "Label is there but unreadable",
    label_missing: "Tongue label is missing",
    no_code_exists: "This brand prints no style number",
  };

  return (
    <Panel busy={busy || siblingBusy} title="Register display" onClose={onClose}>
      {/* The shoe the operator selected — photo, name, where its stock is. */}
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 10 }}>
        <Photo product={product} size={84} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>{product.name}</div>
          <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>Adds to {cleanupHubLabel(hub)} stock for the size you pick</div>
          {/* THE CODE, ON THE REGISTER PANEL (owner spec 2026-08-23) — what
              this product ALREADY answers to, before anything new is captured
              below. Copyable in one tap. */}
          <IdentityLine {...identityFor(product, identityMap)} />
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
        {stockLocs === null && <span style={{ fontSize: 11.5, color: GRAY }}>Loading stock by location…</span>}
        {stockLocs && stockLocs.length === 0 && <span style={{ fontSize: 11.5, color: GRAY }}>No stock recorded anywhere yet.</span>}
        {(stockLocs || []).map(({ loc, qty: q }) => (
          <span key={loc} style={{ fontSize: 12, fontWeight: 800, padding: "5px 10px", borderRadius: 9,
                                   fontVariantNumeric: "tabular-nums",
                                   background: q < 0 ? "rgba(248,113,113,.12)" : "rgba(74,127,255,.1)",
                                   border: q < 0 ? "1px solid rgba(248,113,113,.35)" : "1px solid rgba(74,127,255,.28)",
                                   color: q < 0 ? "#FFC9C9" : "#CFE0FF" }}>
            {labelFor(loc, registry)} · {q}
          </span>
        ))}
      </div>

      {dup && (
        <div style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.35)", borderRadius: 13,
                      padding: "11px 13px", marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: AMBER }}>Possible duplicate</div>
          <div style={{ fontSize: 12.5, color: "rgba(253,233,176,.85)", margin: "4px 0 9px" }}>
            This product shares a style number with {dupOther ? <strong>{dupOther.name}</strong> : "another product"}.
          </div>
          <button type="button" onClick={() => onMerge(product, dupOther)}
            style={{ ...bGray, fontSize: 13, minHeight: 42 }}>⇄ Review &amp; merge…</button>
        </div>
      )}

      {/* ── FACT 1 — THE STYLE NUMBER, off the label INSIDE the tongue ──────
          NOT a shop barcode sticker and NOT the box label. Copy stays explicit
          everywhere so the operator can never confuse the two scans. */}
      <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".05em", margin: "0 0 4px" }}>
        1 · STYLE NUMBER — the label <u>inside the tongue</u>
      </div>
      <div style={{ fontSize: 12, color: GRAY, marginBottom: 10 }}>
        Fold the tongue forward: the small printed label with a code like CT8527-016.
        Not the shop barcode sticker, not the box.
      </div>

      {codeOnFile ? (
        <div style={{ marginBottom: 18 }}>
          <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                        padding: "12px 14px", fontSize: 14, color: "#B7F0CC" }}>
            ✓ Style number already on file: <strong>{product.styleCode || formatStyleCodeForDisplay(codeOnFile)}</strong>
            <div style={{ fontSize: 11.5, color: GRAY, marginTop: 4 }}>
              Nothing to capture — check it matches the tongue label of the shoe in your hand.
            </div>
          </div>
          {/* A coded product can STILL gain a label reading as a further way to
              be found — an alias, never a second code, so the immutability
              rule cannot object (owner mandate: never a dead end). */}
          {aliasTokens ? (
            <div style={{ marginTop: 10, fontSize: 12.5, color: "#B7F0CC" }}>
              ✓ Label wording captured too ({aliasTokens.slice(0, 4).join(" · ")}{aliasTokens.length > 4 ? " …" : ""}) —
              it files as an extra way to find this shoe.
              <button type="button" onClick={() => setAliasTokens(null)}
                style={{ ...bGhost, fontSize: 11.5, minHeight: 34, padding: "0 10px", marginLeft: 8 }}>✕</button>
            </div>
          ) : !onFileReaderOpen ? (
            <button type="button" onClick={() => setOnFileReaderOpen(true)}
              style={{ background: "none", border: "none", color: "rgba(233,238,255,.42)", textDecoration: "underline",
                       fontSize: 12, marginTop: 8, cursor: "pointer", fontFamily: FONT }}>
              Also capture the label wording (optional)
            </button>
          ) : (
            <div style={{ marginTop: 10 }}>
              <TongueLabelReader busy={busy} onCode={takeCode} onTokens={takeTokens} />
            </div>
          )}
        </div>
      ) : chosenCode && conflictOwners.length === 0 ? (
        <div style={{ marginBottom: 18 }}>
          <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                        padding: "12px 14px", fontSize: 14, color: "#B7F0CC",
                        display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1 }}>✓ Style number: <strong>{chosenCode}</strong> <span style={{ color: GRAY, fontSize: 11.5 }}>({codeSource === "label" ? "read off the tongue label" : "typed"})</span></span>
            <button type="button" onClick={() => { setChosenCode(null); setCodeSource(null); }}
              style={{ ...bGhost, fontSize: 12, minHeight: 38, padding: "0 12px" }}>✎ Change</button>
          </div>
          {/* NEAR-RELATIVE HEADS-UP (owner spec 2026-08-13) — non-blocking.
              The exact-collision question above handles a code another product
              CARRIES; this catches a code one step away from one (per-size
              family, one-character misread, truncated read). Wrong-shoe
              registrations are silent count corruption — a heads-up costs one
              glance at the photo the operator already vouched for. */}
          {nearRelatives.length > 0 && (
            <div style={{ marginTop: 8, background: "rgba(251,191,36,.06)", border: "1px solid rgba(251,191,36,.25)",
                          borderRadius: 11, padding: "9px 12px", fontSize: 12.5, color: "#FDE9B0", lineHeight: 1.5 }}>
              Heads-up: {chosenCode} is close to “{nearRelatives[0].product.name}”
              ({formatStyleCodeForDisplay(nearRelatives[0].code)} — {nearRelatives[0].reason}).
              Make sure the shoe you're holding is <strong>{product.name}</strong> before saving.
            </div>
          )}
        </div>
      ) : chosenCode && conflictOwners.length > 0 && !siblingOk ? (
        /* ── THE COLLISION QUESTION (owner spec 2026-08-07) ─────────────────
           The operator has the shoe in hand and has already vouched for the
           product above. The code being on another product is therefore ONE
           question, answered by a human, recorded either way — never a block,
           never an automatic merge, never silent. Both products are shown
           LARGE with photos: colour lives in the photo, not the name. */
        <div style={{ background: "rgba(74,127,255,.06)", border: "1px solid rgba(74,127,255,.35)", borderRadius: 13,
                      padding: "14px", marginBottom: 18 }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, marginBottom: 10 }}>
            {chosenCode} is already on {conflictOwners.length > 1 ? `${conflictOwners.length} shoes` : "this shoe"}:
          </div>
          {/* EVERY conflicting owner is shown — the answer below covers all of
              them, so the operator must see all of them. Showing one of three
              and resolving three would be a silent decision about the other two. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
            {[...conflictOwners, product].map((p, i) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: 12,
                                       background: CARD, border: BORDER, borderRadius: 14 }}>
                <Photo product={p} size={110} radius={12} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.3 }}>{p.name}</div>
                  <div style={{ fontSize: 11.5, color: GRAY, marginTop: 3 }}>
                    {i < conflictOwners.length ? "Already carries this code" : "The product you selected"}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13.5, color: "#CFE0FF", lineHeight: 1.55, marginBottom: 12 }}>
            <strong>Is {conflictOwners.length > 1 ? "any of those the same shoe" : "that the same shoe"}, or a
            different colourway?</strong> The tongue label prints no colour, so one code on several
            colourways is normal — look at the photos.
          </div>
          {siblingErr && (
            <div style={{ fontSize: 12.5, color: RED, marginBottom: 10 }}>{siblingErr}</div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <BigButton tone="blue" disabled={busy || siblingBusy}
              onClick={async () => {
                // DIFFERENT COLOURWAY → registered as a sibling, both keep the
                // code, neither is flagged. The answer is recorded server-side.
                setSiblingBusy(true); setSiblingErr(null);
                try {
                  // ONE answer per conflicting owner: with three products on a
                  // code, "different colourway" must register this product
                  // against EVERY one of them, or the unanswered pairs would be
                  // resolved silently the moment styleReady opens. (The first
                  // call registers the sibling; the rest are idempotent
                  // alreadyOwner confirmations that record the answer.)
                  for (const other of conflictOwners) {
                    await answerStyleCodeSibling({
                      action: "differentColourway", code: chosenNormalised,
                      productId: product.id, otherId: other.id,
                    });
                  }
                  setSiblingOkFor(chosenNormalised);
                } catch (err) {
                  setSiblingErr(`Couldn't record that (${err?.message || err}) — try again.`);
                } finally { setSiblingBusy(false); }
              }}>
              {siblingBusy ? "Recording…" : conflictOwners.length > 1 ? "DIFFERENT colourway to ALL of these — keep them all" : "DIFFERENT colourway — keep both"}
            </BigButton>
            <BigButton tone="ghost" disabled={busy || siblingBusy}
              onClick={async () => {
                // SAME SHOE → the genuine duplicate. Record the answer, then the
                // EXISTING merge flow takes over — nothing merges from here.
                answerStyleCodeSibling({
                  action: "sameShoe", code: chosenNormalised,
                  productId: product.id, otherId: conflictOwners[0].id,
                }).catch(() => {});
                onMerge(product, conflictOwners[0]);
              }}>
              {conflictOwners.length > 1 ? "SAME as one of these — review & merge…" : "SAME shoe — review & merge…"}
            </BigButton>
            <button type="button" onClick={() => { setChosenCode(null); setCodeSource(null); setSiblingErr(null); }}
              style={{ ...bGhost, fontSize: 13, minHeight: 44 }}>Re-enter the code</button>
          </div>
        </div>
      ) : chosenCode && conflictOwners.length > 0 && siblingOk ? (
        <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                      padding: "12px 14px", marginBottom: 18, fontSize: 14, color: "#B7F0CC" }}>
          ✓ Style number: <strong>{chosenCode}</strong> — shared with{" "}
          {conflictOwners.map((p) => p.name).join(", ")} as a
          <strong> different colourway</strong>. All keep the code; none is flagged.
        </div>
      ) : aliasTokens ? (
        <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                      padding: "12px 14px", marginBottom: 18, fontSize: 14, color: "#B7F0CC",
                      display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>✓ Label reading captured — no printed article number; the label's own wording
            ({aliasTokens.slice(0, 4).join(" · ")}{aliasTokens.length > 4 ? " …" : ""}) will identify this shoe.</span>
          <button type="button" onClick={() => setAliasTokens(null)}
            style={{ ...bGhost, fontSize: 12, minHeight: 38, padding: "0 12px" }}>✎ Retake</button>
        </div>
      ) : skipReason ? (
        <div style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 13,
                      padding: "12px 14px", marginBottom: 18, fontSize: 13, color: "rgba(233,238,255,.75)",
                      display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>No style number — {SKIP_LABELS[skipReason]}</span>
          <button type="button" onClick={() => setSkipReason(null)}
            style={{ ...bGhost, fontSize: 12, minHeight: 38, padding: "0 12px" }}>✎ Change</button>
        </div>
      ) : (
        <div style={{ marginBottom: 18 }}>
          <TongueLabelReader busy={busy} onCode={takeCode} onTokens={takeTokens} />
          {!skipOpen ? (
            <button type="button" onClick={() => setSkipOpen(true)}
              style={{ background: "none", border: "none", color: "rgba(233,238,255,.42)", textDecoration: "underline",
                       fontSize: 12, marginTop: 10, cursor: "pointer", fontFamily: FONT }}>
              This shoe has no readable style number
            </button>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 10 }}>
              {STYLE_SKIP_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => { setSkipReason(r); setSkipOpen(false); }}
                  style={{ ...bGhost, fontSize: 12.5, minHeight: 42 }}>{SKIP_LABELS[r]}</button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── FACT 2 — THE SIZE ON DISPLAY (the dominant control) ───────────── */}
      <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".05em", margin: "0 0 10px" }}>
        2 · WHICH SIZE IS ON DISPLAY?
      </div>
      <SizeGrid sizes={sizes} chosen={size} onPick={setSize} marks={marks} disabled={busy} />

      {/* ── FACT 3 — WHICH SHOP the display stands on ─────────────────────
          Feeds the display SLOT (one per product per store) that the count
          reads as "1 on display at Marathon PE". Required on a new
          registration; on an existing one it attaches the store a legacy
          row never captured (no stock moves — the movement id dedupes). */}
      {size && (
        <div style={{ margin: "18px 0 0" }}>
          <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".05em", margin: "0 0 10px" }}>
            3 · WHICH SHOP IS THIS DISPLAY AT?
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            {/* The shop floors THIS hub feeds (the registry's backStock map). */}
            {displayStoresForHub(hub).map((s) => (
              <button key={s} type="button" disabled={busy} onClick={() => setDispStore(s)}
                style={{ flex: 1, minHeight: 56, borderRadius: 14, cursor: "pointer", fontSize: 16, fontWeight: 800, fontFamily: FONT,
                         background: dispStore === s ? "rgba(74,222,128,.22)" : "rgba(74,127,255,.13)",
                         border: dispStore === s ? "2px solid rgba(74,222,128,.9)" : "2px solid rgba(74,127,255,.45)",
                         color: dispStore === s ? "#B7F0CC" : "#D7E3FF" }}>
                {displayStoreLabel(s)}
              </button>
            ))}
          </div>
        </div>
      )}

      {size && !existing && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 14, margin: "20px 0" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "rgba(233,238,255,.8)", flex: 1 }}>
              How many size <SizeTag size={size} item={product} /> on display?
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button type="button" disabled={busy || qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}
                style={{ ...bGray, minWidth: 52, minHeight: 52, fontSize: 22, borderRadius: 13 }}>−</button>
              <span style={{ fontSize: 24, fontWeight: 900, minWidth: 34, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{qty}</span>
              <button type="button" disabled={busy} onClick={() => setQty((q) => q + 1)}
                style={{ ...bGray, minWidth: 52, minHeight: 52, fontSize: 22, borderRadius: 13 }}>+</button>
            </div>
          </div>
          {/* ONE action, ALL THREE facts. Disabled until the style-number step
              is satisfied (on file, captured, or deliberately skipped), a size
              is picked AND the shop is named — never split into a second
              screen. */}
          <BigButton tone="green" disabled={busy || !styleReady || !dispStore}
                     onClick={() => onRegister({ product, size, qty, styleCode: styleCodePayload, store: dispStore })}
                     style={{ minHeight: 68, fontSize: 19 }}>
            ✓ REGISTER — size {size}{codeOnFile || chosenCode ? " + style number" : aliasTokens ? " + label reading" : ""}
          </BigButton>
          {!styleReady && (
            <div style={{ fontSize: 12, color: AMBER, marginTop: 8 }}>
              {conflictOwners.length > 0 && !siblingOk
                ? "Answer the question above first — same shoe, or a different colourway?"
                : "Capture the style number off the tongue label first (or mark it unreadable)."}
            </div>
          )}
          {styleReady && !dispStore && (
            <div style={{ fontSize: 12, color: AMBER, marginTop: 8 }}>
              Pick which shop the display stands at — the count needs to know where it is.
            </div>
          )}
        </>
      )}

      {size && existing && (
        <div style={{ marginTop: 20 }}>
          <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                        padding: "12px 14px", margin: "18px 0 12px", fontSize: 14, color: "#B7F0CC" }}>
            ✓ Already registered — {existing.qty} unit{existing.qty > 1 ? "s" : ""} of size <SizeTag size={size} item={product} />.
            Registering it again adds nothing.
          </div>
          {/* Attaching the store to an existing registration is the supported
              migration for pre-slot rows: no stock moves, only the slot files. */}
          <BigButton tone="blue" disabled={busy || !dispStore}
                     onClick={() => onRegister({ product, size, qty: existing.qty || 1, styleCode: styleCodePayload, store: dispStore })}>
            Save which shop this display is at{dispStore ? ` — ${displayStoreLabel(dispStore)}` : ""}
          </BigButton>
          <div style={{ height: 10 }} />
          <BigButton tone="ghost" disabled={busy} onClick={() => onExtra({ product, size, store: dispStore })}>
            This is a SECOND physical display — add one more
          </BigButton>
        </div>
      )}
    </Panel>
  );
}

// ─── COUNT PANEL — scan → size (dominant) → confirm the SHELF → continue ─────
// The counter is only ever asked about what should physically be in front of
// them: booked − known off-shelf = EXPECTED ON SHELF (owner spec 2026-08-12).
// The breakdown renders in plain warehouse language ("12 booked · 1 on display
// at Marathon PE · expect 11 here"), the big number is the SHELF expectation,
// and every write carries offShelf so an adjustment moves the shelf figure and
// never destroys a unit the system knows is elsewhere.
function CountPanel({ panel, hub, hubStock, counted, busy, canAdjust, offSources, offError, onRetryOffShelf, registry, identityMap, onRecord, onClose }) {
  const { product } = panel;
  const cells = hubStock[product.id] || {};
  // Every category at Hub 3: a non-footwear product's one-size "_" cell is a
  // real cell, and a one-size product with no size run counts as "_".
  const allCategories = countsAllCategories(hub);
  const sizeKeys = useMemo(() => {
    const fromCells = Object.keys(cells).filter((k) => isCountableCellKey(k, product, allCategories));
    const fromSizes = realSizes(product).map(stockSizeKey);
    const keys = [...new Set([...fromCells, ...fromSizes])];
    if (!keys.length && allCategories && isOneSizeCountable(product)) keys.push(stockSizeKey(null));
    return keys;
  }, [cells, product, allCategories]);
  // The scanned size's cell key; a product with ONE countable size takes that
  // one whatever its barcode row spells (no size, "One Size", "OS"…).
  const scannedRaw = panel.size ? stockSizeKey(String(panel.size)) : null;
  const scannedKey = scannedRaw && sizeKeys.includes(scannedRaw) ? scannedRaw : (sizeKeys.length === 1 ? sizeKeys[0] : scannedRaw);
  const [sizeKey, setSizeKey] = useState(scannedKey && sizeKeys.includes(scannedKey) ? scannedKey : null);
  const [actual, setActual] = useState(panel.tally && scannedKey && sizeKeys.includes(scannedKey) ? String(panel.tally) : "");
  // Each further scan of this product+size raises the count by one (HubCleanup
  // handleCode). It lands in the count box for the scanned size only.
  useEffect(() => {
    if (panel.tally && scannedKey && sizeKey === scannedKey) setActual(String(panel.tally));
  }, [panel.tally, sizeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const unitWord = productIsFootwear(product) ? "pairs" : "units";

  // A display can change size MID-COUNT (one sells, another goes out). The
  // slots half of the off-shelf picture is re-read one-shot when this panel
  // opens, so the count reads the slot's CURRENT state — no floor re-walk.
  const [freshSlots, setFreshSlots] = useState(null);
  useEffect(() => {
    let cancelled = false;
    loadDisplaySlots()
      .then((s) => { if (!cancelled) setFreshSlots(s); })
      .catch(() => { /* the entry-time snapshot still answers */ });
    return () => { cancelled = true; };
  }, [product.id]);

  const sources = useMemo(() => {
    if (!offSources) return null;
    return freshSlots ? { ...offSources, slots: freshSlots } : offSources;
  }, [offSources, freshSlots]);

  const expected = sizeKey ? qtyOf(cells[sizeKey]) : 0;
  const rawRecord = sizeKey ? counted[cellKey(product.id, sizeKey)] : null;
  // A record staled by a shipment release is NOT a count any more — the shelf
  // gained units this counter never saw. The panel reopens the cell and says
  // what changed and when (owner spec 2026-08-12, the shelve-then-count race).
  const staleRecord = rawRecord && rawRecord.staleAt ? rawRecord : null;
  const record = recordIsCurrent(rawRecord) ? rawRecord : null;

  const labelOf = (s) => labelFor(s, registry);
  const off = sizeKey && sources
    ? offShelfForCell({ hub, productId: product.id, sizeKey, sources, labelOf })
    : { total: 0, parts: [] };
  const offNote = off.parts.map((p) => `${p.qty} ${p.label}`).join(" · ") || null;
  const shelfRaw = expectedOnShelf(expected, off);
  const shelfExpected = Math.max(0, shelfRaw);
  const hasUnverifiable = off.parts.some((p) => !p.verified);

  const marks = {};
  for (const k of sizeKeys) {
    const r = counted[cellKey(product.id, k)];
    if (recordIsCurrent(r)) marks[sizeLabelOf(k)] = "✓";
    else if (r && r.staleAt) marks[sizeLabelOf(k)] = "↻";     // changed since counting
  }

  const labels = sizeKeys.map(sizeLabelOf);
  const keyByLabel = Object.fromEntries(sizeKeys.map((k) => [sizeLabelOf(k), k]));

  const record_ = ({ actualCount }) => onRecord({
    product, sizeKey, expected, actual: actualCount,
    offShelf: off.total, offShelfNote: offNote,
  });

  return (
    <Panel busy={busy} title="Count" onClose={onClose}>
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 18 }}>
        <Photo product={product} size={84} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>{product.name}</div>
          <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>{cleanupHubLabel(hub)} · scan, confirm, continue</div>
          {/* THE CODE, ON THE COUNT PAGE (owner spec 2026-08-23). Without it
              there is no way to read a number off the screen and go find this
              shoe's twin. Every code it answers to, every label wording filed
              against it, each copyable in one tap. */}
          <IdentityLine {...identityFor(product, identityMap)} />
        </div>
      </div>

      <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: ".05em", margin: "0 0 10px" }}>WHICH SIZE ARE YOU COUNTING?</div>
      <SizeGrid sizes={labels} chosen={sizeKey ? sizeLabelOf(sizeKey) : null}
                onPick={(label) => { setSizeKey(keyByLabel[label]); setActual(""); }}
                marks={marks} disabled={busy} />

      {sizeKey && (
        <div style={{ marginTop: 22 }}>
          {record && (
            <div style={{ background: "rgba(74,222,128,.08)", border: "1px solid rgba(74,222,128,.3)", borderRadius: 13,
                          padding: "12px 14px", marginBottom: 12, fontSize: 14, color: "#B7F0CC" }}>
              ✓ Already counted this session ({record.action} · {record.actual} on the shelf
              {Number(record.offShelf) > 0 ? ` + ${record.offShelf} off-shelf` : ""}).
            </div>
          )}
          {staleRecord && (
            <div style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.35)", borderRadius: 13,
                          padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#FDE9B0", lineHeight: 1.55 }}>
              ↻ Counted {staleRecord.actual} on {String(staleRecord.at || "").slice(0, 10)}, then{" "}
              <strong>+{Number(staleRecord.staleDelta) || 0} landed from a released shipment</strong>
              {staleRecord.staleAt ? ` on ${String(staleRecord.staleAt).slice(0, 10)}` : ""} — count this shelf again.
            </div>
          )}
          {/* The off-shelf picture is LOAD-BEARING: counting against the bare
              booked number is the exact unit-destroying bug this rework
              removes, so the panel refuses to take a count before it knows
              what is off the shelf. A failed load blocks with a retry — never
              a silent booked-totals fallback (CodeRabbit, PR #347). */}
          {!record && !sources && !offError && (
            <div style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.35)", borderRadius: 13,
                          padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#FDE9B0" }}>
              Loading the off-shelf picture (displays, waiting orders)… one moment.
            </div>
          )}
          {!record && !sources && offError && (
            <div style={{ background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.4)", borderRadius: 13,
                          padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#FFC9C9", lineHeight: 1.55 }}>
              The off-shelf picture could not load ({offError}). Counting is paused — recording against
              bare booked totals is how display units get destroyed.
              <BigButton tone="ghost" disabled={busy} style={{ marginTop: 10, minHeight: 48 }} onClick={onRetryOffShelf}>
                ↻ Retry loading
              </BigButton>
            </div>
          )}
          {!record && sources && (
            <>
              <div style={{ textAlign: "center", margin: "6px 0 16px" }}>
                <div style={{ fontSize: 13, color: GRAY }}>Expect on this shelf</div>
                <div style={{ fontSize: 44, fontWeight: 900, fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>{shelfExpected}</div>
                <div style={{ fontSize: 13, color: GRAY }}>{unitWord} of size {sizeLabelOf(sizeKey)}</div>
                {panel.tally > 0 && sizeKey === scannedKey && (
                  <div data-testid="scan-tally" style={{ fontSize: 13, color: BLUE_L, marginTop: 8 }}>
                    Scanned {panel.tally} — scan the next one, or tap {canAdjust ? "Adjust" : "Flag"} when the shelf is done.
                  </div>
                )}
                {off.total > 0 && (
                  <div style={{ fontSize: 12.5, color: BLUE_L, marginTop: 8, lineHeight: 1.5 }}>
                    {Math.max(0, expected)} booked{off.parts.map((p, i) => (
                      <span key={i}> · {p.qty} {p.label}</span>
                    ))} · expect {shelfExpected} here
                  </div>
                )}
                {hasUnverifiable && (
                  <div style={{ fontSize: 11.5, color: AMBER, marginTop: 6, lineHeight: 1.5 }}>
                    Part of this cell is a display with no shop on record — you cannot check it from here.
                    Count the shelf in front of you; the display unit stays booked.
                  </div>
                )}
                {shelfRaw < 0 && (
                  <div style={{ fontSize: 11.5, color: AMBER, marginTop: 6, lineHeight: 1.5 }}>
                    The books disagree: {Math.max(0, expected)} booked but {off.total} known to be off the
                    shelf. Count what you see — the difference is recorded honestly.
                  </div>
                )}
              </div>
              {/* Books-disagree cells get NO one-tap confirm — a "matches 0"
                  tap would notarise an inconsistent cell. The typed count
                  below routes through adjust/flag (CodeRabbit, PR #347). */}
              {shelfRaw >= 0 && (
                <BigButton tone="green" disabled={busy} style={{ minHeight: 68, fontSize: 19 }}
                  onClick={() => record_({ actualCount: shelfExpected })}>
                  ✓ SHELF MATCHES — {shelfExpected}
                </BigButton>
              )}
              <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                <input inputMode="numeric" pattern="[0-9]*" value={actual} placeholder="Different? Enter the real count"
                       onChange={(e) => setActual(e.target.value.replace(/\D/g, ""))}
                       style={{ ...input, flex: 1, minHeight: 56, fontSize: 17, textAlign: "center" }} />
                <button type="button" disabled={busy || actual === ""}
                  onClick={() => record_({ actualCount: Number(actual) })}
                  style={{ ...bGreen, minHeight: 56, padding: "0 20px", fontSize: 15, opacity: actual === "" ? 0.4 : 1 }}>
                  {canAdjust ? "Adjust" : "Flag"}
                </button>
              </div>
              {!canAdjust && (
                <div style={{ fontSize: 11.5, color: GRAY, marginTop: 8 }}>
                  Mismatches are flagged for an admin to apply — your count is never lost.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
