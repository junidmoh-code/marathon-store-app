// ─── ENGINE of PriceLabels.jsx ───
// Moved out of PriceLabels.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePriceLabelsEngine: the price label lines kept on this device, and printing them
import { useEffect, useState } from "react";
import { defaultTransportId, rememberTransport } from "./printers";
import { printPriceLabels, toJob } from "./printers/priceLabel";

/*@lift core1*/

const STORE_KEY = "marathon.priceLabels.lines";
const newLine = () => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "", price: "", count: "1", on: true });
function loadLines() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (Array.isArray(saved) && saved.length && saved.every((l) => l && l.id)) return saved;
  } catch { /* storage blocked or damaged: start fresh */ }
  return [newLine()];
}
const blank = (l) => !String(l.name || "").trim() && !String(l.price || "").trim();/*@end core1*/

export {
  STORE_KEY, newLine, loadLines, blank,
};

export function usePriceLabelsEngine({ onExit }) {/*@lift usePriceLabelsEngine*/
  const [lines, setLines] = useState(loadLines);
  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(lines)); } catch { /* storage blocked */ }
  }, [lines]);
  const edit = (id, patch) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const remove = (id) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.id !== id) : [newLine()]));
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok, text } — stays until the next print

  // A ticked line left completely empty is ignored; a half-filled one holds the print.
  const chosen = lines.filter((l) => l.on && !blank(l));
  const unfinished = chosen.filter((l) => !toJob(l)).length;
  const total = chosen.reduce((n, l) => n + (toJob(l)?.copies || 0), 0);
  const ready = total > 0 && !unfinished;
  const allOn = lines.every((l) => l.on);

  const print = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await printPriceLabels({ lines: chosen, transport });
    setBusy(false);
    setMsg(res.ok
      ? { ok: true, text: `Sent ${res.printed} label(s) to ${res.routeLabel}.` }
      : { ok: false, text: `Print failed: ${res.error}` });
  };/*@end usePriceLabelsEngine*/
  return {
    lines, setLines, edit, remove, transport, setTransportState, setTransport, busy, setBusy, msg, setMsg, chosen, unfinished, total, ready, allOn,
    print,
  };
}
