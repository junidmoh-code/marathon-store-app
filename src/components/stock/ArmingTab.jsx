// ─── ARMING — WHICH HUB IS HOLDING WHAT, AND CHANGE IT ON THE SPOT ───────────
//
// The third tab of the Engine Policy card. Categories says what the POLICY is,
// Seating says where ONE product sits, and neither can answer the question this
// screen exists for: which products has the engine made Hub 1 responsible for,
// which Hub 2, which BOTH — and which nothing at all.
//
// ── FOUR TABS, EXCLUSIVE AND EXHAUSTIVE ──────────────────────────────────────
//   Hub 1 · Hub 2 · Both hubs · Nowhere
//
// Every product is in exactly one, so the four counts add up to the catalogue.
// "Both hubs" is the defect: slides are deliberately split across the hubs and
// arming must never spread a line to both.
//
// The first build had five OVERLAPPING sections — a product could be in three
// of them, 960 products were in none, and "armed but not seated" and "armed
// then switched off" were navigation when they are really facts about a row.
// They are badges now. Same products, same counts, one list at a time.
//
// ── AND YOU CAN ACT ON IT HERE ───────────────────────────────────────────────
// Tap a row and it opens the SEATING TAB'S OWN ROWS for that product, inline:
// every location, its reason, its per-size numbers, and Switch off / Move and
// switch off / Re-seat. Not a copy — literally SeatRow and SeatingActions,
// imported. Identify and fix in one place, without losing your position in a
// list of three thousand.
//
// THE WRITE GATES ARE NOT THIS FILE'S. SeatingActions asks
// enginePolicySeatingWritable and enginePolicySeatingMovable for itself and
// renders the refusal in its own words, so a viewer who may look and not touch
// gets the same answer here as on the Seating tab. There is exactly one place
// that decides.
//
// ── THE STANDING RULE OF THIS CARD APPLIES: NO PARAGRAPH ─────────────────────
// Numbers, labels, chips and controls. The explanations live in comments.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  armingIndex, sectionRows,
  BUCKET, BUCKET_ORDER, BUCKET_TITLE, FLAG, FLAG_LABEL, ARMING_HUBS,
} from "./armingCore";
import { readArmingContext, resolveUndecided } from "./armingStore";
import { armingHubsFor, armingSections, bucketTitles } from "./armingCore";
import { useMySections } from "../../utils/useMySections";
import { readSeatingContext } from "./seatingStore";
import { useLocations, useEngineConfigState } from "./useStock";
import { labelFor, allLocationIds, transferTargets, IN_TRANSIT } from "./locations";
import { seatingRows } from "./seatingCore";
import { SeatRow } from "./SeatingTab";
import { PhotoThumb, PhotoLightbox, Badge } from "./healthWidgets";
import { GLASS, GRAY, GREEN, RED, AMBER, BLUE_L, bGhost, input, tabOn, tabOff } from "./ui";
import { sectionName } from "../../utils/networkRegistry";
/*@engine*/
import {
  PAGE, useArmingTabEngine, useProductSeatingEngine,
} from "./ArmingTab.engine.jsx";
export {
  applyProductRead, mergeStock,
} from "./ArmingTab.engine.jsx";
/*@engine end*/
/*@lifted core1: PAGE (ArmingTab.engine.jsx)*/

const FLAG_TONE = {
  [FLAG.NOT_SEATED]: AMBER,
  [FLAG.SUPPRESSED]: GRAY,
  [FLAG.DEACTIVATED]: GRAY,
  [FLAG.UNDECIDED]: BLUE_L,
};

export default function ArmingTab({ products, viewer, flash }) {/*@lifted useArmingTabEngine (ArmingTab.engine.jsx)*/
  const {
    registry, config, configSettled, configError, network, pairSections, setSectionPick, section, titles, ctx, setCtx, loading, error, query, setQuery,
    photo, setPhoto, tab, setTab, setShown, openPid, setOpenPid, settling, contextLocations, destinations, byId, load, index, applyOne, rows, page,
  } = useArmingTabEngine({ products, viewer, flash });/*@back*/

  // Changing tab or query starts the list again from the top.
  useEffect(() => { setShown(PAGE); setOpenPid(""); }, [tab, query]);

  // ── AND THE OPEN ROW LETS GO WHEN IT LEAVES THE LIST ───────────────────────
  // Switch a product off at Hub 2 while looking at "Both hubs" and it belongs
  // in "Hub 1" — its row unmounts from under the operator. `openPid` survived
  // that, so the row rendered ALREADY EXPANDED the next time its new tab was
  // opened, with no tap: a selection the operator never made, and a second
  // full per-location read to go with it. (Senior-architect review, PR #604.)
  useEffect(() => {
    if (openPid && !rows.some((r) => r.pid === openPid)) setOpenPid("");
  }, [rows, openPid]);

  return (
    <div>
      {/* ── WHICH SECTION'S HUBS (only when there is a choice) ── */}
      {pairSections.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: ".6rem" }}>
          {pairSections.map((s) => (
            <button key={s} onClick={() => { setSectionPick(s); setCtx(null); setOpenPid(""); }} aria-pressed={section === s}
                    style={section === s ? tabOn : tabOff}>
              {sectionName(network, s)}
            </button>
          ))}
        </div>
      )}
      {/* ── FOUR CHIPS ── */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: ".8rem" }}>
        {BUCKET_ORDER.map((b) => (
          <button
            key={b}
            onClick={() => setTab(b)}
            aria-pressed={tab === b}
            style={{ ...(tab === b ? tabOn : tabOff),
              ...(b === BUCKET.BOTH_HUBS && index?.counts[b] ? { borderColor: "rgba(248,113,113,.55)" } : null) }}
          >
            {`${titles[b] || BUCKET_TITLE[b]} ${index ? index.counts[b] : "…"}`}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: ".8rem" }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search this list"
          aria-label="Search armed products"
          style={{ ...input, flex: 1, minWidth: 0 }}
        />
        <button onClick={load} disabled={loading} style={{ ...bGhost, opacity: loading ? .5 : 1 }}>
          {loading ? "…" : "Refresh"}
        </button>
      </div>

      {error && (
        <div style={{ ...GLASS, padding: ".7rem .9rem", marginBottom: ".8rem",
          border: "1px solid rgba(248,113,113,.45)", color: RED, fontSize: ".85rem" }}>{error}</div>
      )}

      <PhotoLightbox url={photo} onClose={() => setPhoto("")} />

      {!index && (loading || !configSettled) && (
        <div style={{ color: GRAY, padding: "2rem 0" }}>
          {loading ? "Reading both hubs…" : "Reading the policy…"}
        </div>
      )}

      {/* An unreadable policy node is not a quiet one — every target here
          resolves from it, so saying so is the only honest answer. */}
      {configError && (
        <div style={{ ...GLASS, padding: ".7rem .9rem", marginBottom: ".8rem",
          border: "1px solid rgba(251,191,36,.35)", color: AMBER, fontSize: ".85rem" }}>
          The engine policy could not be read — every count above is against an empty policy.
        </div>
      )}

      {index && (
        <>
          <div style={{ fontSize: 11, color: GRAY, marginBottom: ".8rem" }}>
            {`${rows.length} shown · ${ctx.readCount} scoped reads · ≈${mb(ctx.bytes)}`
              + (settling ? ` · checking ${settling.done}/${settling.total}` : "")
              + (index.deactivatedSkipped > 0 ? ` · ${index.deactivatedSkipped} deactivated` : "")}
          </div>

          {rows.length === 0 && (
            <div style={{ color: GRAY, fontSize: ".85rem", padding: "1.4rem 0" }}>
              {query.trim() ? "No match in this list." : "Nothing here."}
            </div>
          )}

          {page.map((r) => (
            <ArmRow
              hubNames={[titles.hub1_only, titles.hub2_only]}
              key={r.pid}
              row={r}
              product={byId[r.pid]}
              registry={registry}
              locations={contextLocations}
              destinations={destinations}
              config={config}
              viewer={viewer}
              open={openPid === r.pid}
              onToggle={() => setOpenPid(openPid === r.pid ? "" : r.pid)}
              onPhoto={setPhoto}
              onChanged={(freshPid, fresh) => applyOne(freshPid, fresh)}
              flash={flash}
            />
          ))}

          {rows.length > page.length && (
            <button onClick={() => setShown((n) => n + PAGE)} style={{ ...bGhost, width: "100%", marginTop: 6 }}>
              {`${rows.length - page.length} more`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ── ONE PRODUCT ──────────────────────────────────────────────────────────────
// Shut: photo, name, category, where it is armed, and any flag.
// Open: the Seating tab's own rows for every location, with its own actions.
// `hubNames` are the names of the pair's first and second hub, for the badges.
export function ArmRow({ row, product, registry, locations, destinations, config, viewer, open, onToggle, onPhoto, onChanged, flash, hubNames = ["Hub 1", "Hub 2"] }) {
  return (
    <div style={{ ...GLASS, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {/* Looking is not choosing — the thumb opens full screen without
            expanding the row, exactly as the Seating tab's list does. */}
        <PhotoThumb url={row.photoUrl} product={product} productId={row.pid} alt={row.name} onOpen={row.photoUrl ? onPhoto : undefined} />
        <button
          onClick={onToggle}
          aria-expanded={open}
          style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", color: "inherit",
            font: "inherit", padding: 0, cursor: "pointer", textAlign: "left" }}
        >
          <div style={{ fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {row.name}
          </div>
          <div style={{ fontSize: 11, color: GRAY, marginTop: 2 }}>
            {`${row.category || "No category"}${row.categoryKey ? ` · ${row.categoryKey}` : ""}`}
          </div>
        </button>
        <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {/* WHERE, in two words. The tab already says which list this is, so
              the badge earns its place only by naming the units behind it. */}
          {row.hub1.armed && <Badge tone={GREEN}>{`${hubNames[0]} · ${row.hub1.units}`}</Badge>}
          {row.hub2.armed && <Badge tone={GREEN}>{`${hubNames[1]} · ${row.hub2.units}`}</Badge>}
          {row.flags.map((f) => <Badge key={f} tone={FLAG_TONE[f] || GRAY}>{FLAG_LABEL[f]}</Badge>)}
          <span style={{ color: GRAY, fontSize: 12 }}>{open ? "Close" : "Open"}</span>
        </div>
      </div>

      {open && (
        <ProductSeating
          product={product}
          registry={registry}
          locations={locations}
          destinations={destinations}
          config={config}
          viewer={viewer}
          onChanged={onChanged}
          flash={flash}
        />
      )}
    </div>
  );
}

// ── THE SEATING TAB, INLINE, FOR ONE PRODUCT ─────────────────────────────────
//
// Opening a row reads that ONE product from every location — readSeatingContext,
// the same call the Seating tab makes and the same one the write path re-reads
// through — and hands the result to SeatRow and SeatingActions unchanged. It is
// not a second implementation of seating: it is the first one, mounted here.
//
// WHY THE FULL LOCATION LIST AND NOT JUST THE TWO HUBS. Three reasons, all
// load-bearing. The engine's dead-size rule counts units ANYWHERE, so a partial
// snapshot makes a size read as dead and the row would say "not carried" for a
// line the engine is actively seating. Move needs somewhere to move TO. And
// switchOff REFUSES outright unless the location list it is given covers the
// seat it is acting on (seatingStore.js — "a failed check that looks like a
// passed one, over live stock").
export function ProductSeating({ product, registry, locations, destinations, config, viewer, onChanged, flash }) {/*@lifted useProductSeatingEngine (ArmingTab.engine.jsx)*/
  const {
    ctx, loading, error, openLoc, setOpenLoc, pid, load, fullCtx, rows,
  } = useProductSeatingEngine({ product, registry, locations, destinations, config, viewer, onChanged, flash });/*@back*/

  if (!product) return null;

  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,.07)" }}>
      {loading && !ctx && <div style={{ color: GRAY, fontSize: ".82rem", padding: ".4rem 0" }}>Reading every location…</div>}
      {error && (
        <div style={{ color: RED, fontSize: ".82rem", padding: ".4rem 0" }}>{error}</div>
      )}
      {rows.map((seat) => (
        <SeatRow
          key={seat.loc}
          seat={seat}
          product={product}
          label={labelFor(seat.loc, registry)}
          registry={registry}
          locations={locations}
          destinations={destinations}
          ctx={fullCtx}
          viewer={viewer}
          expanded={openLoc === seat.loc}
          onToggle={() => setOpenLoc(openLoc === seat.loc ? "" : seat.loc)}
          onDone={async (msg) => {
            flash?.("ok", msg);
            setOpenLoc("");
            // Re-read this product from every location, then hand that read UP.
            // A switch-off changes which tab the row belongs in, and a list that
            // still shows it under "Both hubs" after you have just fixed it is
            // the screen lying about the work you did. The read is complete for
            // this product, so the list needs nothing else.
            const next = await load();
            if (next) onChanged?.(pid, next);
          }}
          onFail={(msg) => flash?.("bad", msg)}
        />
      ))}
    </div>
  );
}
/*@lifted core2: applyProductRead, mergeStock (ArmingTab.engine.jsx)*/

// "2.7 MB" / "812 KB" — one short number, never a paragraph.
export function mb(bytes) {
  const n = Number(bytes) || 0;
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}
