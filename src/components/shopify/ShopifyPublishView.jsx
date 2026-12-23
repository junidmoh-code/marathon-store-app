// ─── SHOPIFY PUBLISHING — THE FULL-PAGE TAB ──────────────────────────────────
// Junid's review surface for the one-way Shopify push. A home-row entry opens
// THIS page: a sticky header (search + tabs) over ONE FLAT LIST.
//
// ── NO CATEGORIES (owner instruction 2026-08-28) ─────────────────────────────
// This page used to group the catalogue into thirty-odd collapsible category
// sections, all collapsed until opened. Categories are a fact about what a
// product IS; publishing only ever asks where it is in the pipeline — so the
// grouping put a heading between the reviewer and every answer, and on a phone
// "what is on the shop" took thirty taps. Now there are two tabs and a lane:
//
//   Live            — published and ON. What a customer can see right now.
//   Awaiting review — everything else, in one list: never reviewed, reviewed
//                     and unpublished, refused, and ON SHOPIFY BUT OFF. That
//                     last group had been filed behind a second collapsed
//                     heading inside the old Live tab, which is where 152
//                     products have been sitting unnoticed — 97 of them
//                     switched off in August to be renamed and never put back
//                     (docs/PUBLISH-AUTO-OFF.md).
//   (Suggested names was removed 2026-10-03 — the auto-publish agent applies
//   AI names itself; see scripts/shopify/autoPublish.mjs.)
//
// The list is NAVIGATION (owner spec 2026-08-14): tapping a row opens that
// product's own full page (ShopifyProductPage, hash route #shopify/{pid} —
// the same list→detail pattern as the admin catalogue's #product/{id} →
// AdminProductDetail in App.jsx). ALL editing lives on the product page —
// name, photos, publish, on/off. The list keeps exactly two kinds of control:
// the condition chips (batch selection needs a grade settable in place — a
// condition-unset row is unselectable) and the batch checkboxes with Publish
// Selected. Back from a product returns here at the same scroll position
// (UserManagement.jsx's listScrollRef treatment) with the same tab, search and
// selection (this component stays mounted under the detail).
//
// Publishing writes desiredState INTENT only. The reconciler
// (scripts/shopify/reconcile.mjs) is what actually talks to Shopify — the
// browser cannot hold the client secret and NEVER calls Shopify — and the row
// shows pending until it confirms.
//
// LOAD DISCIPLINE (hard requirement — this is the read pattern that keeps the
// Firebase bill flat): nothing whole-node, nothing eager. Losing the sections
// did NOT loosen it; the WINDOW took over their job.
//   · The catalogue itself arrives via the app-wide /products subscription in
//     App.jsx (the `products` prop) — this page adds NO catalogue read.
//   · /shopify_publish is read in three partial slices (see the store):
//     indexed per-state queries for the pipeline, a REST shallow KEY list for
//     the awaiting-review counts, and per-pid bodies fetched only for the rows
//     actually on screen. Live costs nothing extra at all — every live node
//     arrives in the mount query. Thumbnails carry loading="lazy".
//
// Structure and styling match the existing full-page views: the top bar and
// Thumb follow LabelPrintView.jsx, rows use the home list's separator
// treatment (RoleCard in App.jsx), and every colour/spacing value comes from
// stock/ui.js. Writes go ONLY to /shopify_publish, through the store.
import { isConcreteProduct } from "../../utils/concreteListing";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FONT, GRAY, GREEN, RED, BLUE_L, GLASS_SOLID, tabOn, tabOff, input as inputStyle, bGray, bGreen } from "../stock/ui";
import {
  OFFERED_CONDITIONS, STATE_FILTERS, checkCleanName, blockStatus, reviewStateFor, publishTabFor,
  normalizedState, isOn, isPendingSwitch, batchSelectBlocker, effectivePhotoList, effectiveNameFor,
  isPublishableProduct,
} from "./shopifyPublishCore";
import { describeOff } from "./publishAudit";
import { RECONCILE_MAX_APPLY } from "./publishShared";
import { topCategory, UNCATEGORIZED_TOP } from "../../utils/productCategory.js";
import { labelNumberFirst, productMatchesQuery } from "../../utils/productSearch.js";
import {
  loadPipelineNodes, loadPublishKeys, loadReviewHidden, loadNodesFor, publishProduct, setCondition,
} from "./shopifyPublishStore";
import { holdTarget } from "./publishTarget.js";
import ShopifyProductPage from "./ShopifyProductPage";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
/*@engine*/
import {
  PAGE_SIZE, chipFor, useShopifyPublishViewEngine, useProductListRowEngine,
} from "./ShopifyPublishView.engine.jsx";
/*@engine end*/

const UNCAT = "Uncategorised";
/*@lifted core1: PENDING_POLL_MS, PAGE_SIZE, parseShopifyHash (ShopifyPublishView.engine.jsx)*/

// Row state chips — live/blocked keep the old pipeline colours; the review
// states use the neutral text tones from stock/ui's buttons. "publishing" and
// "switching" are the pending marker: an intent written, the reconciler not
// yet run.
const STATE_BADGE = {
  awaiting:   { label: "awaiting review", color: GRAY,    border: "rgba(255,255,255,.18)" },
  approved:   { label: "approved",        color: "#dfe7ff", border: "rgba(255,255,255,.3)" },
  publishing: { label: "publishing…",     color: BLUE_L,  border: "rgba(74,127,255,.5)" },
  switching:  { label: "switching…",      color: BLUE_L,  border: "rgba(74,127,255,.5)" },
  on:         { label: "ON — LIVE",       color: GREEN,   border: "rgba(74,222,128,.8)" },
  off:        { label: "off",             color: GRAY,    border: "rgba(255,255,255,.18)" },
  blocked:    { label: "blocked",         color: RED,     border: "rgba(248,113,113,.55)" },
};
/*@lifted core2: chipFor (ShopifyPublishView.engine.jsx)*/

function StateChip({ chip }) {
  const b = STATE_BADGE[chip] || STATE_BADGE.awaiting;
  return (
    <span style={{ fontSize: 9.5, fontWeight: 800, color: b.color, border: `1px solid ${b.border}`,
                   borderRadius: 8, padding: "3px 7px", whiteSpace: "nowrap", flexShrink: 0 }}>
      {b.label.toUpperCase()}
    </span>
  );
}

// Same thumbnail treatment as LabelPrintView, plus lazy loading — rows exist
// by the hundred per section and must not fetch a photo until scrolled to.
// Shows the product's primary photo (the publisher's primary since #760); the
// first of the effective photo set only when the product has none.
function Thumb({ p, node }) {
  const primary = primaryPhotoUrl(p) || effectivePhotoList(p, node).photos[0];
  if (primary) {
    return <PrimaryPhoto product={p} snapshot={primary} alt=""
                style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 10, flexShrink: 0 }}
                onError={(e) => { e.currentTarget.style.display = "none"; }} />;
  }
  return <div style={{ width: 44, height: 44, borderRadius: 10, background: "rgba(120,150,255,.08)",
                       display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>{p?.photo || "👟"}</div>;
}

// ─── BATCH CONFIRMATION ──────────────────────────────────────────────────────
// The SAME going-live confirmation as the product page's single publish —
// same overlay, same Cancel-default-focus, same "public storefront" statement
// — listing every product about to go on, each under its cleaned name (every
// one is a compliance decision; the list is the last look). A batch of N is N
// independent publish intents: the reconciler validates each product on its
// own and any one can be refused (blocked) without touching the others.
function BatchPublishConfirmDialog({ items, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);
  // Escape CANCELS, same as the single-publish dialog — every reflex key
  // press does the safe thing.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onKey = (e) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  return (
    <div onClick={onCancel}
      style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,.62)",
               backdropFilter: "blur(5px)", WebkitBackdropFilter: "blur(5px)",
               display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Put products on the public storefront?"
        style={{ ...GLASS_SOLID, width: "100%", maxWidth: 460, padding: "22px 20px", fontFamily: FONT }}>
        <div style={{ fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: GRAY, fontWeight: 700 }}>
          Put {items.length} product{items.length === 1 ? "" : "s"} on the public storefront?
        </div>
        <div style={{ maxHeight: "42vh", overflowY: "auto", marginTop: 12 }}>
          {items.map((it) => (
            <div key={it.pid} style={{ padding: "7px 0", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: "#fff", lineHeight: 1.3, overflowWrap: "break-word" }}>
                {it.name}
              </div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,.75)", marginTop: 2 }}>
                {it.condition} · {it.price}
              </div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11.5, color: GRAY, marginTop: 12, lineHeight: 1.45 }}>
          Every product above becomes publicly visible on the online store, under exactly the
          name shown. Check each name once more — the names are what the compliance rules protect.
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          <button ref={cancelRef} onClick={onCancel} disabled={busy} style={{ ...bGray, flex: 1 }}>Cancel</button>
          <button onClick={onConfirm} disabled={busy} style={{ ...bGreen, flex: 1 }}>
            {busy ? "Saving…" : `Put ${items.length} live`}
          </button>
        </div>
      </div>
    </div>
  );
}

// One product's list row — a NAVIGATION target (tap → the product page), not
// an editor. What stays interactive in place, and why:
//   · the batch checkbox (`selection`, optional: { selected, blocker, atCap,
//     onToggle }) — blocker non-null ⇒ disabled with the reason inline, never
//     a silent skip; styling matches the SpecialsTab batch rows (PR #355);
//   · the condition chips — batch selection refuses a condition-unset row, so
//     the grade must be settable without leaving the list (hidden only while
//     the listing is ON, when the store refuses the write anyway).
// Everything else — name, photos, publish, on/off, cancel — lives on the
// product page. The row still TELLS the whole story: state chip, cleaned
// name (read-only), publishing photo count, the pending "waiting for the
// reconciler" sentence, the blocked reason, and the live row's went-live
// date + Shopify admin link.
function ProductListRow({ product, node, onOpen, onChanged, selection }) {/*@lifted useProductListRowEngine (ShopifyPublishView.engine.jsx)*/
  const {
    busy, error, effective, state, on, pending, photoCount, blocked, staleNote, nameVerdict, offStory, setGrade,
  } = useProductListRowEngine({ product, node, onOpen, onChanged, selection });/*@back*/

  return (
    <div style={{ display: "flex", gap: 11, padding: "12px 2px", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
      {selection && (
        <input type="checkbox"
          checked={selection.selected}
          disabled={busy || !!selection.blocker || (selection.atCap && !selection.selected)}
          onChange={selection.onToggle}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Select ${product.name || product.id} for batch publish`}
          title={selection.blocker || (selection.atCap && !selection.selected
            ? `Selection is capped at ${RECONCILE_MAX_APPLY} per batch` : undefined)}
          style={{ width: 16, height: 16, accentColor: BLUE_L, cursor: selection.blocker ? "not-allowed" : "pointer",
                   flexShrink: 0, alignSelf: "center", opacity: selection.blocker ? 0.4 : 1 }} />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* THE NAVIGABLE PART, and only it. Since the product page took over
            the name, the photos, Publish and the on/off switch, a row that
            only answered to a mouse would put every editing action out of a
            keyboard user's reach — so this carries real button semantics.
            It deliberately holds NO other control: an element with
            role="button" makes its descendants presentational to assistive
            technology, and a keydown from a nested button bubbles here, where
            preventDefault would cancel that button's own activation. The
            condition chips and the admin link are therefore SIBLINGS below,
            not children (reviewer findings, 2026-08-14). */}
        <div onClick={() => onOpen(product.id)}
          role="button"
          tabIndex={0}
          aria-label={`Open ${effective.name || product.name || product.id}`}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
            e.preventDefault();
            onOpen(product.id);
          }}
          style={{ display: "flex", gap: 11, minWidth: 0, cursor: "pointer" }}>
          <Thumb p={product} node={node} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 11, color: "rgba(255,255,255,.3)",
                            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {product.name}
              </div>
              <StateChip chip={chipFor(state, node)} />
            </div>
            {/* The name a publish would ship — read-only here; the page edits it. */}
            {effective.name ? (
              <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", marginTop: 5, lineHeight: 1.3,
                            overflowWrap: "break-word" }}>
                {effective.name}
                {!nameVerdict.ok && (
                  <span style={{ fontSize: 10, fontWeight: 700, color: RED, marginLeft: 7 }}>
                    {nameVerdict.problems.join(" · ")}
                  </span>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: GRAY, marginTop: 5 }}>
                needs a name{effective.reason ? ` — ${effective.reason}` : ""} — tap to fix
              </div>
            )}
          </div>
          <span style={{ color: "rgba(255,255,255,.18)", fontSize: 14, alignSelf: "center", flexShrink: 0 }}>›</span>
        </div>

        {/* Everything below sits OUTSIDE the navigable element, indented to
            the thumbnail's width so the column still reads as one row. */}
        <div style={{ marginLeft: 55 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 5, marginTop: 7 }}>
            {!(state === "live" && on) && OFFERED_CONDITIONS.map((c) => (
              <button key={c} disabled={busy}
                onClick={() => setGrade(c)}
                style={{ ...(node?.condition === c ? tabOn : tabOff), padding: "4px 9px", fontSize: "0.68rem" }}>
                {c.split(" — ")[0]}
              </button>
            ))}
            <span style={{ fontSize: 10.5, color: GRAY }}>
              {photoCount} photo{photoCount === 1 ? "" : "s"}
            </span>
          </div>
          {pending && (
            // The plain sentence is deliberate (owner feedback 2026-08-14):
            // the chip alone read as "in progress", and Junid didn't know a
            // separate reconciler run had to happen before anything reached
            // Shopify. Cancelling lives on the product page.
            <div style={{ fontSize: 10.5, color: BLUE_L, marginTop: 5 }}>
              Saved — waiting for the reconciler run to {state === "live" ? "update Shopify" : "send it to Shopify"}.
            </div>
          )}
          {selection?.blocker && (
            <div style={{ fontSize: 10, color: GRAY, marginTop: 4 }}>
              Can't batch-select — {selection.blocker}.
            </div>
          )}
          {node?.condition && state === "live" && on && (
            <div style={{ fontSize: 10, color: GRAY, marginTop: 4 }}>{node.condition}</div>
          )}
          {state === "live" && (
            // The live row's provenance line: when it went ON (the
            // reconciler's liveAt stamp) and the direct Shopify admin link.
            //
            // OFF ROWS SAY WHY, AND WHEN. "On Shopify, not published" was all
            // this line ever said, and it is the sentence 97 products have
            // been sitting behind since 22 August — switched off so their
            // brand-leaking names could be changed, renamed, and never put
            // back (docs/PUBLISH-AUTO-OFF.md). describeOff is the one builder
            // for that sentence; it degrades honestly for a node that went off
            // before the audit shipped.
            <div style={{ fontSize: 10, color: GRAY, marginTop: 4 }}>
              {on
                ? (node?.liveAt ? `Went live ${new Date(node.liveAt).toLocaleDateString()}` : "Live")
                : (offStory?.text || "On Shopify, not published")}
              {node?.adminUrl && (
                <>
                  {" · "}
                  <a href={node.adminUrl} target="_blank" rel="noreferrer" style={{ color: BLUE_L }}>
                    Shopify admin ↗
                  </a>
                </>
              )}
            </div>
          )}
          {blocked && (
            <div style={{ fontSize: 11, color: RED, fontWeight: 700, marginTop: 5 }}>⛔ {blocked}</div>
          )}
          {staleNote && (
            <div style={{ fontSize: 10.5, color: GRAY, marginTop: 5 }}>{staleNote}</div>
          )}
          {error && <div style={{ fontSize: 11, color: RED, fontWeight: 700, marginTop: 5 }}>{error}</div>}
        </div>
      </div>
    </div>
  );
}

// Home-badge hook: how many products have never been seen by the review flow.
// One shallow KEY read (session-cached in the store) against the in-memory
// catalogue — no bodies, no extra catalogue read. null until known (the row
// simply shows no badge while loading, matching the other home badges' "no
// count, no badge" behaviour).
export function useShopifyAwaitingCount(products, enabled) {
  const [keys, setKeys] = useState(null);
  const [hidden, setHidden] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let on = true;
    loadPublishKeys().then((k) => { if (on) setKeys(k); }).catch(() => {});
    // Never rejects (fail-open to an empty set), so the badge always arrives.
    loadReviewHidden().then((h) => { if (on) setHidden(h); });
    return () => { on = false; };
  }, [enabled]);
  return useMemo(() => {
    if (!enabled || !keys || !hidden) return null;
    let n = 0;
    // Price records are not merchandise and never enter the review flow, so
    // counting them would leave the home badge permanently 35 too high with
    // nothing on the page to work off.
    // A product with no sellable stock online is not on the page to work off
    // either (docs/SHOPIFY-REVIEW-INSTOCK.md), so it is not counted.
    // Concrete-only products (Junid, 20 Nov 2026) are not Marathon's to publish.
    for (const p of products || []) if (p?.id && isPublishableProduct(p) && !isConcreteProduct(p) && !keys.has(p.id) && !hidden.has(p.id)) n += 1;
    return n;
  }, [enabled, keys, hidden, products]);
}

export default function ShopifyPublishView({ products = [], onExit, topSlot = null, title = "SHOPIFY PUBLISHING" }) {/*@lifted useShopifyPublishViewEngine (ShopifyPublishView.engine.jsx)*/
  const {
    query, setQuery, filter, setFilter, keys, pipeline, selected, setSelected, batchNotice, setBatchNotice, batchConfirm, setBatchConfirm, batchBusy,
    nodes, loadError, sectionError, detailPid, openProduct, backToList, productById, q, catTop, catSub, setCatSub, pickTop, hiddenInReview,
    catalogueTops, catalogueSubs, fullList, setShown, visible, failedBodies, retryBodies, pendingBodies, applyWrite, selectionFor, selectAllIn,
    selectableShown, batchItems, runBatch,
  } = useShopifyPublishViewEngine({ products, onExit, topSlot, title });/*@back*/

  // ── THE PRODUCT PAGE — renders INSTEAD of the list while the hash points at
  // a product. All list state (open sections, filter, search, selection)
  // survives underneath; Back pops the hash and drops us into the
  // scroll-restore effect above.
  if (detailPid) {
    const detailProduct = productById.get(detailPid);
    const nodeReady = keys && detailProduct &&
      (!keys.has(detailPid) || nodes[detailPid] !== undefined);
    if (!nodeReady) {
      // A failed MOUNT read leaves `keys` null forever, so this gate would sit
      // on "Loading product…" indefinitely — the load error has to be shown
      // HERE too, not only on the list route (reviewer finding, 2026-08-14).
      const problem = loadError
        ? `Couldn't load the publishing pipeline: ${loadError}`
        : sectionError;
      return (
        <div style={{ minHeight: "100vh", background: "#000", color: "#fff", fontFamily: FONT, maxWidth: 880, margin: "0 auto", paddingBottom: 40 }}>
          <div style={{ display: "flex", alignItems: "center", padding: "50px 14px 12px" }}>
            <button onClick={backToList} type="button"
              style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 10, padding: "8px 14px", cursor: "pointer", fontFamily: FONT }}>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,.7)" }}>← Publishing</span>
            </button>
          </div>
          <div style={{ fontSize: 12, color: problem ? RED : GRAY, fontWeight: problem ? 700 : 400, padding: "12px 16px" }}>
            {problem || "Loading product…"}
          </div>
        </div>
      );
    }
    return (
      // KEYED BY PID — load-bearing, not decoration. detailPid can go straight
      // from one product to another without the list rendering in between (a
      // pasted #shopify/{pid} link, forward/back across two product hashes).
      // Without the key React reconciles in place and the page keeps its
      // useState — so product A's unsaved name draft would sit under product
      // B's data, and saving would write A's text onto B's listing name
      // (reviewer finding, 2026-08-14).
      <ShopifyProductPage
        key={detailPid}
        product={detailProduct}
        node={nodes[detailPid] || null}
        onBack={backToList}
        onChanged={applyWrite}
      />
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#000", color: "#fff", fontFamily: FONT, maxWidth: 880, margin: "0 auto", overflowX: "hidden", paddingBottom: 40 }}>
      {/* TOP BAR — same shape as the other full-page views (LabelPrintView) */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 14px 12px" }}>
        <div onClick={onExit}
          style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 10, padding: "8px 14px", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.7)" }}>← Switch View</span>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,.4)", letterSpacing: "0.5px" }}>Viewing as:</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#4A7FFF", letterSpacing: "0.5px" }}>{title}</div>
        </div>
        <div style={{ width: 92 }} />
      </div>
      {topSlot}

      {/* STICKY HEADER — search + state filter, nothing else */}
      <div style={{ position: "sticky", top: 0, zIndex: 20, background: "#000", padding: "10px 14px 12px", borderBottom: "1px solid rgba(255,255,255,.08)" }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the original name (as on the label)…"
          style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
        />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {STATE_FILTERS.map(({ key, label }) => (
            <button key={key} onClick={() => setFilter(key)}
              style={{ ...(filter === key ? tabOn : tabOff), padding: "6px 12px", fontSize: "0.74rem" }}>
              {label}
            </button>
          ))}
        </div>
        {filter === "awaiting" && hiddenInReview > 0 && (
          <div style={{ fontSize: 11, color: GRAY, marginTop: 8 }}>
            {hiddenInReview === 1
              ? "1 product with no stock online is hidden. It comes back when stock arrives."
              : `${hiddenInReview} products with no stock online are hidden. They come back when stock arrives.`}
          </div>
        )}
        {/* THE CATALOGUE — department, then shelf, as one-tap filter chips over
            the same flat list. Awaiting review only: that is where the work
            is, and where "show me just the sneakers" was asked for. */}
        {filter === "awaiting" && catalogueTops && catalogueTops.length > 0 && (
          <>
            <div style={{ display: "flex", gap: 6, marginTop: 10, overflowX: "auto",
                          WebkitOverflowScrolling: "touch", paddingBottom: 2 }}>
              <button onClick={() => pickTop("all")}
                style={{ ...(catTop === "all" ? tabOn : tabOff), padding: "6px 12px", fontSize: "0.72rem", flexShrink: 0 }}>
                All departments
              </button>
              {catalogueTops.map(([top, n]) => (
                <button key={top} onClick={() => pickTop(top)}
                  style={{ ...(catTop === top ? tabOn : tabOff), padding: "6px 12px", fontSize: "0.72rem",
                           flexShrink: 0, display: "flex", alignItems: "center", gap: 6 }}>
                  {top}
                  <span style={{ fontSize: 10, opacity: 0.65, fontVariantNumeric: "tabular-nums" }}>{n}</span>
                </button>
              ))}
            </div>
            {catalogueSubs && catalogueSubs.length > 1 && (
              <div style={{ display: "flex", gap: 6, marginTop: 8, overflowX: "auto",
                            WebkitOverflowScrolling: "touch", paddingBottom: 2 }}>
                <button onClick={() => setCatSub("all")}
                  style={{ ...(catSub === "all" ? tabOn : tabOff), padding: "5px 11px", fontSize: "0.7rem", flexShrink: 0 }}>
                  All {catTop.toLowerCase()}
                </button>
                {catalogueSubs.map(([sub, n]) => (
                  <button key={sub} onClick={() => setCatSub(sub)}
                    style={{ ...(catSub === sub ? tabOn : tabOff), padding: "5px 11px", fontSize: "0.7rem",
                             flexShrink: 0, display: "flex", alignItems: "center", gap: 6 }}>
                    {sub}
                    <span style={{ fontSize: 10, opacity: 0.65, fontVariantNumeric: "tabular-nums" }}>{n}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div style={{ padding: "6px 14px 0" }}>
        {loadError && (
          <div style={{ fontSize: 12, color: RED, fontWeight: 700, padding: "12px 2px" }}>
            Couldn't load the publishing pipeline: {loadError}
          </div>
        )}
        {sectionError && (
          <div style={{ fontSize: 12, color: RED, fontWeight: 700, padding: "12px 2px" }}>
            {sectionError}
            {failedBodies.size > 0 && (
              <button onClick={retryBodies}
                style={{ ...tabOff, padding: "5px 11px", fontSize: "0.68rem", marginLeft: 8 }}>
                Try again
              </button>
            )}
          </div>
        )}
        {!loadError && (!keys || !pipeline) && (
          <div style={{ fontSize: 12, color: GRAY, padding: "12px 2px" }}>Loading pipeline…</div>
        )}

        {/* ─── ONE FLAT LIST ─────────────────────────────────────────────────
            No category headings, no collapsed sections, no per-section
            select-all. Two tabs and a lane; the tab decides the membership and
            the window decides how much of it is on screen. */}
        {keys && pipeline && visible && (
          fullList.length === 0 ? (
            <div style={{ fontSize: 12, color: GRAY, padding: "12px 2px", lineHeight: 1.6 }}>
              {q || (filter === "awaiting" && catTop !== "all")
                 ? "Nothing matches that search or catalogue pick."
                 : filter === "live" ? "Nothing is on the shop yet."
                 : "Nothing is waiting — every product is on the shop."}
            </div>
          ) : pendingBodies !== 0 ? (
            <div style={{ fontSize: 12, color: GRAY, padding: "12px 2px" }}>Loading…</div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 2px 2px" }}>
                <div style={{ flex: 1, fontSize: 11.5, color: GRAY }}>
                  {/* The count is the WHOLE list, not the window — "60" under a
                      Show more button would read as the answer to "how many
                      are waiting", which is the question this page exists to
                      answer. */}
                  {fullList.length} product{fullList.length === 1 ? "" : "s"}
                  {visible.length < fullList.length ? ` · showing ${visible.length}` : ""}
                </div>
                {selectableShown.length > 0 && (
                  <button onClick={() => selectAllIn(selectableShown.map((p) => p.id))}
                    style={{ ...tabOff, padding: "5px 11px", fontSize: "0.68rem" }}>
                    Select all shown
                  </button>
                )}
              </div>
              {visible.map((p) => (
                <ProductListRow
                  key={p.id}
                  product={p}
                  node={nodes[p.id] || null}
                  onOpen={openProduct}
                  onChanged={applyWrite}
                  selection={selectionFor(p)}
                />
              ))}
              {visible.length < fullList.length && (
                <button onClick={() => setShown((n) => n + PAGE_SIZE)}
                  style={{ ...tabOff, padding: "9px 14px", fontSize: "0.74rem", marginTop: 12 }}>
                  Show {Math.min(PAGE_SIZE, fullList.length - visible.length)} more
                </button>
              )}
            </>
          )
        )}

        {batchNotice && (
          <div style={{ fontSize: 12, color: BLUE_L, fontWeight: 700, padding: "12px 2px", overflowWrap: "break-word" }}>
            {batchNotice}
            <button onClick={() => setBatchNotice(null)}
              style={{ background: "none", border: "none", color: GRAY, cursor: "pointer",
                       fontFamily: FONT, fontSize: 11, marginLeft: 8 }}>✕</button>
          </div>
        )}
      </div>

      {/* BATCH BAR — sticky while anything is selected: the running count,
          the cap (stated, and shared with the reconciler so the two cannot
          disagree), and the one Publish Selected action behind the same
          going-live confirmation as a single publish. */}
      {selected.size > 0 && (
        <div style={{ position: "sticky", bottom: 10, zIndex: 30, ...GLASS_SOLID, margin: "14px 14px 0",
                      padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "#fff" }}>
            {selected.size} of {RECONCILE_MAX_APPLY} selected
          </span>
          <span style={{ fontSize: 10.5, color: GRAY }}>
            cap {RECONCILE_MAX_APPLY} — matches the reconciler's per-run cap
          </span>
          <div style={{ flex: 1 }} />
          <button onClick={() => setSelected(new Set())} disabled={batchBusy}
            style={{ ...bGray, padding: "8px 12px", fontSize: "0.76rem" }}>Clear</button>
          <button onClick={() => setBatchConfirm(true)} disabled={batchBusy || batchItems.length === 0}
            style={{ ...bGreen, padding: "8px 12px", fontSize: "0.76rem" }}>
            Publish selected…
          </button>
        </div>
      )}
      {batchConfirm && (
        <BatchPublishConfirmDialog
          items={batchItems}
          busy={batchBusy}
          onCancel={() => setBatchConfirm(false)}
          onConfirm={runBatch}
        />
      )}
    </div>
  );
}
