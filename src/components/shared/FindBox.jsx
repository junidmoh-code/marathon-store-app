// ─── FIND BOX (Junid, 5 Dec 2026; S38-BOXFIX 6 Dec 2026) ───────────────────────────────────────────────────────
// "Find box" beside Generate on every shoe card. The tap asks boxFind for the product's box. THE BRAND BOX LIBRARY
// answers at once (the product's own box, its style code's, its model's, its brand's — functions/boxFinder/
// library.cjs); a brand not in the library yet is searched on the Mac mini in the background and saved into the
// library, so it is never searched again.
// NEVER A HANGING SPINNER (S38): the card waits at most FIND_WAIT_MS. Nothing by then: "No box found" with
// Generate box (the free generator on the Mac mini draws the brand's box) and Upload box (take or choose a photo).
// UPLOAD BOX: saved to this product (its box photo) and, with "Use for all <brand> shoes" ticked, as the brand's box.
// Never the product's own photo.
// AUTO MODE: when the shoe photo shows a plain/brown box and that brand already has a box picked, the card offers
// it by itself ("Generate with the Vans box"); nothing is made until he taps.
import { boxKindOf, hasBoxTools, boxLabel } from "../../../functions/lib/box-kinds.mjs";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GRAY, RED, BLUE_L, AMBER, GREEN } from "../stock/ui";

export const FIND_POLL_MS = 1_500;
export const FIND_WAIT_MS = 20_000;   // the longest the card ever shows "finding box…"
export const GEN_WAIT_MS = 25_000;    // the longest it shows "drawing the box…"
export const FIND_LIMIT_MS = FIND_WAIT_MS; // (kept for older imports)
/** Kept for the tests (nothing is cached on the device: the server answers a known brand at once). */
export function forgetBoxes() {}

// EVERY PRODUCT THAT IS NOT CLOTHING gets Find box and Upload box (Junid, 7 Dec 2026 19:18) — ONE shared helper,
// functions/lib/box-kinds.mjs (an explicit clothing list; the box kind: shoe, watch, glasses, perfume, …).
export { boxKindOf, hasBoxTools, boxLabel };
// The plural for "Use for all Cartier watches".
const PLURAL = { shoe: "shoes", watch: "watches", glasses: "glasses", perfume: "perfumes", jewellery: "jewellery", bag: "bags", cap: "caps", belt: "belts", wallet: "wallets", gift: "products" };
const kindWord = (kind) => (kind && kind !== "shoe" ? boxLabel(kind) : "box");

/** Is this row a shoe? (Generate with this box, auto mode: shoes only.) A Black Friday row's kind, else its category. Pure. */
export function isShoeRow(r) {
  if (!r || typeof r !== "object") return false;
  if (r.kind) return r.kind === "sneakers" || r.kind === "footwear";
  return r.category === "Footwear" || /sneaker|shoe|boot|slide|loafer|sandal|footwear/i.test(String(r.categoryKey || r.cat || ""));
}

const errText = (e) => String((e && e.message) || e || "Something went wrong").replace(/^.*?:\s(?=[A-Z])/, "");
const chip = { border: "none", borderRadius: 8, padding: "4px 8px", fontSize: 11, minHeight: 28, cursor: "pointer", fontWeight: 600 };
const small = { ...chip, background: "rgba(255,255,255,.1)", color: "#fff" };
export const FROM_TEXT = { product: "used for this product", style: "used for this style code", model: "this model's box", brand: "the brand's box", picked: "the box you picked" };
const KIND_TEXT = { upload: "uploaded", photo: "photo", generated: "drawn (no photo found yet)" };

/** A photo file → base64 JPEG, at most 1600 px (the phone's photos are far larger). */
export async function fileToJpegBase64(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file is not a photo.")); i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * s)); c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * s));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.86).split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}

/** Tells the list that this row's panel is open (true) and closed or gone (false): nothing may move meanwhile. */
function useOpenSignal(open, onOpenChange) {
  const cb = useRef(onOpenChange);
  cb.current = onOpenChange;
  useEffect(() => {
    if (!open) return undefined;
    if (cb.current) cb.current(true);
    return () => { if (cb.current) cb.current(false); };
  }, [open]);
}

/**
 * UPLOAD BOX — a button; the phone's own picker (Take Photo / Photo Library / Choose File); then a tick
 * "Use for all <brand> shoes" and Save. props: pid, brand (shown in the tick, may be null), api ({ boxFind }),
 * onDone(view), style, disabled, encode (tests).
 */
export function UploadBox({ pid, brand = null, kind = "shoe", api, onDone = () => {}, style = null, disabled = false, encode = fileToJpegBase64, panelTarget = null, onOpenChange = null }) {
  const plural = PLURAL[kind] || PLURAL.shoe;
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [forBrand, setForBrand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  useOpenSignal(!!file || busy, onOpenChange); // (the "saved" note alone is not an open panel)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const pick = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setFile(f); setError(null); setSaved(null);
    try { setPreview(URL.createObjectURL(f)); } catch { setPreview(null); }
  };
  const save = async () => {
    if (!file || busy) return;
    setBusy(true); setError(null);
    try {
      const data = await encode(file);
      const v = await api.boxFind({ action: "upload", pid, data, forBrand });
      setSaved(v); setFile(null); setPreview(null);
      onDone(v);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" data-testid={`uploadbox-${pid}`} disabled={disabled || busy} onClick={(e) => { if (e && e.stopPropagation) e.stopPropagation(); if (fileRef.current) fileRef.current.click(); }} style={style || small}>Upload box</button>
      <input ref={fileRef} type="file" accept="image/*" data-testid={`uploadbox-file-${pid}`} onChange={pick} style={{ display: "none" }} />
      {(file || error || saved) && ((p) => (panelTarget ? createPortal(p, panelTarget) : p))(
        <div data-testid={`uploadbox-sheet-${pid}`} onClick={(e) => { if (e && e.stopPropagation) e.stopPropagation(); }} style={{ flexBasis: "100%", marginTop: 4, padding: 8, borderRadius: 10, background: "rgba(255,255,255,.05)", fontSize: 12, color: "#dfe7ff" }}>
          {file && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {preview && <img src={preview} alt="Box photo" style={{ width: 64, height: 64, objectFit: "contain", background: "var(--sky-img-bg, #fff)", borderRadius: 8 }} />}
              <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" data-testid={`uploadbox-brand-${pid}`} checked={forBrand} onChange={(e) => setForBrand(e.target.checked)} />
                Use for all {brand || "this brand's"} {plural}
              </label>
              <button type="button" data-testid={`uploadbox-save-${pid}`} disabled={busy} onClick={save} style={{ ...chip, background: BLUE_L, color: "#000" }}>{busy ? "Saving…" : "Save box"}</button>
              <button type="button" disabled={busy} onClick={() => { setFile(null); setPreview(null); }} style={{ ...chip, background: "none", color: GRAY }}>Cancel</button>
            </div>
          )}
          {saved && !file && <div role="status" style={{ color: GREEN }}>Box saved for this product{saved.forBrand ? ` and for all ${saved.brand} ${plural}` : ""}. The product's own photo is unchanged.</div>}
          {error && <div role="alert" style={{ color: RED }}>{error}</div>}
        </div>
      )}
    </>
  );
}

/**
 * The Find box button and, once tapped, its panel (full width under the row's buttons).
 * props: r (the row: pid, name), api ({ boxFind }), onGenerate(r, boxKey) (Generate with that brand box; when
 * absent the panel offers "Use this box", which keeps the box for this product's next photo), offer (auto mode),
 * disabled, style (the button's look, to match Generate), panelTarget (an element under the row's fixed-height
 * button strip — the open panel is drawn there, so the strip never changes height), uploadStyle.
 */
export default function FindBox({ r, api, onGenerate = null, offer = null, disabled = false, style = null, panelTarget = null, kind: kindProp = null, onOpenChange = null }) {
  const [open, setOpen] = useState(false);
  useOpenSignal(open, onOpenChange);
  const [view, setView] = useState(null);     // the brand view from boxFind
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);     // the box id being picked
  const [waiting, setWaiting] = useState(null); // "find" | "generate" while the card waits; null otherwise
  const [timedOut, setTimedOut] = useState(false);
  const [others, setOthers] = useState(false);
  const [used, setUsed] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const live = useRef(true);
  const poll = useRef(null);
  const taps = useRef(0);
  const waitTap = useRef(0);      // the tap the card is waiting for (0: not waiting)
  const deadline = useRef(null);  // ONE deadline per operation, whatever the calls in it take (CodeRabbit, PR #1131)
  useEffect(() => () => { live.current = false; clearTimeout(poll.current); }, []);

  const show = (v) => { if (!live.current || !v) return; setView(v); };
  const stopWaiting = (out) => { clearTimeout(poll.current); clearTimeout(deadline.current); waitTap.current = 0; if (!live.current) return; setWaiting(null); if (out) setTimedOut(true); };
  const startWaiting = (kind, tap, limit) => {
    waitTap.current = tap; setWaiting(kind);
    clearTimeout(deadline.current);
    deadline.current = setTimeout(() => { if (live.current && waitTap.current === tap && taps.current === tap) stopWaiting(true); }, limit);
  };
  useEffect(() => () => clearTimeout(deadline.current), []);
  // Poll until the library answers (state "found") or the search ends — never longer than `limit`.
  const wait = (key, began, limit, kind) => {
    clearTimeout(poll.current);
    const tap = taps.current;
    poll.current = setTimeout(async () => {
      if (!live.current || taps.current !== tap) return;
      const late = Date.now() - began >= limit;
      try {
        const v = await api.boxFind({ action: "status", key, pid: r.pid });
        if (!live.current || taps.current !== tap) return;
        const settled = v.state === "found" || (kind === "find" && v.state !== "finding");
        if (settled || late) { show(kind === "generate" && v.state !== "found" ? { ...v, state: "none" } : v); stopWaiting(late && !settled); return; }
        show(kind === "generate" ? { ...v, state: "generating" } : v);
      } catch (e) {
        if (!live.current || taps.current !== tap) return;   // a stale failure never touches a newer search
        if (late) { stopWaiting(true); setError(errText(e)); return; }
      }
      if (!live.current || taps.current !== tap || waitTap.current !== tap) return;
      wait(key, began, limit, kind);
    }, FIND_POLL_MS);
  };
  const find = async (again = false) => {
    clearTimeout(poll.current);
    setOpen(true); setError(null); setTimedOut(false); setUsed(false); setDrawn(false);
    const began = Date.now();
    const tap = ++taps.current;
    // The whole operation — the first call and every status call — is held to FIND_WAIT_MS.
    startWaiting("find", tap, FIND_WAIT_MS);
    try {
      const v = await api.boxFind({ action: "find", pid: r.pid, ...(again ? { again: true } : {}) });
      if (!live.current || taps.current !== tap) return;
      show(v);
      if (waitTap.current !== tap) return; // the deadline passed while the first answer was on its way
      if (v.state === "finding") wait(v.key, began, FIND_WAIT_MS, "find"); else stopWaiting(false);
    } catch (e) { if (live.current && taps.current === tap) { setError(errText(e)); stopWaiting(false); } }
  };
  const generateBox = async () => {
    clearTimeout(poll.current);
    const tap = ++taps.current;
    setError(null); setTimedOut(false); setDrawn(false);
    const began = Date.now();
    startWaiting("generate", tap, GEN_WAIT_MS);
    try {
      const v = await api.boxFind({ action: "generate", pid: r.pid });
      if (!live.current || taps.current !== tap || waitTap.current !== tap) return;
      show(v);
      wait(v.key, began, GEN_WAIT_MS, "generate");
    } catch (e) { if (live.current && taps.current === tap) { setError(errText(e)); stopWaiting(false); } }
  };
  const generateWith = async () => {
    if (!view || busy) return;
    setBusy("found"); setError(null);
    try {
      if (onGenerate) { setOpen(false); onGenerate(r, view.key); }
      else { const u = await api.boxFind({ action: "use", pid: r.pid }); if (live.current) { if (u && u.drawn) setDrawn(true); else setUsed(true); } }
    } catch (e) { if (live.current) setError(errText(e)); }
    finally { if (live.current) setBusy(null); }
  };
  const pick = async (c) => {
    if (!view || busy) return;
    setBusy(c.id); setError(null);
    try {
      // With the product: the box picked is THIS product's box from now on (and the brand's).
      const v = await api.boxFind({ action: "choose", key: view.key, id: c.id, pid: r.pid });
      show(v);
      if (onGenerate) { setOpen(false); onGenerate(r, v.key); }
      else if (live.current) setUsed(true);
    } catch (e) { if (live.current) setError(errText(e)); }
    finally { if (live.current) setBusy(null); }
  };

  const box = view && view.state === "found" ? view.box : null;
  const choices = (view && view.choices) || [];
  const showChoices = choices.length > 0 && (!box || others);
  const nothing = !waiting && !box && !showChoices && (timedOut || (view && ["failed", "none", "ready"].includes(view.state)) || !!error);
  const brand = view ? view.brand : null;
  const kind = kindProp || (view && view.boxKind) || boxKindOf(r) || "shoe";
  return (
    <>
      {offer && !open && onGenerate && (
        <button type="button" data-testid={`autobox-${r.pid}`} disabled={disabled} onClick={() => onGenerate(r, offer.key)}
          style={{ ...chip, background: "rgba(255,190,80,.16)", color: AMBER, display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 8px 2px 2px" }}>
          {offer.thumb && <img src={offer.thumb} alt="" width={24} height={24} style={{ width: 24, height: 24, objectFit: "contain", background: "var(--sky-img-bg, #fff)", borderRadius: 5 }} />}
          Generate with the {offer.brand} box
        </button>
      )}
      <button type="button" data-testid={`findbox-${r.pid}`} disabled={disabled} onClick={(e) => { if (e && e.stopPropagation) e.stopPropagation(); if (open) { taps.current += 1; setOpen(false); stopWaiting(false); } else find(false); }}
        style={style || small}>{open ? "Close box" : "Find box"}</button>
      {open && ((p) => (panelTarget ? createPortal(p, panelTarget) : p))(
        <div data-testid={`findbox-panel-${r.pid}`} onClick={(e) => { if (e && e.stopPropagation) e.stopPropagation(); }} style={{ flexBasis: "100%", marginTop: 4, padding: 8, borderRadius: 10, background: "rgba(255,255,255,.05)" }}>
          <div style={{ color: "#dfe7ff", fontSize: 12, marginBottom: 6 }}>
            {brand ? <><b>{brand}</b> {kindWord(kind)}{view.known === false ? " (brand taken from the first word of the name)" : ""}</> : "Box"}
            {waiting === "find" && <span role="status" style={{ color: BLUE_L }}> · finding box…</span>}
            {waiting === "generate" && <span role="status" style={{ color: BLUE_L }}> · drawing the box…</span>}
            {box && !waiting && <span style={{ color: GRAY }}> · {FROM_TEXT[box.from] || "from the library"}{box.kind && box.kind !== "photo" ? ` (${KIND_TEXT[box.kind] || box.kind})` : ""}</span>}
          </div>
          {box && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <img data-testid={`findbox-found-${r.pid}`} src={box.thumb} alt={`${brand} box`} style={{ width: 88, height: 88, objectFit: "contain", background: "var(--sky-img-bg, #fff)", borderRadius: 10 }} />
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button type="button" data-testid={`findbox-use-${r.pid}`} disabled={!!busy || disabled} onClick={generateWith} style={{ ...chip, background: BLUE_L, color: "#000" }}>
                  {onGenerate ? "Generate with this box" : used ? "Box kept ✓" : "Use this box"}
                </button>
                {choices.length > 0 && <button type="button" data-testid={`findbox-others-${r.pid}`} onClick={() => setOthers((x) => !x)} style={small}>{others ? "Hide other boxes" : "Other boxes"}</button>}
              </div>
            </div>
          )}
          {used && <div role="status" style={{ color: GREEN, fontSize: 12, marginTop: 4 }}>{kind === "shoe" ? "Kept: this product's next photo is made with this box." : `Kept as this product's ${kindWord(kind)} photo.`}</div>}
          {drawn && <div role="alert" data-testid={`findbox-drawn-${r.pid}`} style={{ color: AMBER, fontSize: 12, marginTop: 4 }}>{kind === "shoe"
            ? <>This is a drawn box (no photo of the {brand} box was found yet), so it is not kept for this product. Upload box with a photo of the real box, or use Generate with this box on the New Arrivals card.</>
            : <>This is a drawn {kindWord(kind)} (no photo of the {brand} {kindWord(kind)} was found yet), so it is not kept for this product. Upload box with a photo of the real one.</>}</div>}
          {showChoices && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: box ? 8 : 0 }}>
              {choices.map((c) => (
                <button key={c.id} type="button" data-testid={`box-${r.pid}-${c.id}`} disabled={!!busy || disabled} onClick={() => pick(c)} title={c.title || c.sourceUrl || ""}
                  style={{ position: "relative", width: 76, height: 76, padding: 0, borderRadius: 10, overflow: "hidden", background: "var(--sky-img-bg, #fff)", cursor: "pointer", border: c.chosen ? `3px solid ${BLUE_L}` : "1px solid rgba(255,255,255,.2)", opacity: busy && busy !== c.id ? 0.5 : 1 }}>
                  <img src={c.thumb} alt={`${brand} box`} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                  {c.chosen && <span style={{ position: "absolute", top: 2, left: 2, background: BLUE_L, color: "#000", borderRadius: 4, fontSize: 9, fontWeight: 800, padding: "0 3px" }}>last used</span>}
                  {busy === c.id && <span style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.55)", color: "#fff", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>…</span>}
                </button>
              ))}
            </div>
          )}
          {nothing && (
            <div role="alert" data-testid={`findbox-none-${r.pid}`} style={{ color: RED, fontSize: 12, marginTop: 2 }}>
              No box found{timedOut ? " yet — the search goes on in the background; tap Find box again later" : view && view.state === "failed" && view.why ? `: ${view.why}` : ""}.
            </div>
          )}
          {error && <div role="alert" style={{ color: RED, fontSize: 12, marginTop: 4 }}>{error}</div>}
          {!waiting && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
              <button type="button" data-testid={`findbox-generate-${r.pid}`} disabled={disabled} onClick={generateBox} style={small}>Generate box</button>
              <UploadBox pid={r.pid} brand={brand} kind={kind} api={api} onDone={(v) => { show(v); setTimedOut(false); setError(null); }} />
              <button type="button" data-testid={`findbox-again-${r.pid}`} onClick={() => find(true)} style={{ background: "none", border: "none", color: GRAY, fontSize: 11, textDecoration: "underline", padding: 0, cursor: "pointer" }}>Search again</button>
            </div>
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
