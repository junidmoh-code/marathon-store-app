// ─── MISSING PRODUCTS — THE SCREEN (rebuilt, Junid 22 Nov 2026) ───────────────
// What Junid asked for after the first redesign shook under his finger:
//
//   Marathon | Concrete            each with how many cards are on its list
//   Sneakers | Clothing            two low boxes, edge to edge
//   the list                       nothing else above it
//
// THE CARD (MissingRow.jsx) is a fixed box: photo, name, one stock line, and
// the destinations as buttons. Tapping a destination IS the solve.
//
// THE DIVISION BUTTON (Junid, 23 Nov 2026) sits where Hide was: "Concrete" on
// a Marathon card, "Marathon" on a Concrete card. Two taps (24 Nov 2026 — the
// first arms it) say the product belongs to that division only (divisionMark.js — the pre-rebuild Concrete
// button's own data, plus its mirror). The card leaves this list for good and
// is never counted here; on the other list it shows only when it is genuinely
// missing there. Hide left the cards; the hidden tab still works.
//
// WHAT IS ON THE LIST is decided before a card is drawn (missingListCore.js):
// only a product a tap would send something for. The count on a division is
// the number of cards on its two lists, nothing else.
//
// NO SHAKE, by construction:
//   • every availability question is answered in the data layer, before the
//     card exists — there is no "checking…" state on a card and no panel;
//   • the order of a list is frozen while the screen is open (nothing visible
//     is re-sorted);
//
// NOTHING MOVES UNDER HIS FINGER (Junid, 6 Dec 2026 — he kept tapping cards he
// did not mean to because the screen moved):
//   • a card acted on (sent, hidden, moved to the other division) is NOT
//     removed: it stays in its slot, greyed, with a short done label ("Sent ✓",
//     "Hidden ✓") and an Undo on the card — the same Undo the toast offers. It
//     is dropped only when he leaves the tab (Marathon/Concrete,
//     Sneakers/Clothing, or the screen) or refreshes the list (the bar, or
//     the ↻ button) — a look at the hidden or not-listed view is not leaving
//     it. After an Undo it waits as "Restoring…" until the data lists it
//     again. A card whose product left the data by itself stays greyed the
//     same way ("Off the list") until then;
//   • a card's location chips keep their order while the list is frozen; one
//     no longer offered stays in place, disabled (display only);
//   • a live database update never inserts or reorders a card: rows never seen
//     before are queued, and a small bar laid over the top of the list (it
//     pushes nothing) says "N new, tap to show" (no tap is taken for its
//     first 700 ms). The tap merges them into
//     their places, drops the cards that left the data, and keeps the card he
//     was looking at where it was on the screen;
//   • the photo and the button rows are fixed boxes from first paint
//     (MissingRow.jsx); a list still being worked out is skeletons of the
//     same height;
//   • the confirmation is a toast fixed over the bottom of the screen (Undo for
//     a few seconds). It overlays; it pushes nothing.
//
// THIS FILE DECIDES NOTHING ABOUT STOCK. What is missing comes from the two
// cores that always decided it; what a tap writes is the two hooks'
// (NetworkTransfer.jsx useProductSolve, MissingFootwear.jsx useSneakerRequest)
// through their one-shop / one-hub entry; the quantities are the ones policy
// already computes.
//
// READS: the nodes the screen always subscribed to, through the same shared,
// mirror-backed hooks (one listener per path for the whole app). Nothing new.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BG, FONT, GRAY, GREEN, RED, AMBER, BLUE_L } from "./ui";
import { useStockCells, useStockTargetsState, useHiddenMissingProducts, usePathState, useRefillRequestsState, useStockHeld, useEngineConfigState } from "./useStock";
import { useMySections } from "../../utils/useMySections";
import { sectionName } from "../../utils/networkRegistry";
import { hubIds, storeIds, centralId, nameOf } from "./sectionRouting";
import { computeMissingProducts, concreteSection } from "./missingProductsCore";
import { computeMissingFootwear } from "./missingFootwearCore";
import { partitionQueued } from "./missingScreenCore";
import { openingOrder, openRequestsByProduct, openLocationsByProduct, isSeat, decideProductRow, decideSneakerRow, createFrozenOrder, freezeOrder, pendingOf, mergePending, tapProblem, shopOwners, pickNext } from "./missingListCore";
import { strandedAtCentral, openRequestPids, notListedRows } from "./notListedCore";
import NotListed, { NotListedLine } from "./NotListed";
import { useSlicedRows } from "./useSlicedRows";
import { useProductSolve } from "./NetworkTransfer";
import { useSneakerRequest } from "./MissingFootwear";
import { shopDestinations, shopsAreExclusive, destinationProblem } from "./divisionDestinations";
import { otherMarathonHub, marathonHubSeated, marathonSolveRefusal, SEATS_PATH, DIVISION_SHOPS } from "./concreteDivision";
import { undoSneakerRequest, shopOwnersNow, hideProduct, unhideProduct } from "./missingActions";
import { useRestocks } from "./useRestocks";
import { restockFirst, isHiddenRow, restockLine } from "./restockCore";
import { withDivisionMarks, listedForDivision, divisionTargetOf, divisionAllowed, markDivision, undoDivision, clearDivision, restoreMarks, liveMarksOf, CONCRETE_INDEX_PATH, MARATHON_INDEX_PATH } from "./divisionMark";
import { ref, update, get, query, orderByChild, equalTo, runTransaction } from "firebase/database";
import { database, auth } from "../../firebase";
import { unhideUpdate } from "./hiddenProductsCore";
import { usePermissions } from "../PermissionsContext";
import HiddenProducts, { HoldSpot } from "./HiddenProducts";
import AutoSolveHistory from "./AutoSolveHistory";
import { PhotoLightbox } from "./healthWidgets";
import MissingRow, { Slot, SkeletonRow, CARD_H, CARD_GAP } from "./MissingRow";
import { searchTerms, matchesSearch } from "./missingSearch";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { stockSizeKey } from "../../utils/sizeKey";
import { setUpdateBusy } from "../../update/updateChecker";
import { owedBySize, figureChanged, productAtCentral, owedIndex } from "./missingFigures";
import { decodeSizeKey } from "../../utils/sizeKey";
import { serverNowMs } from "../../utils/serverTime";
/*@engine*/
import {
  KINDS, PAGE, NONE, NO_PICK, NOOP, Engine, useMissingProductsReads, useMissingProductsBody,
} from "./MissingProductsScreen.engine.jsx";
export {
  SOLVE_CLAIMS_PATH, CLAIM_MS, claimSolve, releaseSolveClaim, readLiveProduct,
} from "./MissingProductsScreen.engine.jsx";
/*@engine end*/
/*@lifted core1: DIVISION_ORDER, KINDS, PAGE, PRODUCTS_WAIT_MS, TOAST_MS and 19 more (MissingProductsScreen.engine.jsx)*/

export default function MissingProductsScreen({ products: rawProducts = [], onExit, onOpenEnginePolicy = null }) {/*@lifted useMissingProductsReads (MissingProductsScreen.engine.jsx)*/
  const {
    network, marksSettled, marksError, products, allStockLive, targetsState, hiddenMap, restocks, reqState, heldLines, cfgState, cfg, CENTRAL, divisions,
    seats, seatsSettled, seatsError, requestsLive, liveFix, setLiveFix, allStock, requests, stockReady, walked, cards, shared, apisBox, flags, report,
  } = useMissingProductsReads({ products: rawProducts, onExit, onOpenEnginePolicy });/*@back*/
  return (
    <>
      {/* KEYED BY DIVISION: a division that loads late, or leaves, never moves
          another division's Solve state, and never remounts the list. */}
      {divisions.map((sec) => <Engine key={sec} section={sec} shared={shared} box={apisBox} report={report} />)}
      <Body apis={apisBox.current} flags={flags} divisions={divisions} network={network} products={products} allStock={allStock} targets={targetsState}
        hiddenMap={hiddenMap} restocks={restocks} requests={requests} requestsSettled={reqState.settled && seatsSettled && marksSettled} requestsError={!!reqState.error || seatsError || marksError} seats={seats} cfg={cfg} cfgSettled={cfgState.settled}
        heldLines={heldLines} stockReady={stockReady} walked={walked} cards={cards} central={CENTRAL} onExit={onExit} onOpenEnginePolicy={onOpenEnginePolicy}
        liveFix={liveFix} setLiveFix={setLiveFix} allStockFeed={allStockLive} requestsFeed={requestsLive} productsReady={rawProducts.length > 0} />
    </>
  );
}
/*@lifted core2: Engine (MissingProductsScreen.engine.jsx)*/

function Body({ apis, flags, divisions, network, products, allStock, targets, hiddenMap, restocks = { map: new Map(), settled: true }, requests, requestsSettled, requestsError, seats, cfg, cfgSettled, heldLines, stockReady, walked, cards, central, onExit, onOpenEnginePolicy, liveFix = NONE, setLiveFix = NOOP, allStockFeed = null, requestsFeed = null, productsReady = true }) {/*@lifted useMissingProductsBody (MissingProductsScreen.engine.jsx)*/
  const {
    byId, setPick, section, kind, setKind, view, setView, lightbox, setLightbox, query, setQuery, searchRef, active, canAct, sliced, done, busy, countOf,
    display, queuedN, barShown, stickyRef, act, chipsFor, terms, shown, otherKind, otherKindName, otherFound, notListed, nlLimit, setNlLimit, nlBusy,
    setShownN, limit, more, toast, runUndo, onCardUndo, chosen, onNotListed, nlCan, onHide, onPick, onSolve, onDivision, divisionLabelFor, onPhoto,
    hiddenCards, hiddenCount, box,
  } = useMissingProductsBody({ apis, flags, divisions, network, products, allStock, targets, hiddenMap, restocks, requests, requestsSettled, requestsError, seats, cfg, cfgSettled, heldLines, stockReady, walked, cards, central, onExit, onOpenEnginePolicy, liveFix, setLiveFix, allStockFeed, requestsFeed, productsReady });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT }}>
      {/* COMPACT (Junid, 23 Nov 2026): every row 40 px, 4 px apart — six whole
          cards on an iPhone where three and a half fitted. */}
      <div style={{ maxWidth: 720, margin: "0 auto", padding: "4px 8px 120px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, height: 40, marginBottom: 4 }}>
          <button data-action="exit" onClick={() => (view !== "list" ? setView("list") : onExit?.())}
            style={{ background: "rgba(60,110,255,.08)", border: "1px solid rgba(60,110,255,.25)", color: BLUE_L, borderRadius: 10, padding: "0 12px", height: 40, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: FONT, flexShrink: 0 }}>← Back</button>
          <div data-title style={{ fontSize: 17, fontWeight: 800, whiteSpace: "nowrap" }}>{view === "hidden" ? `Hidden (${hiddenCount})` : view === "history" ? "History" : view === "notlisted" ? `Not listed · ${section != null ? sectionName(network, section) : ""}${notListed ? ` (${notListed.length})` : ""}` : "Missing Products"}</div>
          {/* The hidden tab's entrance: the unlabelled press-and-hold spot
              (HiddenProducts.jsx HoldSpot — discretion, not access control). */}
          <HoldSpot onTrigger={() => setView("hidden")} />
          {/* HISTORY (S66, Junid 10 Dec 2026): every auto-solve with its reason, Undo. */}
          <button type="button" data-action="history" onClick={() => setView(view === "history" ? "list" : "history")}
            style={{ flexShrink: 0, height: 40, padding: "0 10px", borderRadius: 10, cursor: "pointer", fontFamily: FONT, background: view === "history" ? "rgba(61,220,132,.18)" : "rgba(60,110,255,.08)", border: "1px solid rgba(60,110,255,.25)", color: view === "history" ? "#3ddc84" : BLUE_L, fontSize: 13, fontWeight: 800 }}>History</button>
          {/* REFRESH (Junid, 6 Dec 2026): the same as a tap on the "N new" bar —
              new rows in, rows that left and settled cards out. Always drawn
              (hidden off the list) so the header never changes shape. */}
          <button type="button" data-action="refresh" aria-label="Refresh the list" title="Refresh the list" onClick={() => act.current.refresh()}
            style={{ visibility: view === "list" ? "visible" : "hidden", flexShrink: 0, width: 40, height: 40, padding: 0, borderRadius: 10, cursor: "pointer", fontFamily: FONT,
              background: "rgba(60,110,255,.08)", border: "1px solid rgba(60,110,255,.25)", color: BLUE_L, fontSize: 19, fontWeight: 800, lineHeight: "38px",
              WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}>↻</button>
        </div>

        {/* Sticks just below the iPhone status bar in the installed app (the
            inset is 0 in a browser tab). */}
        <div ref={stickyRef} style={{ position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 5, background: BG, paddingBottom: 4 }}>
          <div aria-label="Division" style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(divisions.length, 1)}, 1fr)`, gap: 6, marginBottom: 4 }}>
            {divisions.map((sec) => {
              const on = sec === section && view === "list";
              const n = countOf(sec);
              return (
                <button key={sec} aria-pressed={on} data-division={sec} onClick={() => { setPick(sec); setView("list"); }}
                  style={{ ...box(on, 40), display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                  <span style={{ fontSize: 15, fontWeight: 800, lineHeight: "18px" }}>{sectionName(network, sec)}</span>
                  {/* A fixed-width count box: the name never moves when the number arrives. */}
                  <span data-division-count={sec} style={{ fontSize: 13.5, fontWeight: 700, lineHeight: "18px", minWidth: 34, textAlign: "left", fontVariantNumeric: "tabular-nums", color: on ? BLUE_L : "rgba(255,255,255,.45)" }}>{n == null ? " " : n}</span>
                </button>
              );
            })}
          </div>
          <div aria-label="Kind" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {KINDS.map(([k, name]) => (
              <button key={k} aria-pressed={kind === k && view === "list"} data-kind={k} onClick={() => { setKind(k); setView("list"); }}
                style={{ ...box(kind === k && view === "list", 40), fontSize: 14.5, fontWeight: 800 }}>{name}</button>
            ))}
          </div>
          {/* ONE THIN SEARCH FIELD. Fixed 32 px whatever is typed; 16 px text so
              iOS does not zoom the page on focus; the clear control is laid
              over the field's right end, so it appears without moving anything. */}
          {view !== "hidden" && <div data-search style={{ position: "relative", height: 32, marginTop: 4 }}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.45)" strokeWidth="2.5" strokeLinecap="round"
              style={{ position: "absolute", left: 10, top: 9, pointerEvents: "none" }}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input ref={searchRef} data-search-input type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
              aria-label="Search" placeholder="Search" value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); else if (e.key === "Enter") e.currentTarget.blur(); }}
              style={{ display: "block", width: "100%", height: 32, boxSizing: "border-box", margin: 0, padding: "0 40px 0 30px", borderRadius: 9, outline: "none",
                border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.03)", color: "#fff", fontFamily: FONT, fontSize: 16, lineHeight: "30px",
                WebkitAppearance: "none", appearance: "none" }} />
            {query && (
              <button type="button" data-action="clear-search" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}
                style={{ position: "absolute", right: 0, top: -4, width: 40, height: 40, padding: 0, border: "none", background: "none", cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center", WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}>
                <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: 9, background: "rgba(255,255,255,.22)", color: "#000", fontSize: 13, fontWeight: 800, lineHeight: "18px", textAlign: "center" }}>×</span>
              </button>
            )}
          </div>}
          {/* "N NEW, TAP TO SHOW" (Junid, 6 Dec 2026): hangs just below the
              sticky header, laid OVER the top of the list — it never pushes a
              card. Rows that arrived live wait here; the tap merges them (and
              drops the cards that left), keeping the card on screen in place. */}
          {barShown && (
            <button type="button" data-action="show-new" data-new-count={queuedN} onClick={() => act.current.barTap()}
              style={{ position: "absolute", top: "calc(100% + 6px)", left: "50%", transform: "translateX(-50%)", zIndex: 6,
                height: 34, padding: "0 16px", borderRadius: 17, whiteSpace: "nowrap", fontFamily: FONT, fontSize: 14, fontWeight: 800, cursor: "pointer",
                background: "#1d3a8a", border: "1px solid rgba(120,160,255,.7)", color: "#fff", boxShadow: "0 10px 28px -8px rgba(0,0,0,.9)",
                WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}>
              {queuedN > 0 ? `${queuedN} new, tap to show` : "List changed, tap to update"}
            </button>
          )}
        </div>

        {!divisions.length && <div style={{ padding: 18, color: GRAY, fontSize: 14 }}>No division is open to this account.</div>}

        {view === "hidden" && <HiddenProducts products={products} cards={hiddenCards} hiddenMap={hiddenMap} />}
        {view === "history" && <AutoSolveHistory />}

        {view === "notlisted" && section != null && (
          requestsError
            ? <div data-read-failed style={{ height: CARD_H + CARD_GAP, display: "flex", alignItems: "center", justifyContent: "center", color: GRAY, fontSize: 15 }}>Couldn't read the refill queue</div>
            : notListed
            ? <NotListed rows={notListed} searching={terms.length > 0} byId={byId} can={nlCan} busy={nlBusy} onAct={onNotListed} limit={nlLimit} onMore={() => setNlLimit((n) => n + 200)} />
            : Array.from({ length: 6 }, (_, i) => <SkeletonRow key={i} />)
        )}

        {view === "list" && section != null && (
          <div data-list={active} style={{ overflowAnchor: "none" }}>
            {requestsError
              ? (
                <div data-read-failed style={{ height: CARD_H + CARD_GAP, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, color: GRAY, fontSize: 15 }}>
                  Couldn't read the refill queue
                  <button type="button" data-action="retry" onClick={() => window.location.reload()}
                    style={{ ...box(false, 44), padding: "0 16px", fontSize: 15, fontWeight: 800 }}>Retry</button>
                </div>
              )
              : !sliced.complete[active]
              ? Array.from({ length: 6 }, (_, i) => <SkeletonRow key={i} />)
              : !display.length
                ? <div data-empty style={{ height: CARD_H + CARD_GAP, display: "flex", alignItems: "center", justifyContent: "center", color: GRAY, fontSize: 15 }}>Nothing to send</div>
                : !shown.length
                ? (
                  <div data-nothing-found style={{ height: CARD_H + CARD_GAP, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: GRAY, fontSize: 15 }}>
                    Nothing found
                    {/* The screen opens on Sneakers and the search stays on
                        when the tab changes: say where the matches are. */}
                    {otherFound > 0 && (
                      <button type="button" data-action="other-kind" onClick={() => setKind(otherKind)}
                        style={{ ...box(false, 40), padding: "0 14px", fontSize: 14, fontWeight: 800, color: BLUE_L }}>{otherFound} under {otherKindName}</button>
                    )}
                  </div>
                )
                : shown.slice(0, limit).map((d) => (
                  <React.Fragment key={d.key}>
                    <Slot data-slot={d.key} data-slot-state={d.state}>
                      <MissingRow row={d.row} product={byId.get(d.row.pid)} twinProduct={d.row.twin ? byId.get(d.row.twin) : null}
                        selected={d.state !== "live" ? NO_PICK : chosen(d.row)} busy={!!busy[d.key]} canAct={canAct} onPick={onPick} onSolve={onSolve} onPhoto={onPhoto}
                        divisionLabel={divisionLabelFor(d.row)} onDivision={onDivision} onHide={canAct && d.row.restock ? onHide : null}
                        settled={d.label} onUndo={d.undo ? onCardUndo : null} undoBusy={d.undoBusy} chips={d.state === "live" ? chipsFor(d.row) : null} />
                    </Slot>
                  </React.Fragment>
                ))}
            {sliced.complete[active] && shown.length > limit && (
              <button ref={more} data-action="show-more" onClick={() => setShownN((m) => ({ ...m, [active]: limit + PAGE }))}
                style={{ ...box(false, 48), display: "block", width: "100%", fontSize: 14, fontWeight: 700 }}>More</button>
            )}
            {/* NOT LISTED — the very bottom of the list, small and secondary. */}
            {notListed && (shown.length <= limit) && !(terms.length && !notListed.length) && <NotListedLine n={notListed.length} onOpen={() => setView("notlisted")} />}
          </div>
        )}
      </div>

      {toast && (
        <div data-toast={toast.ok ? "ok" : "fail"} role="status" aria-live="polite"
          style={{ position: "fixed", left: 12, right: 12, bottom: "calc(16px + env(safe-area-inset-bottom, 0px))", zIndex: 60, maxWidth: 696, margin: "0 auto",
            display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "8px 8px 8px 16px", borderRadius: 16, boxSizing: "border-box",
            background: "#10141f", border: `1px solid ${toast.ok ? "rgba(74,222,128,.55)" : "rgba(248,113,113,.6)"}`, boxShadow: "0 18px 50px -12px rgba(0,0,0,.9)", fontFamily: FONT }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.3, color: toast.ok ? GREEN : RED }}>{toast.ok && toast.undo ? "✓ " : ""}{toast.text}</div>
          {toast.undo && (
            <button data-action="undo" onClick={() => {
              // (the card's Undo goes once it is pressed here: one Undo at a time)
              if (toast.key && done[toast.key]?.busy) return;
              runUndo(toast.key, toast.undo);
            }}
              style={{ height: 44, padding: "0 18px", borderRadius: 12, background: "rgba(251,191,36,.12)", border: "1px solid rgba(251,191,36,.5)", color: AMBER, fontWeight: 800, fontSize: 15, cursor: "pointer", fontFamily: FONT, flexShrink: 0 }}>Undo</button>
          )}
        </div>
      )}
      <PhotoLightbox url={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
