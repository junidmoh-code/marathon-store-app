// ─── FIND BOX (Junid, 5 Dec 2026) ─────────────────────────────────────────────
// "Find box" beside Generate on every shoe card of the Black Friday photo screens. The tap asks boxFind for the
// product's brand box: the brand comes from the name (Vans off the wall… → Vans), the search runs in the background
// on the Mac mini with our connected web scraper — the card shows "finding box…" and then 3 small box photos.
// Junid taps one: it is kept for that brand (offered first and at once next time) and Generate starts with it in
// place of the plain/brown box (the shoe unchanged; the house-style question as for any Generate).
// AUTO MODE: when the shoe photo shows a plain/brown box and that brand already has a box picked, the card offers
// it by itself ("Generate with the Vans box"); nothing is made until he taps.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GRAY, RED, BLUE_L, AMBER } from "../stock/ui";

export const FIND_POLL_MS = 2_500;
export const FIND_LIMIT_MS = 4 * 60_000;
/** Kept for the tests (nothing is cached on the device: the server answers a known brand at once). */
export function forgetBoxes() {}

/** Is this row a shoe (Find box is for shoes)? A Black Friday row's kind, else its category. Pure. */
export function isShoeRow(r) {
  if (!r || typeof r !== "object") return false;
  if (r.kind) return r.kind === "sneakers" || r.kind === "footwear";
  return r.category === "Footwear" || /sneaker|shoe|boot|slide|loafer|sandal/i.test(String(r.categoryKey || r.cat || ""));
}

const errText = (e) => String((e && e.message) || e || "Something went wrong").replace(/^.*?:\s(?=[A-Z])/, "");

const chip = { border: "none", borderRadius: 8, padding: "4px 8px", fontSize: 11, minHeight: 28, cursor: "pointer", fontWeight: 600 };

/**
 * The Find box button and, once tapped, its panel (full width under the row's buttons).
 * props: r (the row: pid, name), api ({ boxFind }), onGenerate(r, boxKey) (Generate with that brand box),
 * offer (auto mode: { key, brand, thumb } | null), disabled, style (the button's look, to match Generate).
 */
// panelTarget (6 Dec 2026): an element under the row's fixed-height button strip — the open panel is drawn there,
// so the strip itself never changes height.
export default function FindBox({ r, api, onGenerate, offer = null, disabled = false, style = null, panelTarget = null }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);   // the brand view from boxFind
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);   // the box id being picked
  const live = useRef(true);
  const poll = useRef(null);
  useEffect(() => () => { live.current = false; clearTimeout(poll.current); }, []);

  const show = (v) => { if (!live.current || !v) return; setView(v); };
  const wait = (key, began) => {
    clearTimeout(poll.current);
    poll.current = setTimeout(async () => {
      if (!live.current) return;
      try {
        const v = await api.boxFind({ action: "status", key });
        show(v);
        if (v.state === "finding") { if (Date.now() - began < FIND_LIMIT_MS) wait(key, began); else setError("the search took too long — tap Search again"); }
      } catch (e) { if (Date.now() - began < FIND_LIMIT_MS) wait(key, began); else setError(errText(e)); }
    }, FIND_POLL_MS);
  };
  const find = async (again = false) => {
    setOpen(true); setError(null);
    try {
      const v = await api.boxFind({ action: "find", pid: r.pid, ...(again ? { again: true } : {}) });
      show(v);
      if (v.state === "finding") wait(v.key, Date.now());
    } catch (e) { if (live.current) setError(errText(e)); }
  };
  const pick = async (c) => {
    if (!view || busy) return;
    setBusy(c.id); setError(null);
    try {
      const v = await api.boxFind({ action: "choose", key: view.key, id: c.id });
      show(v);
      setOpen(false);
      onGenerate(r, v.key);
    } catch (e) { if (live.current) setError(errText(e)); }
    finally { if (live.current) setBusy(null); }
  };

  const finding = view && view.state === "finding";
  const choices = (view && view.choices) || [];
  return (
    <>
      {offer && !open && (
        <button type="button" data-testid={`autobox-${r.pid}`} disabled={disabled} onClick={() => onGenerate(r, offer.key)}
          style={{ ...chip, background: "rgba(255,190,80,.16)", color: AMBER, display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 8px 2px 2px" }}>
          {offer.thumb && <img src={offer.thumb} alt="" width={24} height={24} style={{ width: 24, height: 24, objectFit: "contain", background: "#fff", borderRadius: 5 }} />}
          Generate with the {offer.brand} box
        </button>
      )}
      <button type="button" data-testid={`findbox-${r.pid}`} disabled={disabled} onClick={() => (open ? setOpen(false) : find(false))}
        style={style || { ...chip, background: "rgba(255,255,255,.1)", color: "#fff" }}>{open ? "Close box" : "Find box"}</button>
      {open && ((p) => (panelTarget ? createPortal(p, panelTarget) : p))(
        <div data-testid={`findbox-panel-${r.pid}`} style={{ flexBasis: "100%", marginTop: 4, padding: 8, borderRadius: 10, background: "rgba(255,255,255,.05)" }}>
          {!view && !error && <div role="status" style={{ color: BLUE_L, fontSize: 12 }}>finding box…</div>}
          {view && (
            <div style={{ color: "#dfe7ff", fontSize: 12, marginBottom: 6 }}>
              <b>{view.brand}</b> box{view.known === false ? " (brand taken from the first word of the name)" : ""}
              {finding && <span role="status" style={{ color: BLUE_L }}> · finding box…</span>}
              {!finding && choices.length > 0 && <span style={{ color: GRAY }}> · tap one to generate with it</span>}
            </div>
          )}
          {choices.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {choices.map((c) => (
                <button key={c.id} type="button" data-testid={`box-${r.pid}-${c.id}`} disabled={!!busy || disabled} onClick={() => pick(c)} title={c.title || c.sourceUrl || ""}
                  style={{ position: "relative", width: 76, height: 76, padding: 0, borderRadius: 10, overflow: "hidden", background: "#fff", cursor: "pointer", border: c.chosen ? `3px solid ${BLUE_L}` : "1px solid rgba(255,255,255,.2)", opacity: busy && busy !== c.id ? 0.5 : 1 }}>
                  <img src={c.thumb} alt={`${view.brand} box`} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                  {c.chosen && <span style={{ position: "absolute", top: 2, left: 2, background: BLUE_L, color: "#000", borderRadius: 4, fontSize: 9, fontWeight: 800, padding: "0 3px" }}>last used</span>}
                  {busy === c.id && <span style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.55)", color: "#fff", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>…</span>}
                </button>
              ))}
            </div>
          )}
          {view && view.state === "failed" && <div role="alert" style={{ color: RED, fontSize: 12, marginTop: 4 }}>No box found: {view.why}</div>}
          {error && <div role="alert" style={{ color: RED, fontSize: 12, marginTop: 4 }}>{error}</div>}
          {(error || (view && !finding)) && (
            <button type="button" data-testid={`findbox-again-${r.pid}`} onClick={() => find(true)} style={{ background: "none", border: "none", color: GRAY, fontSize: 11, textDecoration: "underline", padding: 0, marginTop: 6, cursor: "pointer" }}>Search again</button>
          )}
        </div>
      )}
    </>
  );
}

/**
 * AUTO MODE for a list: asks boxFind which of these shoe rows have a plain/brown box in their photo AND a brand box
 * picked already. → { pid: { key, brand, thumb } }. Asked again when the set of shoe rows changes.
 */
export function useAutoBoxes(api, rows) {
  const [offers, setOffers] = useState({});
  const pids = (rows || []).filter(isShoeRow).map((r) => r.pid).slice(0, 120);
  const sig = pids.join(",");
  useEffect(() => {
    if (!sig || !api || !api.boxFind) return undefined;
    let on = true;
    const t = setTimeout(() => {
      api.boxFind({ action: "auto", pids: sig.split(",") }).then((x) => { if (on && x && x.offers) setOffers(x.offers); }).catch(() => {});
    }, 800);
    return () => { on = false; clearTimeout(t); };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return offers;
}
