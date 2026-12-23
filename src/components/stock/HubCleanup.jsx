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

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy } from "../../update/updateChecker";
import { searchProducts } from "../../utils/productSearch";
import { SizeTag } from "../SizeTag.jsx";
import { FONT, BG, CARD, BORDER, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, bBlue, bGray, bGhost, input, tabOn, tabOff } from "./ui";
import { Toast } from "./widgets";
import { labelFor } from "./locations";
import { installBarcodeListener, subscribeBarcode } from "./barcodeListener";
import { canAdjustHubCount } from "../../config/hubSneakerCount";
import { httpsCallable } from "firebase/functions";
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
/*@engine*/
import {
  useHubCleanupEngine, useLinkPanelEngine, useChoosePanelEngine, useRegisterPanelEngine, useCountPanelEngine,
} from "./HubCleanup.engine.jsx";
/*@engine end*/
/*@lifted core1: qtyOf (HubCleanup.engine.jsx)*/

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
function Panel({ title, onClose, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, background: "#05070C", overflowY: "auto",
                  fontFamily: FONT, color: "#fff", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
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
/*@lifted core2: isCountCardHub (HubCleanup.engine.jsx)*/

export default function HubCleanup({ products = [], actorRole, viewer, onExit }) {/*@lifted useHubCleanupEngine (HubCleanup.engine.jsx)*/
  const {
    registry, hub, tab, setTab, setHub, busy, toast, flash, hubStock, registered, unresolved, setUnresolved, duplicates, counted, allStock, offSources,
    offError, loadOffShelf, loading, loadError, ensureAllStock, cameraOpen, setCameraOpen, manual, setManual, panel, setPanel, merge, setMerge, fullList,
    setFullList, handleCode, handleStyleNumber, aliasConfirm, setAliasConfirm, handleAliasTokens, query, setQuery, SEARCH_PAGE, searchShown,
    setSearchShown, searchHits, progress, countDone, countTotal, identity, leftovers, leftoversUnknown, finishedLines, unregisteredElsewhere,
    deactivatedRows, twinFor, openMerge, doDeactivate, doReactivate, refreshAfterMerge, doRegister, doExtra, canAdjust, doCount, doLinkPick, doLinkNote,
  } = useHubCleanupEngine({ products, actorRole, viewer, onExit });/*@back*/

  // ── Screens ────────────────────────────────────────────────────────────────

  if (fullList) {
    return <HubSneakerCount products={products} actorRole={actorRole} viewer={viewer}
                            onExit={() => setFullList(false)} />;
  }

  const header = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 16px 10px" }}>
      <div onClick={() => (hub ? setHub("") : onExit && onExit())}
           style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.1)",
                    borderRadius: 10, padding: "9px 15px", fontSize: 13, color: "rgba(255,255,255,.7)", cursor: "pointer" }}>
        ← {hub ? "Hubs" : "Back"}
      </div>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 10, color: "rgba(255,255,255,.4)", letterSpacing: ".5px" }}>Hub Stock Cleanup</div>
        <div style={{ fontSize: 15, fontWeight: 800, color: BLUE_L }}>{hub ? cleanupHubLabel(hub) : "Choose hub"}</div>
      </div>
      <div style={{ width: 78 }} />
    </div>
  );

  // Hub choice — one decision, two giant targets.
  if (!hub) {
    return (
      <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT }}>
        {header}
        <div style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
          {countCardHubs().map((h) => (
            <button key={h} type="button" onClick={() => setHub(h)}
              style={{ minHeight: 96, borderRadius: 18, fontSize: 26, fontWeight: 900, fontFamily: FONT, cursor: "pointer",
                       background: "rgba(74,127,255,.14)", border: "2px solid rgba(74,127,255,.5)", color: "#D7E3FF" }}>
              {cleanupHubLabel(h)}
            </button>
          ))}
          <div style={{ fontSize: 12.5, color: GRAY, lineHeight: 1.55, padding: "4px 2px" }}>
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
          <Panel title="Is this the shoe?" onClose={() => setAliasConfirm(null)}>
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
function LinkPanel({ panel, products, busy, onPick, onNote, onClose }) {/*@lifted useLinkPanelEngine (HubCleanup.engine.jsx)*/
  const {
    q, setQ, LINK_PAGE, linkShown, setLinkShown, hits, shown, SUGGEST_PAGE, suggestions, suggestShown, setSuggestShown, anyRealMatch, everything,
  } = useLinkPanelEngine({ panel, products, busy, onPick, onNote, onClose });/*@back*/

  return (
    <Panel title={everything ? "Everything close to this label" : "Nothing owns this label — link it"} onClose={onClose}>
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
function ChoosePanel({ panel, tab, busy, onPick, onNone, onMerge, onShowAll, onClose }) {/*@lifted useChoosePanelEngine (HubCleanup.engine.jsx)*/
  const {
    photoColours, shooting, autoNote, fileRef, siblings, pick, handleShoePhoto, rows,
  } = useChoosePanelEngine({ panel, tab, busy, onPick, onNone, onMerge, onShowAll, onClose });/*@back*/

  return (
    <Panel title={siblings ? "Which colourway is it?"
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
                         onRegister, onExtra, onMerge, onClose }) {/*@lifted useRegisterPanelEngine (HubCleanup.engine.jsx)*/
  const {
    product, sizes, size, setSize, qty, setQty, dispStore, setDispStore, codeOnFile, chosenCode, setChosenCode, codeSource, setCodeSource, skipReason,
    setSkipReason, skipOpen, setSkipOpen, aliasTokens, setAliasTokens, onFileReaderOpen, setOnFileReaderOpen, takeCode, takeTokens, conflictOwners,
    nearRelatives, setSiblingOkFor, siblingBusy, setSiblingBusy, siblingErr, setSiblingErr, chosenNormalised, siblingOk, styleCodePayload, styleReady,
    marks, dup, dupOther, existing, stockLocs, SKIP_LABELS,
  } = useRegisterPanelEngine({ panel, hub, registered, duplicates, products, busy, allStock, registry, identityMap, onRegister, onExtra, onMerge, onClose });/*@back*/

  return (
    <Panel title="Register display" onClose={onClose}>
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
function CountPanel({ panel, hub, hubStock, counted, busy, canAdjust, offSources, offError, onRetryOffShelf, registry, identityMap, onRecord, onClose }) {/*@lifted useCountPanelEngine (HubCleanup.engine.jsx)*/
  const {
    product, scannedKey, sizeKey, setSizeKey, actual, setActual, unitWord, sources, expected, staleRecord, record, off, shelfRaw, shelfExpected,
    hasUnverifiable, marks, labels, keyByLabel, record_,
  } = useCountPanelEngine({ panel, hub, hubStock, counted, busy, canAdjust, offSources, offError, onRetryOffShelf, registry, identityMap, onRecord, onClose });/*@back*/

  return (
    <Panel title="Count" onClose={onClose}>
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
