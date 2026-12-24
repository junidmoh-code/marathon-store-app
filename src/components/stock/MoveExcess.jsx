// ─── MOVE EXCESS — network-wide rebalance (card-by-card) ──────────────────────
// Owner spec v3 (2026-07-12): excess detection covers the WHOLE network, not
// just Hub 2. Any location holding more than its approved target surfaces here:
//   • Hub 2 — strict: every unit above target (it's a refill buffer, not storage)
//   • Marathon PE / Trophy — significant surplus only (≥2 above target; stores
//     legitimately sell down small overage on their own)
// The operator reviews ONE product card at a time — photo, name, per-size
// stepper chips (have → target → move) — picks a destination (stores may send
// back to Hub 2 or straight to Central; Hub 2 sends to Central) and transfers.
// Confirming advances to the next card until the cleanup is complete.
//
// Every write is applyMovement transfer_out (atomic, idempotent per movementId,
// one ledger batch id per confirm). Live stock retires cards instantly;
// re-opening recomputes, so double-moves are structurally impossible.

import React, { useEffect, useMemo, useState } from "react";
import { ref, get } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells, useStockTargets, useRefillRequests, useEngineConfig, useStockHeld } from "./useStock";
import { applyMovement } from "./applyMovement";
import { encodeSizeKey } from "../../utils/sizeKey";
import { GLASS, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, FONT } from "./ui";
import { ProductCard, Badge, SizeStepperChip, CHIP_GRID } from "./healthWidgets";
import { openPickList } from "../../print/pickList";
import { serverNowMs } from "../../utils/serverTime";
import { setUpdateBusy } from "../../update/updateChecker";
import { useMySections } from "../../utils/useMySections";
import { computeMoveExcessCards, excessSources, isBufferHub } from "./moveExcessCore";
import { nameOf, centralId } from "./sectionRouting";
import { isLive } from "../../utils/networkRegistry";
import { numberRank } from "../../utils/productSearch";
/*@engine*/
import {
  useMoveExcessEngine,
} from "./MoveExcess.engine.jsx";
/*@engine end*/
/*@lifted core1: STORE_EXCESS_MIN, GARMENT_TYPES, garmentType, GARMENT_ORDER (MoveExcess.engine.jsx)*/

export default function MoveExcess({ products = [], actorRole }) {/*@lifted useMoveExcessEngine (MoveExcess.engine.jsx)*/
  const {
    sources, label, bufferHub, hubDestOf, setEdits, busy, lastResult, movedTotal, locFilter, setLocFilter, search, setSearch, destView, setDestView,
    hubViewLabel, routes, printRoute, destTotals, shown, locCount, groups, hubQtyOf, centralQtyOf, transferTo, pill,
  } = useMoveExcessEngine({ products, actorRole });/*@back*/

  return (
    <div>
      {/* Summary strip */}
      <div style={{ ...GLASS, padding: "11px 14px", marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>Excess rebalance</div>
          <div style={{ color: GRAY, fontSize: 11, marginTop: 2 }}>
            Above approved targets{movedTotal > 0 ? ` · ${movedTotal} units moved this session` : ""}
          </div>
        </div>
        <span style={{ fontSize: 12, fontWeight: 800, color: BLUE_L, background: "rgba(60,110,255,.1)", border: "1px solid rgba(60,110,255,.3)", borderRadius: 999, padding: "5px 12px", whiteSpace: "nowrap" }}>
          {shown.length} product{shown.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Location sections — every excess product visible, per location */}
      <div style={{ ...GLASS, padding: "10px 12px", marginBottom: 10 }}>
        <div style={{ fontSize: 10.5, color: GRAY, textTransform: "uppercase", letterSpacing: ".06em", fontWeight: 800, marginBottom: 8 }}>
          Print pick lists — hand each route to a different staff member (printing moves nothing; confirm here after)
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {routes.map((r) => (
            <button key={`${r.from}>${r.to}`} onClick={() => printRoute(r)} disabled={!r.units}
                    style={{ ...pill(false), opacity: r.units ? 1 : 0.4 }}>
              🖨 {label(r.from)} → {label(r.to)} ({r.units})
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button onClick={() => setDestView("hub")}
                style={{ ...pill(destView === "hub"), flex: 1, padding: "12px", textAlign: "center", fontSize: 13 }}>
          → {hubViewLabel} · {destTotals.hub} units
        </button>
        <button onClick={() => setDestView("central")}
                style={{ ...pill(destView === "central"), flex: 1, padding: "12px", textAlign: "center", fontSize: 13 }}>
          → Central · {destTotals.central} units
        </button>
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        <button onClick={() => setLocFilter("all")} style={pill(locFilter === "all")}>All ({shown.length})</button>
        {sources.map((l) => (
          <button key={l} onClick={() => setLocFilter(l)} style={pill(locFilter === l)}>
            {label(l)} ({locCount(l)})
          </button>
        ))}
      </div>
      <input
        value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products…"
        style={{ width: "100%", boxSizing: "border-box", marginBottom: 12, padding: "11px 14px", borderRadius: 12,
                 border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.04)", color: "#fff",
                 fontSize: 13.5, fontFamily: FONT, outline: "none" }}
      />

      {lastResult && (
        <div style={{ ...GLASS, padding: "10px 13px", marginBottom: 12, fontSize: 12.5 }}>
          <span style={{ color: GREEN, fontWeight: 700 }}>{lastResult.name}: {lastResult.moved} units → {String(lastResult.dest).split(" + ").map((d) => label(d)).join(" + ")} ✓</span>
          {lastResult.failed.length > 0 && <div style={{ color: RED, marginTop: 4 }}>Failed: {lastResult.failed.join(" · ")}</div>}
        </div>
      )}

      {shown.length === 0 && (
        <div style={{ ...GLASS, padding: 24, textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: GREEN }}>Nothing to rebalance 🎉</div>
          <div style={{ color: GRAY, fontSize: 12.5, marginTop: 6 }}>
            {locFilter === "all" ? "No location holds" : `${label(locFilter)} holds nothing`} meaningfully above its approved targets.
          </div>
        </div>
      )}

      {groups.map((g) => (
        <React.Fragment key={g.label}>
          <div style={{ fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".08em",
                        fontWeight: 800, margin: "16px 2px 8px", display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ color: "#fff" }}>{g.label}</span>
            <span>{g.items.length} product{g.items.length === 1 ? "" : "s"} · {g.units} units above target</span>
          </div>
          {g.items.map((c) => {
        // The engine RECOMMENDS (prefilled steppers); the warehouse DECIDES —
        // one Transfer button per destination, each independently editable and
        // skippable (owner UX directive 2026-07-13).
        const hubDest = hubDestOf(c.loc);
        const hubTotal = c.sizes.reduce((t, s) => t + hubQtyOf(c, s), 0);
        const hubRecommended = c.sizes.reduce((t, s) => t + (s.toHub || 0), 0);
        const centralTotal = c.sizes.reduce((t, s) => t + centralQtyOf(c, s), 0);
        const centralRecommended = c.sizes.reduce((t, s) => t + (s.toCentral || 0), 0);
        const section = { border: "1px solid rgba(255,255,255,.09)", borderRadius: 12, padding: "10px 12px", marginTop: 10 };
        const sectionHead = { display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8, fontSize: 12.5 };
        return (
          <ProductCard key={c.key}
            photo={c.photo} productId={c.pid} name={c.name}
            badges={<>
              <Badge tone={BLUE_L}>{label(c.loc)}</Badge>
              <Badge tone={AMBER}>{c.totalExcess} ABOVE TARGET</Badge>
            </>}
            sub={c.sizes.map((s) => `${s.size}: have ${s.have} / target ${s.target}`).join(" · ")}
          >
            {destView === "hub" && !bufferHub(c.loc) && hubRecommended > 0 && (
              <div style={section}>
                <div style={sectionHead}>
                  <span style={{ fontWeight: 800, color: BLUE_L }}>→ {label(hubDest)}</span>
                  <span style={{ color: GRAY }}>engine recommends {hubRecommended} (covers its refill need)</span>
                </div>
                <div style={CHIP_GRID}>
                  {c.sizes.filter((s) => (s.toHub || 0) > 0).map((s) => (
                    <SizeStepperChip key={`h-${s.size}`}
                      size={s.size} qty={hubQtyOf(c, s)} max={s.toHub || 0}
                      onChange={(v) => setEdits((prev) => ({ ...prev, [`${c.key}|${s.size}|hub`]: v }))}
                      hint={`recommended ${s.toHub}`}
                      disabled={busy === c.key}
                    />
                  ))}
                </div>
                <button onClick={() => transferTo(c, "hub")} disabled={busy === c.key || hubTotal === 0}
                        style={{ ...bGreen, width: "100%", marginTop: 10, padding: "11px", opacity: busy === c.key || hubTotal === 0 ? 0.55 : 1 }}>
                  {busy === c.key ? "Transferring…" : `Transfer ${hubTotal} to ${label(hubDest)}`}
                </button>
              </div>
            )}
            {destView === "central" && (
            <div style={section}>
              <div style={sectionHead}>
                <span style={{ fontWeight: 800, color: AMBER }}>→ Central</span>
                <span style={{ color: GRAY }}>engine recommends {centralRecommended} (true surplus)</span>
              </div>
              <div style={CHIP_GRID}>
                {c.sizes.map((s) => (
                  <SizeStepperChip key={`c-${s.size}`}
                    size={s.size} qty={centralQtyOf(c, s)}
                    max={bufferHub(c.loc) ? s.excess : Math.max(s.have - s.target, 0)}
                    onChange={(v) => setEdits((prev) => ({ ...prev, [`${c.key}|${s.size}|central`]: v }))}
                    hint={`recommended ${s.toCentral || 0}`}
                    disabled={busy === c.key}
                  />
                ))}
              </div>
              <button onClick={() => transferTo(c, "central")} disabled={busy === c.key || centralTotal === 0}
                      style={{ ...bGreen, width: "100%", marginTop: 10, padding: "11px", opacity: busy === c.key || centralTotal === 0 ? 0.55 : 1 }}>
                {busy === c.key ? "Transferring…" : `Transfer ${centralTotal} to Central`}
              </button>
            </div>
            )}
          </ProductCard>
        );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}
