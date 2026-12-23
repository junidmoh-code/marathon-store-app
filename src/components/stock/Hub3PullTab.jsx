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
import { T, R, sg } from "../../theme/tokens";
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
      <div style={{ padding: "0 13px 12px", fontSize: 13, color: T.label2, lineHeight: 1.4 }}>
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
              style={{ flex: 1, minWidth: 0, minHeight: 44, padding: "9px 6px", borderRadius: R.pill, fontFamily: FONT, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
                background: on ? T.accentSoft : T.card,
                border: on ? `1px solid ${T.accentLine}` : `1px solid ${T.separator}`,
                color: on ? T.accentPale : T.label2 }}>
              {DEST_LABEL[d]}
              <span style={{ minWidth: 20, height: 20, padding: "0 6px", borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center",
                fontSize: 11, fontWeight: 800, background: counts[d] > 0 ? (on ? "#F59E0B" : "rgba(245,158,11,.85)") : "rgba(255,255,255,.08)", color: counts[d] > 0 ? "#000" : T.label3 }}>{counts[d]}</span>
            </button>
          );
        })}
      </div>}
      {notes.map((n, i) => (
        <div key={i} className="sg-press" style={{ margin: "0 13px 8px", padding: "11px 12px", borderRadius: R.sm, fontSize: 13, fontWeight: 600,
          background: n.tone === "err" ? T.redSoft : T.greenSoft, color: n.tone === "err" ? T.redText : T.greenText }}
          onClick={() => setNotes((all) => all.filter((_, j) => j !== i))}>{n.text}</div>
      ))}
      <div {...(sub ? { role: "tabpanel", id: "hub3-sub-panel", "aria-labelledby": `hub3-sub-tab-${sub}` } : {})}>
      {!settled && <div style={{ ...sg.card, margin: "0 13px", padding: "28px 16px", textAlign: "center", color: T.label3, fontSize: 14 }}>Loading…</div>}
      {settled && !cards.length && <div style={{ ...sg.card, margin: "0 13px", padding: "28px 16px", textAlign: "center", color: T.label2, fontSize: 14 }}>{sub ? `Nothing asked of ${fromLabel} for ${DEST_LABEL[sub]} right now.` : `Nothing asked of ${fromLabel} right now.`}</div>}
      {cards.map((card) => (
        <div key={card.key} onClick={() => open(card)} className="sg-press"
          style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 13px", cursor: "pointer",
            background: T.card, borderTop: `1px solid ${T.separator}`, borderBottom: `1px solid ${T.separator}`, marginBottom: 8 }}>
          {renderPhoto ? renderPhoto(card.productId, 40) : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: "-0.015em", color: T.label, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(card.productId)}</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.label, marginTop: 4, lineHeight: 1.45, fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: BLUE, fontWeight: 700, fontSize: 12, marginRight: 6 }}>→ {DEST_LABEL[card.dest]}</span>
              {"  "}{card.lines.map((l) => `${l.size || "One size"}×${l.qty}`).join("  ")}
            </div>
          </div>
          <div style={{ fontSize: 22, color: T.label3 }}>›</div>
        </div>
      ))}
      </div>

      {openCard && (
        <div onClick={close} className="sg-scrim" style={{ position: "fixed", inset: 0, background: T.scrim, zIndex: 1000, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()} className="sg-sheet" style={{ ...sg.sheet, width: "100%", maxWidth: 560, borderRadius: "22px 22px 0 0", padding: "16px 16px 22px", maxHeight: "85vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              {renderPhoto ? renderPhoto(openCard.productId, 52) : null}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 17, letterSpacing: "-0.02em", color: T.label }}>{nameOf(openCard.productId)}</div>
                <div style={{ fontSize: 12, color: BLUE, fontWeight: 700, marginTop: 2 }}>Send to {DEST_LABEL[openCard.dest]}</div>
              </div>
              <button onClick={close} style={{ ...sg.quiet, width: 44, height: 44, flexShrink: 0, borderRadius: R.pill, color: T.label2, fontSize: 22, cursor: "pointer" }}>×</button>
            </div>
            {openCard.lines.map((l) => {
              const n = Number.isFinite(choice[l.requestId]) ? choice[l.requestId] : l.qty;
              const has = hub3Has(openCard.productId, l.size);
              const rejected = n === 0;
              return (
                <div key={l.requestId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${T.separator}` }}>
                  <div style={{ width: 56 }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: T.label }}>{l.size || "One size"}</div>
                    <div style={{ fontSize: 11, color: T.label3 }}>asked {l.qty}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: has < n ? AMBER : T.label3 }}>{countLabel}: {has}</div>
                  <button aria-label="fewer" onClick={() => setChoice((c) => stepChoice(c, l, -1))} disabled={n <= 0}
                    style={stepBtn(n <= 0)}>−</button>
                  <div style={{ width: 40, textAlign: "center", fontWeight: 800, fontVariantNumeric: "tabular-nums", fontSize: rejected ? 12 : 20, color: rejected ? RED : GREEN }}>{rejected ? "Reject" : n}</div>
                  <button aria-label="more" onClick={() => setChoice((c) => stepChoice(c, l, +1, has))} disabled={n >= Math.min(l.qty, has)}
                    style={stepBtn(n >= Math.min(l.qty, has))}>+</button>
                  <button onClick={() => setChoice((c) => ({ ...c, [l.requestId]: rejected ? Math.max(0, Math.min(l.qty, has)) : 0 }))}
                    style={{ background: "none", border: `1px solid ${rejected ? T.cardRim : "rgba(255,69,58,.45)"}`, color: rejected ? T.label : T.redText, borderRadius: R.sm, minHeight: 44, padding: "6px 8px", fontSize: 12, fontWeight: 700, cursor: "pointer", minWidth: 58 }}>
                    {rejected ? "Undo" : "Reject"}
                  </button>
                </div>
              );
            })}
            {(() => {
              const total = sendLines(openCard, choice).reduce((t, x) => t + x.send, 0);
              return (
                <button onClick={() => send(openCard)}
                  style={{ ...(total > 0 ? sg.primary : sg.danger), marginTop: 14, width: "100%", padding: "14px 0", borderRadius: R.md, fontSize: 16, fontWeight: 800, cursor: "pointer" }}>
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

const stepBtn = (off) => ({ width: 44, height: 44, flexShrink: 0, borderRadius: R.sm, fontSize: 20, fontWeight: 800, cursor: off ? "default" : "pointer",
  background: off ? "transparent" : T.fill, border: `1px solid ${T.separator}`, color: off ? "rgba(255,255,255,.35)" : T.label });
