// ─── ENGINE of Hub3PullTab.jsx ───
// Moved out of Hub3PullTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHub3PullViewEngine: answering the pairs one hub asks of another
import { useMemo, useState } from "react";
import { groupHub3Cards, initialChoice, sendLines, DEST_LABEL, HUB3_SUBTABS, countByDest, pickSubTab } from "./hub3PullCore";

/*@lift core1*/

const errorText = (from) => ({
  insufficient_stock: `${from}'s count shows none free`,
  count_low: `${from}'s count is lower than that`,
  being_sent: "another phone is sending it",
  already_answered: "already answered",
  permission_denied: "this account cannot send stock",
});/*@end core1*/
/*@lift core2*/

// The same view serves the CONCRETE tab at Hub 1 / Hub 2 (Pine designer move,
// Junid 5 Dec 2026 — PineDesignerTab.jsx): no sub-tabs, cards go to Hub 3,
// the count shown is the sending hub's. Every default below is the Hub 3 tab
// exactly as it was.
const HUB3_INTRO = "Hub 1 and Hub 2 have sold out of these and Central has none. Send what you can.";/*@end core2*/

export {
  errorText, HUB3_INTRO,
};

export function useHub3PullViewEngine({ mirror, settled, hub3Has, productsById = {}, renderPhoto, callSend,
  subTabs = HUB3_SUBTABS, dests = HUB3_SUBTABS, intro = HUB3_INTRO, countLabel = "Hub 3 count", fromLabel = "Hub 3", testId = "hub3-pull" }) {/*@lift useHub3PullViewEngine*/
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

  const openCard = allCards.find((c) => c.key === openKey) || null;/*@end useHub3PullViewEngine*/
  return {
    hidden, setHidden, tapped, setTapped, openKey, setOpenKey, choice, setChoice, notes, setNotes, allCards, counts, sub, cards, nameOf, open, close,
    send, openCard,
  };
}
