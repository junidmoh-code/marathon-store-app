// ─── HUB 3 TAB: "MARATHON" — Hub 1 / Hub 2 ask Hub 3 for sneakers ────────────
// (Junid, 5 Dec 2026; functions/lib/hub3-pull.cjs has the rule.)
//
// Built like the old On Hold tab: full-width cards, edge to edge, shorter than
// a normal card — photo, product name, destination (Hub 1 or Hub 2) and the
// sizes asked with their numbers. Tap a card to open it. Each size on its own:
// send the full amount, fewer with a +/- stepper (never typed), or reject it
// (stepper to 0). Then ONE Send.
//
// INSTANT: the card leaves this phone the moment Send is tapped; the stock
// movement and request writes run in the background in hub3PullSend. A line
// the server refuses comes back with a short note, nothing moved for it.
//
// READS: /refill_engine/hub3Pull/open (a small mirror the scan keeps), and
// Hub 3's own stock cells (the hub's view already subscribes to them).
//
// HUB 1 / HUB 2 SUB-TABS (Junid, 5 Dec 2026 17:50): two sub-tabs at the top,
// each with its own count (sizes asked — they add up to the Marathon badge),
// so each hub's requests are worked through on their own. Cards, the per-size
// stepper and Send are unchanged.
//
// Hub3PullView is the screen itself, fed plain values (previewable, testable);
// the default export wires it to the live reads and to hub3PullSend.

import React, { useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { usePathState, useStockCells } from "./useStock";
import { FONT, BLUE, GREEN, RED, AMBER } from "./ui";
import { groupHub3Cards, initialChoice, stepChoice, sendLines, DEST_LABEL, HUB3_SUBTABS, countByDest, pickSubTab } from "./hub3PullCore";
import { stockSizeKey } from "../../utils/sizeKey";

const sendCall = () => httpsCallable(functions, "hub3PullSend");

const errorText = (from) => ({
  insufficient_stock: `${from}'s count shows none free`,
  count_low: `${from}'s count is lower than that`,
  being_sent: "another phone is sending it",
  already_answered: "already answered",
  permission_denied: "this account cannot send stock",
});

export default function Hub3PullTab({ productsById = {}, renderPhoto }) {
  const { value: mirror, settled } = usePathState("refill_engine/hub3Pull/open");
  const hub3Cells = useStockCells("hub3");
  const hub3Has = (pid, size) => {
    const c = hub3Cells?.[pid]?.[stockSizeKey(size)] ?? hub3Cells?.[pid]?.[size];
    return c && typeof c.qty === "number" ? c.qty : 0;
  };
  return <Hub3PullView mirror={mirror} settled={settled} hub3Has={hub3Has} productsById={productsById} renderPhoto={renderPhoto}
    callSend={(lines) => sendCall()({ lines })} />;
}

// The same view serves the CONCRETE tab at Hub 1 / Hub 2 (Pine designer move,
// Junid 5 Dec 2026 — PineDesignerTab.jsx): no sub-tabs, cards go to Hub 3,
// the count shown is the sending hub's. Every default below is the Hub 3 tab
// exactly as it was.
const HUB3_INTRO = "Hub 1 and Hub 2 have sold out of these and Central has none. Send what you can.";
export function Hub3PullView({ mirror, settled, hub3Has, productsById = {}, renderPhoto, callSend,
  subTabs = HUB3_SUBTABS, dests = HUB3_SUBTABS, intro = HUB3_INTRO, countLabel = "Hub 3 count", fromLabel = "Hub 3", testId = "hub3-pull" }) {
  const [hidden, setHidden] = useState(() => new Set());
  const [tapped, setTapped] = useState(null);
  const [openKey, setOpenKey] = useState(null);
  const [choice, setChoice] = useState({});
  const [notes, setNotes] = useState([]);   // [{ text, tone }]

  const allCards = useMemo(() => groupHub3Cards(mirror || {}, hidden, dests), [mirror, hidden, dests]);
  const counts = useMemo(() => countByDest(mirror || {}, hidden), [mirror, hidden]);
  const sub = subTabs ? pickSubTab(tapped, counts) : null;
  const cards = sub ? allCards.filter((c) => c.dest === sub) : allCards;
  const nameOf = (pid) => productsById?.[pid]?.name || "Product";

  const open = (card) => { setTapped(card.dest); setOpenKey(card.key); setChoice(initialChoice(card, (l) => hub3Has(card.productId, l.size))); };
  const close = () => { setOpenKey(null); setChoice({}); };

  const send = (card) => {
    const lines = sendLines(card, choice);
    const ids = lines.map((l) => l.requestId);
    const units = lines.reduce((t, l) => t + l.send, 0);
    // Gone from this phone at once.
    setHidden((h) => new Set([...h, ...ids]));
    close();
    setNotes((n) => [{ text: units > 0 ? `Sending ${units} to ${DEST_LABEL[card.dest]}: ${nameOf(card.productId)}` : `Rejected: ${nameOf(card.productId)}`, tone: "ok" }, ...n].slice(0, 4));
    Promise.resolve().then(() => callSend(lines)).then((res) => {
      const failed = (res?.data?.results || []).filter((r) => !r.ok);
      if (!failed.length) return;
      // Put the refused lines back so they can be answered again.
      setHidden((h) => { const n = new Set(h); for (const f of failed) n.delete(f.requestId); return n; });
      const size = (id) => card.lines.find((l) => l.requestId === id)?.size || "";
      setNotes((n) => [{ tone: "err", text: `${nameOf(card.productId)} — not sent: ${failed.map((f) => `size ${size(f.requestId)} (${errorText(fromLabel)[f.error] || f.error})`).join(", ")}` }, ...n].slice(0, 4));
    }).catch((e) => {
      setHidden((h) => { const n = new Set(h); for (const id of ids) n.delete(id); return n; });
      setNotes((n) => [{ tone: "err", text: `${nameOf(card.productId)} — not sent, check the connection and try again (${e?.message || "error"})` }, ...n].slice(0, 4));
    });
  };

  const openCard = allCards.find((c) => c.key === openKey) || null;

  return (
    <div data-testid={testId} style={{ fontFamily: FONT, margin: "0 -13px" }}>
      <div style={{ padding: "0 13px 10px", fontSize: 12, color: "rgba(255,255,255,.45)", lineHeight: 1.4 }}>
        {intro}
      </div>
      {subTabs && <div role="tablist" style={{ display: "flex", gap: 6, padding: "0 13px 10px" }}>
        {subTabs.map((d) => {
          const on = d === sub;
          return (
            <button key={d} type="button" role="tab" id={`hub3-sub-tab-${d}`} aria-controls="hub3-sub-panel" aria-selected={on} tabIndex={on ? 0 : -1} data-testid={`hub3-sub-${d}`}
              onClick={() => setTapped(d)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                const next = HUB3_SUBTABS[(HUB3_SUBTABS.indexOf(d) + (e.key === "ArrowRight" ? 1 : HUB3_SUBTABS.length - 1)) % HUB3_SUBTABS.length];
                setTapped(next);
                e.currentTarget.parentElement?.querySelector(`#hub3-sub-tab-${next}`)?.focus();
              }}
              style={{ flex: 1, minWidth: 0, padding: "9px 6px", borderRadius: 999, fontFamily: FONT, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
                background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)",
                border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.08)",
                color: on ? "#9DBCFF" : "rgba(255,255,255,.45)" }}>
              {DEST_LABEL[d]}
              <span style={{ minWidth: 20, height: 20, padding: "0 6px", borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center",
                fontSize: 11, fontWeight: 800, background: counts[d] > 0 ? (on ? "#F59E0B" : "rgba(245,158,11,.85)") : "rgba(255,255,255,.08)", color: counts[d] > 0 ? "#000" : "rgba(255,255,255,.4)" }}>{counts[d]}</span>
            </button>
          );
        })}
      </div>}
      {notes.map((n, i) => (
        <div key={i} style={{ margin: "0 13px 8px", padding: "8px 12px", borderRadius: 10, fontSize: 12, fontWeight: 600,
          background: n.tone === "err" ? "rgba(248,113,113,.12)" : "rgba(74,222,128,.10)", color: n.tone === "err" ? RED : GREEN }}
          onClick={() => setNotes((all) => all.filter((_, j) => j !== i))}>{n.text}</div>
      ))}
      <div {...(sub ? { role: "tabpanel", id: "hub3-sub-panel", "aria-labelledby": `hub3-sub-tab-${sub}` } : {})}>
      {!settled && <div style={{ padding: "20px 13px", color: "rgba(255,255,255,.4)", fontSize: 13 }}>Loading…</div>}
      {settled && !cards.length && <div style={{ padding: "20px 13px", color: "rgba(255,255,255,.4)", fontSize: 13 }}>{sub ? `Nothing asked of ${fromLabel} for ${DEST_LABEL[sub]} right now.` : `Nothing asked of ${fromLabel} right now.`}</div>}
      {cards.map((card) => (
        <div key={card.key} className="pull-row" onClick={() => open(card)}
          style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 13px", cursor: "pointer",
            background: "rgba(60,110,255,.05)", borderTop: "1px solid rgba(60,110,255,.15)", borderBottom: "1px solid rgba(60,110,255,.15)", marginBottom: 6 }}>
          {renderPhoto ? renderPhoto(card.productId, 40) : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(card.productId)}</div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,.55)", marginTop: 2 }}>
              <span style={{ color: BLUE, fontWeight: 700 }}>→ {DEST_LABEL[card.dest]}</span>
              {"  "}{card.lines.map((l) => `${l.size || "One size"}×${l.qty}`).join("  ")}
            </div>
          </div>
          <div style={{ fontSize: 18, color: "rgba(255,255,255,.3)" }}>›</div>
        </div>
      ))}
      </div>

      {openCard && (
        <div onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 1000, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#0a0e18", width: "100%", maxWidth: 560, borderRadius: "16px 16px 0 0", padding: "16px 16px 22px", maxHeight: "85vh", overflowY: "auto", border: "1px solid rgba(255,255,255,.08)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              {renderPhoto ? renderPhoto(openCard.productId, 52) : null}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: "#fff" }}>{nameOf(openCard.productId)}</div>
                <div style={{ fontSize: 12, color: BLUE, fontWeight: 700, marginTop: 2 }}>Send to {DEST_LABEL[openCard.dest]}</div>
              </div>
              <button onClick={close} style={{ background: "none", border: "none", color: "rgba(255,255,255,.5)", fontSize: 22, cursor: "pointer" }}>×</button>
            </div>
            {openCard.lines.map((l) => {
              const n = Number.isFinite(choice[l.requestId]) ? choice[l.requestId] : l.qty;
              const has = hub3Has(openCard.productId, l.size);
              const rejected = n === 0;
              return (
                <div key={l.requestId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid rgba(255,255,255,.06)" }}>
                  <div style={{ width: 64 }}>
                    <div style={{ fontWeight: 800, fontSize: 16, color: "#fff" }}>{l.size || "One size"}</div>
                    <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)" }}>asked {l.qty}</div>
                  </div>
                  <div style={{ flex: 1, fontSize: 11, color: has < n ? AMBER : "rgba(255,255,255,.45)" }}>{countLabel}: {has}</div>
                  <button aria-label="fewer" onClick={() => setChoice((c) => stepChoice(c, l, -1))} disabled={n <= 0}
                    style={stepBtn(n <= 0)}>−</button>
                  <div style={{ width: 54, textAlign: "center", fontWeight: 800, fontSize: rejected ? 12 : 18, color: rejected ? RED : "var(--sky-ink-deep, #4ADE80)" }}>{rejected ? "Reject" : n}</div>
                  <button aria-label="more" onClick={() => setChoice((c) => stepChoice(c, l, +1, has))} disabled={n >= Math.min(l.qty, has)}
                    style={stepBtn(n >= Math.min(l.qty, has))}>+</button>
                  <button onClick={() => setChoice((c) => ({ ...c, [l.requestId]: rejected ? Math.max(0, Math.min(l.qty, has)) : 0 }))}
                    style={{ background: "none", border: `1px solid ${rejected ? "rgba(255,255,255,.2)" : "rgba(248,113,113,.4)"}`, color: rejected ? "#dfe7ff" : RED, borderRadius: 8, padding: "6px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer", minWidth: 58 }}>
                    {rejected ? "Undo" : "Reject"}
                  </button>
                </div>
              );
            })}
            {(() => {
              const total = sendLines(openCard, choice).reduce((t, x) => t + x.send, 0);
              return (
                <button className="id-btn id-btn--go id-main" data-reject={total > 0 ? undefined : ""} onClick={() => send(openCard)}
                  style={{ marginTop: 14, width: "100%", padding: "14px 0", borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: "pointer",
                    background: total > 0 ? "rgba(74,222,128,.18)" : "rgba(248,113,113,.14)", border: `1px solid ${total > 0 ? "rgba(74,222,128,.5)" : "rgba(248,113,113,.4)"}`, color: total > 0 ? GREEN : RED }}>
                  {total > 0 ? `Send ${total} to ${DEST_LABEL[openCard.dest]}` : "Reject all"}
                </button>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

const stepBtn = (off) => ({ width: 40, height: 40, borderRadius: 10, fontSize: 20, fontWeight: 800, cursor: off ? "default" : "pointer",
  background: off ? "rgba(255,255,255,.03)" : "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.3)", color: off ? "rgba(255,255,255,.2)" : "#9DBCFF" });
