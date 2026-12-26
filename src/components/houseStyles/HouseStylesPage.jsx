// ─── HOUSE STYLES (Junid, 30 Nov 2026) ───────────────────────────────────────
// Two houses, Marathon and Concrete, each with its own reference photos per category group: Clothing and (Concrete)
// Bags now; Caps, Accessories and Footwear are slots for later. Each slot: upload photos from the phone, view,
// delete, and a short scene note. Concrete › Clothing shows PLATE-SINGLE and PLATE-SET with an upload button each
// ("Single piece (pink pants on the post)", "Two-piece set (black tracksuit on the T-bar)"); Concrete › Bags shows
// PLATE-BAG ("Bag on the plinth"). An upload there makes the plate and one test photo straight away.
// Route: #house-styles (owners only). Everything goes through the houseStyles / concretePlates callables.
import { SheetBack } from "../sky/innerBack.js";
import { useKept } from "../sky/wayBack.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "../../utils/callable.js";
import { functions } from "../../firebase";
import ConcretePlates, { fileToJpegBase64, makeAndTest } from "../concrete/ConcretePlates";

export const HOUSE_LABEL = Object.freeze({ marathon: "Marathon", concrete: "Concrete" });
export const GROUP_LABEL = Object.freeze({ clothing: "Clothing", bags: "Bags", caps: "Caps", accessories: "Accessories", footwear: "Footwear" });
export const HOUSE_SHOPS = Object.freeze({ marathon: "PE, Trophy · Hubs 1, 2", concrete: "Concrete, Pine · Hub 3" });
const LATER = new Set(["bags", "caps", "accessories", "footwear"]);
// The Concrete groups with plates of their own, and those plates (caps and accessories stand on PLATE-BAG for now).
const PLATES_OF = Object.freeze({ clothing: ["single", "set"], bags: ["bag"] });
const PLATE_LABEL = Object.freeze({ single: "PLATE-SINGLE", set: "PLATE-SET", bag: "PLATE-BAG" });
const isLater = (house, group) => LATER.has(group) && !(house === "concrete" && PLATES_OF[group]);

const callHS = (data) => httpsCallable(functions, "houseStyles", { timeout: 120000 })(data).then((r) => r.data);

const BG = "#0B0D12";
const box = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 14, padding: 12 };
const btn = (primary) => ({ background: primary ? "var(--sky-fill)" : "rgba(255,255,255,.06)", color: primary ? "var(--sky-on-fill)" : "rgba(255,255,255,.85)", border: "1px solid " + (primary ? "var(--sky-fill)" : "rgba(255,255,255,.14)"), borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });

function Slot({ house, group, slot, busy, setBusy, onChanged, onMakePlate }) {
  const fileRef = useRef(null);
  const [note, setNote] = useState(slot.note || "");
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState(null);
  useEffect(() => { setNote(slot.note || ""); }, [slot.note]);
  const upload = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) return;
    setBusy(true);
    let ok = 0; const bad = [];
    for (const f of list) {
      setMsg(`Uploading ${ok + bad.length + 1} of ${list.length}…`);
      try { await callHS({ action: "add", house, group, image: await fileToJpegBase64(f, 3072) }); ok++; }
      catch (e) { bad.push(`${f.name}: ${e?.message || e}`); }
    }
    setBusy(false);
    setMsg(bad.length ? bad.join(" · ") : `${ok} photo${ok === 1 ? "" : "s"} added.`);
    onChanged();
  };
  const del = async (r) => {
    setBusy(true);
    try { await callHS({ action: "delete", house, group, id: r.id }); setMsg("Deleted."); setView(null); }
    catch (e) { setMsg(String(e?.message || e)); }
    setBusy(false); onChanged();
  };
  const saveNote = async () => {
    if (note.trim() === (slot.note || "")) return;
    setBusy(true);
    try { await callHS({ action: "note", house, group, note }); setMsg("Scene note saved."); }
    catch (e) { setMsg(String(e?.message || e)); }
    setBusy(false); onChanged();
  };
  const plates = house === "concrete" ? PLATES_OF[group] || [] : [];
  const plateSlot = plates.length > 0;
  return (
    <div className="hs-slot" style={box} data-testid={`slot-${house}-${group}`}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <b style={{ fontSize: 14 }}>{GROUP_LABEL[group]}</b>
        <span style={{ fontSize: 11.5, color: "rgba(255,255,255,.5)" }}>{slot.refs.length} photo{slot.refs.length === 1 ? "" : "s"}{isLater(house, group) && !slot.refs.length ? (house === "concrete" && (group === "caps" || group === "accessories") ? " · uses PLATE-BAG until its own" : " · for later") : ""}</span>
        <button style={{ ...btn(!slot.refs.length && !isLater(house, group) && !plateSlot), marginLeft: "auto" }} disabled={busy} data-testid={`upload-${house}-${group}`} onClick={() => fileRef.current?.click()}>Upload photos</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = e.target.files; if (f && f.length) upload([...f]); e.target.value = ""; }} />
      </div>
      {msg && <div style={{ fontSize: 12, color: "rgba(255,255,255,.75)", marginTop: 6 }}>{msg}</div>}
      {slot.refs.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 6, marginTop: 8 }}>
          {slot.refs.map((r, i) => (
            <button key={r.id} type="button" aria-label={`Open ${GROUP_LABEL[group]} reference ${i + 1}`} onClick={() => setView(r)} style={{ padding: 0, border: 0, background: "#111", borderRadius: 8, overflow: "hidden", aspectRatio: "3/4", cursor: "pointer" }}>
              <img src={r.url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            </button>
          ))}
        </div>
      )}
      <label style={{ display: "block", marginTop: 8, fontSize: 11.5, color: "rgba(255,255,255,.6)" }}>
        Scene note
        <textarea value={note} maxLength={600} rows={2} disabled={busy} onChange={(e) => setNote(e.target.value)} onBlur={saveNote}
          placeholder={group === "clothing" && plateSlot ? "e.g. concrete wall, black stand, wooden hangers, soft daylight from the left" : group === "bags" && plateSlot ? "e.g. raw concrete cube plinth, grey concrete wall, soft even light" : "a short description of the scene"}
          style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, background: "rgba(255,255,255,.05)", color: "#fff", border: "1px solid rgba(255,255,255,.14)", borderRadius: 8, padding: 8, fontSize: 13, fontFamily: "inherit" }} />
      </label>
      {view && (
        <div role="dialog" onClick={() => setView(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.96)", zIndex: 60, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 12, gap: 10 }}><SheetBack onClose={() => setView(null)} />
          <img src={view.url} alt="" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "100%", maxHeight: "72vh", borderRadius: 10 }} />
          <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {plates.map((w) => <button key={w} style={btn(true)} disabled={busy} data-testid={`make-plate-${w}`} onClick={() => { const r = view; setView(null); onMakePlate(w, r); }}>Make {PLATE_LABEL[w]} from this</button>)}
            <button style={{ ...btn(false), color: "#F87171" }} disabled={busy} onClick={() => del(view)}>Delete photo</button>
            <button style={btn(false)} onClick={() => setView(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HouseStylesPage({ onExit }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [house, setHouse] = useKept("HouseStylesPage.house", () => (typeof window !== "undefined" && /concrete/.test(window.location.hash) ? "concrete" : "marathon"));
  const [plateKey, setPlateKey] = useState(0);
  const [plateMsg, setPlateMsg] = useState(null);
  const [confirm, setConfirm] = useState(null); // { which, ref }
  const load = useCallback(async () => {
    try { setData(await callHS({ action: "get" })); setError(null); }
    catch (e) { setError(`House styles could not be read — ${e?.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const makePlate = async ({ which, ref }) => {
    setBusy(true);
    try {
      const r = await makeAndTest({ which, refPath: ref.path, say: (text) => { setPlateMsg({ which, text }); setPlateKey((k) => k + 1); } });
      setPlateMsg({ which, text: r.testError ? `The plate is ready, but the test photo failed — ${r.testError}. Check the plate below.` : "The new plate and its test photo are ready — check them below, then Approve plate or Remake." });
    } catch (e) { setPlateMsg({ which, text: String(e?.message || e) }); }
    setBusy(false); setPlateKey((k) => k + 1);
  };
  const groups = data?.groups || ["clothing", "bags", "caps", "accessories", "footwear"];
  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: "Inter, system-ui, sans-serif", padding: "4px 18px calc(40px + env(safe-area-inset-bottom))" }}>
      <div style={{ maxWidth: 680, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="b2-dup" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button onClick={onExit} style={{ ...btn(false), minHeight: 40 }} aria-label="Back">←</button>
          <div style={{ fontSize: 20, fontWeight: 800, flex: 1 }}>House Styles</div>
        </div>
        <div role="group" aria-label="House" style={{ display: "flex", gap: 6 }}>
          {["marathon", "concrete"].map((h) => (
            <button key={h} type="button" aria-pressed={house === h} data-testid={`house-${h}`} onClick={() => setHouse(h)}
              style={{ ...btn(house === h), flex: 1, padding: "10px 8px", fontSize: 14 }}>
              {HOUSE_LABEL[h]}<span style={{ display: "block", fontSize: 10.5, fontWeight: 600, opacity: 0.7 }}>{HOUSE_SHOPS[h]}</span>
            </button>
          ))}
        </div>
        <div className="sky-small" style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>
          {house === "marathon"
            ? "Marathon's house style is exactly as it is now — the photos here are kept for reference and do not change how Marathon photos are made."
            : "Concrete never generates a background: every Concrete photo is a fixed plate made once from your photo, and only the product changes. Clothing: tap \"Single piece (pink pants on the post)\" and \"Two-piece set (black tracksuit on the T-bar)\". Bags: tap \"Bag on the plinth\" — caps, beanies and other accessories stand on that plinth too until they have their own. Each upload makes the plate and one test photo straight away; approve the plate when it looks right."}
        </div>
        {error && <div style={{ color: "#F87171", fontSize: 13 }}>{error} <button style={btn(false)} onClick={load}>Retry</button></div>}
        {!data && !error && <div style={{ color: "rgba(255,255,255,.5)" }}>Loading…</div>}
        {data && groups.map((g) => (
          <React.Fragment key={`${house}-${g}`}>
            <Slot house={house} group={g} slot={data.styles[house][g]} busy={busy} setBusy={setBusy} onChanged={load} onMakePlate={(which, ref) => setConfirm({ which, ref })} />
            {house === "concrete" && PLATES_OF[g] && (
              <div style={box} data-testid={g === "clothing" ? "house-plates" : `house-plates-${g}`}>
                {plateMsg && PLATES_OF[g].includes(plateMsg.which) && <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.85)", marginBottom: 8 }}>{plateMsg.text}</div>}
                <ConcretePlates reloadKey={plateKey} only={PLATES_OF[g]} onRefsChanged={load} />
              </div>
            )}
          </React.Fragment>
        ))}
      </div>
      {confirm && (
        <div role="dialog" onClick={() => setConfirm(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}><SheetBack onClose={() => setConfirm(null)} />
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#141414", border: "1px solid rgba(255,255,255,.15)", borderRadius: 16, padding: 20, maxWidth: 380, width: "100%" }}>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>Make {PLATE_LABEL[confirm.which]} from this photo?</div>
            <img src={confirm.ref.url} alt="" style={{ width: 120, borderRadius: 8, display: "block", marginBottom: 10 }} />
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.7)", marginBottom: 14 }}>
              One Gemini call (about R4) removes the {confirm.which === "bag" ? "bag and keeps the plinth and the wall" : `garment and keeps the stand and ${confirm.which === "set" ? "both hangers" : "the hanger"}`}, then one test photo is made on it (about R4). The new plate waits for your approval; nothing uses it until you approve it.
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button style={btn(false)} onClick={() => setConfirm(null)}>Cancel</button>
              <button style={btn(true)} data-testid="confirm-make-plate" onClick={() => { const c = confirm; setConfirm(null); makePlate(c); }}>Make plate</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
