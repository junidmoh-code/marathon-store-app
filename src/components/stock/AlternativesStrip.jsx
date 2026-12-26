import { useEffect, useRef } from "react";
import { formatSize } from "../../utils/sizeLabel";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";

// ─── THE ALTERNATIVES STRIP ──────────────────────────────────────────────────
// Owner spec 2026-09-06. Under the refusal — which is unchanged, word for word
// — a horizontally scrollable row of up to eight shoes that CAN be sold right
// now. Photo, name, the sizes actually available, the price, and one short line
// saying why it matched.
//
// EVERY ROW IS SELLABLE IN THE SIZE THAT WAS TAPPED (2026-10-01), and since
// 2026-10-09 the rows are drawn from EVERY shoe sellable in that size, best
// match first — so an empty list means nothing in that size can be ordered
// from anywhere this shop orders from, and the strip says exactly that:
// "Nothing in size 8 is available anywhere right now". It used to say "No
// similar styles in size 8", which was false whenever the twelve stored
// neighbours happened not to come in an 8 (Junid's Ducks of a Feather report).
//
// `rows` null/undefined means "not answered yet" (availability still settling)
// and renders NOTHING — no skeleton, and never the empty state, which would be
// a claim the screen cannot yet make. An empty ARRAY is a real answer.
//
// Every row here has ALREADY passed the availability join (alternativesCore);
// this component renders and never re-decides. The sizes printed are the ones
// the resolver said were sellable at the hub that would supply them, at the
// moment the chip was tapped.
//
// TAPPING ONE SELECTS THAT SHOE — it never returns to the catalogue. The
// customer's original size comes with them when the shoe has it; when it does
// not, the shoe opens on its own size grid with nothing chosen, because
// pre-choosing a size nobody asked for is how a wrong pair gets ordered.
export function AlternativesStrip({ rows, requestedSize, onPick, onShown, compact = false }) {
  // Telemetry hook, log only: fired once per (shoe, size) the strip is shown
  // for, after availability has answered. Never feeds back into the rows.
  const shownFor = useRef("");
  const answered = Array.isArray(rows);
  useEffect(() => {
    if (!answered || !onShown || !requestedSize) return;
    const k = String(requestedSize);
    if (shownFor.current === k) return;
    shownFor.current = k;
    onShown();
    // onShown is a fresh closure every render; the ref, not the deps, makes
    // this once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, requestedSize]);
  if (!answered) return null;
  if (!rows.length) {
    if (!requestedSize) return null;
    return (
      <div role="status" style={{ marginBottom: compact ? 8 : "0.9rem", padding: compact ? "8px 10px" : "10px 12px",
                                  borderRadius: 10, border: "1px dashed rgba(255,255,255,.16)",
                                  color: "rgba(233,238,255,.62)", fontSize: compact ? 11.5 : 12.5, fontWeight: 700 }}>
        Nothing else in size {formatSize(requestedSize)} is available here right now
      </div>
    );
  }
  const money = (n) => "R" + Number(n).toLocaleString("en-ZA", { maximumFractionDigits: 0 });
  const cardW = compact ? 132 : 148;
  return (
    <div style={{ marginBottom: compact ? 8 : "0.9rem" }}>
      <div style={{ color: "rgba(233,238,255,.5)", fontSize: compact ? 10.5 : 11, fontWeight: 800,
                    letterSpacing: ".07em", textTransform: "uppercase", marginBottom: 7 }}>
        Available now instead
      </div>
      {/* One row, scrolled sideways. A wrapped grid would push the size picker
          and the Add button off a phone screen, and the picker is what the
          assistant came here for. */}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4,
                    WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
        {rows.map((r) => (
          <button key={r.product.id} onClick={() => onPick(r)}
            title={`${r.product.name} — ${r.why}`}
            style={{ flex: `0 0 ${cardW}px`, width: cardW, textAlign: "left", padding: 0,
                     // NEUTRAL, not blue. Blue is "chosen" on the size chips a
                     // few pixels below, and eight blue-bordered cards next to
                     // that grid read as pre-selected.
                     border: "1px solid rgba(255,255,255,.14)", borderRadius: 12,
                     background: "rgba(255,255,255,.04)", color: "inherit", cursor: "pointer",
                     fontFamily: "inherit", overflow: "hidden",
                     // photo at the top, whatever the height of its neighbours
                     display: "flex", flexDirection: "column", justifyContent: "flex-start" }}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", background: "rgba(0,0,0,.25)" }}>
              <PrimaryPhoto product={r.product} alt=""
                   style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              {/* The size the customer actually asked for, called out on the
                  photo — it is the only fact that decides whether this row is
                  the answer or merely a near miss. */}
              {r.hasRequestedSize && (
                <span style={{ position: "absolute", top: 6, left: 6, padding: "2px 7px", borderRadius: 999,
                               background: "rgba(16,185,129,.92)", color: "#04150E", fontSize: 10, fontWeight: 900,
                               letterSpacing: ".03em" }}>
                  Size {formatSize(r.matchedSize ?? requestedSize, r.product)}
                </span>
              )}
            </div>
            <div style={{ padding: "7px 8px 9px" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.25, color: "#E9EEFF",
                            display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {r.product.name}
              </div>
              <div className="sky-money" style={{ marginTop: 4, fontSize: 12, fontWeight: 800, color: "#7AA2FF" }}>
                {money(r.product.retailPrice)}
              </div>
              {/* The sizes are the point of the card. Printed in full rather
                  than counted: "4 sizes" makes the assistant tap to find out
                  whether any of them is the one in front of them. */}
              <div style={{ marginTop: 4, fontSize: 10.5, fontWeight: 700, color: "rgba(233,238,255,.62)", lineHeight: 1.3 }}>
                {r.sizes.map((sz) => (sz === "Free Size" ? "OS" : formatSize(sz, r.product))).join(" · ")}
              </div>
              <div style={{ marginTop: 5, fontSize: 10, fontWeight: 600, color: "rgba(157,188,255,.72)", lineHeight: 1.3 }}>
                {r.why}{r.hubLabel ? ` · ${r.hubLabel}` : ""}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export default AlternativesStrip;
