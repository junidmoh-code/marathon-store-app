// ─── DUPLICATES REVIEW — the list of possible duplicates to merge ────────────
// [S127-DUPLICATES] (Junid, 19 Dec 2026.) The main screen of the Duplicates
// card. The list is PRECOMPUTED (/config/duplicates/ready, written by the
// Mac-mini finder); this screen does one get() of it, then narrow stock reads
// for the products on screen. Each group shows its products side by side, with
// two big actions:
//   MERGE         → the EXISTING MergeProducts overlay, pre-filled. Its own
//                   confirm is the only thing that merges (mergeProducts, as is).
//   NOT THE SAME  → duplicatesResolve dismisses the pair for good.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import MergeProducts from "./MergeProducts.jsx";
import { useLocations } from "./useStock";
import { allLocationIds, labelFor } from "./locations";
import { locationsHolding } from "./hubCleanupCore";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { FONT, CARD, BORDER, GRAY, GREEN, RED, AMBER, BLUE_L } from "./ui";
import {
  PAGE_SIZE, visibleGroups, matchLine, defaultKeeper, whatWillHappen,
  allStockFrom, formatPrice, relativeTime,
} from "./duplicatesReviewCore";
import { loadReady, loadStats, loadStockForPid, clearStockCache, resolveGroup, loadMergedFlags } from "./duplicatesReviewStore";
/*@engine*/
import {
  useDuplicatesReviewEngine,
} from "./DuplicatesReview.engine.jsx";
/*@engine end*/

const bigBtn = { width: "100%", minHeight: 52, borderRadius: 14, fontSize: "0.95rem", fontWeight: 800, fontFamily: FONT, cursor: "pointer" };

function Photo({ product, meta, onZoom }) {
  const [failed, setFailed] = useState(false);
  const size = "min(44vw, 260px)";
  const empty = <div style={{ width: "100%", aspectRatio: "1 / 1", borderRadius: 12, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40 }}>👟</div>;
  const url = meta?.photo;
  return (
    <div style={{ width: "100%", maxWidth: size }} onClick={(e) => { e.stopPropagation(); if (url && !failed) onZoom(url); }}>
      {url && !failed
        ? <img src={url} alt="" loading="lazy" onError={() => setFailed(true)}
               style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 12, background: "#fff" }} />
        : <PrimaryPhoto product={product} fallback={empty} style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 12 }} />}
    </div>
  );
}

function StockLines({ pid, allStock, registry, loaded, failed, onRetry }) {
  if (failed) return (
    <div style={{ fontSize: 11.5, color: AMBER }}>Could not read stock — <button type="button" onClick={(e) => { e.stopPropagation(); onRetry(pid); }}
      style={{ background: "none", border: "none", color: AMBER, textDecoration: "underline", cursor: "pointer", fontFamily: FONT, fontSize: 11.5, padding: 0 }}>Retry</button></div>
  );
  if (!loaded) return <div style={{ fontSize: 11, color: GRAY }}>Reading stock…</div>;
  const locs = locationsHolding(pid, allStock);
  if (!locs.length) return <div style={{ fontSize: 11.5, color: GRAY }}>No stock anywhere.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {locs.map(({ loc, qty, sizes }) => (
        <div key={loc} style={{ fontSize: 11, lineHeight: 1.4, color: GRAY }}>
          <strong style={{ color: qty < 0 ? RED : BLUE_L }}>{labelFor(loc, registry)} {qty}</strong>{" "}
          {Object.entries(sizes).map(([k, q]) => `${formatSize(decodeSizeKey(k))}×${q}`).join(" ")}
        </div>
      ))}
    </div>
  );
}

function GroupCard({ group, products, productById, registry, allStock, isLoaded, isFailed, onRetry, stockLoaded, keeper, onKeeper, onMerge, onNotSame, onNotThisOne, onZoom, busy, error }) {
  const [confirming, setConfirming] = useState(false);
  const nameOf = (pid) => productById.get(pid)?.name || group.products?.[pid]?.name || pid;
  const many = group.pids.length > 2;
  const lines = whatWillHappen(group, keeper, nameOf);
  return (
    <div data-testid="dup-group" style={{ border: BORDER, borderRadius: 18, padding: 12, background: CARD }}>
      <div style={{ fontSize: 11.5, color: GREEN, fontWeight: 700, marginBottom: 10, lineHeight: 1.4 }}>{matchLine(group)}</div>
      <div style={many ? { display: "flex", gap: 10, overflowX: "auto", paddingBottom: 6 } : { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {group.pids.map((pid) => {
          const meta = group.products?.[pid] || {};
          const p = productById.get(pid);
          const isKeep = pid === keeper;
          const code = formatStyleCodeForDisplay(meta.code || p?.styleCodeNormalised || p?.styleCode || "");
          const price = formatPrice(meta.price ?? p?.price);
          return (
            <div key={pid} data-testid="dup-col" data-keeper={isKeep ? "1" : "0"} onClick={() => onKeeper(pid)}
                 style={{ cursor: "pointer", padding: 8, borderRadius: 14, minWidth: many ? "min(44vw, 260px)" : 0, flexShrink: many ? 0 : 1,
                          background: isKeep ? "rgba(74,222,128,.09)" : "rgba(255,255,255,.02)",
                          border: isKeep ? "2px solid rgba(74,222,128,.6)" : BORDER }}>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".05em", color: isKeep ? GREEN : GRAY, marginBottom: 5 }}>{isKeep ? "KEEP" : "tap to keep this one"}</div>
              <Photo product={p} meta={meta} onZoom={onZoom} />
              <div style={{ fontSize: 13, fontWeight: 800, color: "#fff", lineHeight: 1.3, marginTop: 7 }}>{nameOf(pid)}</div>
              <div style={{ fontSize: 11.5, color: GRAY, marginTop: 3 }}>{code ? `Code ${code}` : "No style code"}</div>
              {price && <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff", marginTop: 2 }}>{price}</div>}
              <div style={{ marginTop: 6 }}><StockLines pid={pid} allStock={allStock} registry={registry} loaded={isLoaded(pid)} failed={isFailed(pid)} onRetry={onRetry} /></div>
              {many && (
                <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); onNotThisOne(pid); }}
                        style={{ marginTop: 8, background: "none", border: "none", color: GRAY, textDecoration: "underline", fontSize: 11.5, cursor: "pointer", fontFamily: FONT, padding: 0 }}>
                  Not this one
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div data-testid="dup-plan" style={{ marginTop: 10, padding: "9px 11px", borderRadius: 12, background: "rgba(74,127,255,.07)", border: "1px solid rgba(74,127,255,.25)", fontSize: 12, lineHeight: 1.5, color: "#CFE0FF" }}>
        <div style={{ fontWeight: 800, marginBottom: 3 }}>What will happen</div>
        {lines.map((l, i) => <div key={i} style={{ marginTop: i ? 4 : 0 }}>{l}</div>)}
      </div>

      {error && <div style={{ marginTop: 8, fontSize: 12, color: AMBER }}>{error}</div>}

      {confirming ? (
        <div style={{ marginTop: 10, padding: 10, borderRadius: 12, border: "1px solid rgba(248,113,113,.4)" }}>
          <div style={{ fontSize: 13, color: "#fff", fontWeight: 700, marginBottom: 8 }}>Different products — never suggest this again?</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => { setConfirming(false); onNotSame(); }}
                    style={{ ...bigBtn, background: "rgba(248,113,113,.16)", border: "1px solid rgba(248,113,113,.5)", color: RED }}>Yes</button>
            <button type="button" onClick={() => setConfirming(false)}
                    style={{ ...bigBtn, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.14)", color: "#dfe7ff" }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
          <button type="button" disabled={busy || !stockLoaded} onClick={onMerge}
                  style={{ ...bigBtn, background: "rgba(74,222,128,.2)", border: "1px solid rgba(74,222,128,.55)", color: GREEN, opacity: stockLoaded ? 1 : .45 }}>MERGE</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(true)}
                  style={{ ...bigBtn, background: "transparent", border: "1px solid rgba(248,113,113,.5)", color: RED }}>NOT THE SAME</button>
        </div>
      )}
    </div>
  );
}

export default function DuplicatesReview({ products = [] }) {/*@lifted useDuplicatesReviewEngine (DuplicatesReview.engine.jsx)*/
  const {
    registry, ready, stats, loadError, setLimit, setPicked, merge, setMerge, zoom, setZoom, busy, errors, isLoaded, isFailed, productById, groups, shown,
    retryPid, allStock, keeperOf, notSame, notThisOne, groupReady, startMerge, afterMerged,
  } = useDuplicatesReviewEngine({ products });/*@back*/

  if (merge && productById.get(merge.loser) && productById.get(merge.keeper)) {
    return (
      <MergeProducts initialLoser={productById.get(merge.loser)} initialSurvivor={productById.get(merge.keeper)}
                     products={products} allStock={allStock} registry={registry}
                     onClose={() => setMerge(null)} onMerged={afterMerged} />
    );
  }


  return (
    <div style={{ fontFamily: FONT, maxWidth: 860 }}>
      <div style={{ fontSize: 12, color: GRAY, marginBottom: 12 }}>
        {ready === undefined ? "Loading the list…"
          : <>{groups.length} possible duplicate{groups.length === 1 ? "" : "s"}{ready?.updatedAt ? ` · Updated ${relativeTime(ready.updatedAt)}` : ""}</>}
      </div>
      {loadError && <div style={{ color: AMBER, fontSize: 12, marginBottom: 10 }}>Could not read the list: {loadError}</div>}

      {ready !== undefined && groups.length === 0 && (
        <div style={{ padding: "22px 6px", color: GRAY, fontSize: 13.5, lineHeight: 1.6 }}>
          <div style={{ color: "#fff", fontWeight: 700, marginBottom: 4 }}>No possible duplicates right now.</div>
          The Mac mini checks new products every night.
          {stats && (
            <div style={{ fontSize: 11.5, marginTop: 8 }} data-testid="dup-stats">
              Scanned {(stats.scanned?.footwear || 0) + (stats.scanned?.rest || 0)} · waiting {stats.waiting || 0}
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {shown.map((g) => (
          <GroupCard key={g.id} group={g} products={products} productById={productById} registry={registry}
                     allStock={allStock} isLoaded={isLoaded} isFailed={isFailed} onRetry={retryPid} stockLoaded={groupReady(g)} keeper={keeperOf(g)}
                     onKeeper={(pid) => setPicked((p) => ({ ...p, [g.id]: pid }))}
                     onMerge={() => startMerge(g)} onNotSame={() => notSame(g)} onNotThisOne={(pid) => notThisOne(g, pid)}
                     onZoom={setZoom} busy={!!busy[g.id]} error={errors[g.id]} />
        ))}
      </div>

      {groups.length > shown.length && (
        <button type="button" onClick={() => setLimit((n) => n + PAGE_SIZE)}
                style={{ ...bigBtn, marginTop: 16, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.14)", color: "#dfe7ff" }}>
          Show more · {groups.length - shown.length} left
        </button>
      )}

      {zoom && (
        <div onClick={() => setZoom(null)} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,.92)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
          <img src={zoom} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", background: "#fff", borderRadius: 8 }} />
        </div>
      )}
    </div>
  );
}
