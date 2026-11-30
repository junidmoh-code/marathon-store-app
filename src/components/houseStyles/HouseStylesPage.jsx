// ─── HOUSE STYLES (Junid, 30 Nov 2026) ───────────────────────────────────────
// Two houses, Marathon and Concrete, each with its own reference photos per category group: Clothing now; Bags,
// Caps, Accessories and Footwear are empty slots for later. Each slot: upload photos from the phone, view, delete,
// and a short scene note. Concrete › Clothing also shows the two fixed plates (PLATE-SINGLE, PLATE-SET) with
// "Make plate from this photo" on each reference and "Remake plate".
// Route: #house-styles (owners only). Everything goes through the houseStyles / concretePlates callables.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import ConcretePlates, { fileToJpegBase64 } from "../concrete/ConcretePlates";

export const HOUSE_LABEL = Object.freeze({ marathon: "Marathon", concrete: "Concrete" });
export const GROUP_LABEL = Object.freeze({ clothing: "Clothing", bags: "Bags", caps: "Caps", accessories: "Accessories", footwear: "Footwear" });
export const HOUSE_SHOPS = Object.freeze({ marathon: "Marathon PE, Trophy · Hub 1, Hub 2", concrete: "Concrete, Pine · Hub 3" });
const LATER = new Set(["bags", "caps", "accessories", "footwear"]);

const callHS = (data) => httpsCallable(functions, "houseStyles", { timeout: 120000 })(data).then((r) => r.data);
const callPlates = (data) => httpsCallable(functions, "concretePlates", { timeout: 540000 })(data).then((r) => r.data);

const BG = "#0B0D12";
const box = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 14, padding: 12 };
const btn = (primary) => ({ background: primary ? "#E5E5E5" : "rgba(255,255,255,.06)", color: primary ? "#000" : "rgba(255,255,255,.85)", border: "1px solid " + (primary ? "#E5E5E5" : "rgba(255,255,255,.14)"), borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });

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
  const plateSlot = house === "concrete" && group === "clothing";
  return (
    <div style={box} data-testid={`slot-${house}-${group}`}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <b style={{ fontSize: 14 }}>{GROUP_LABEL[group]}</b>
        <span style={{ fontSize: 11.5, color: "rgba(255,255,255,.5)" }}>{slot.refs.length} photo{slot.refs.length === 1 ? "" : "s"}{LATER.has(group) && !slot.refs.length ? " · for later" : ""}</span>
        <button style={{ ...btn(!slot.refs.length && !LATER.has(group)), marginLeft: "auto" }} disabled={busy} data-testid={`upload-${house}-${group}`} onClick={() => fileRef.current?.click()}>Upload photos</button>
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
          placeholder={plateSlot ? "e.g. concrete wall, black stand, wooden hangers, soft daylight from the left" : "a short description of the scene"}
          style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, background: "rgba(255,255,255,.05)", color: "#fff", border: "1px solid rgba(255,255,255,.14)", borderRadius: 8, padding: 8, fontSize: 13, fontFamily: "inherit" }} />
      </label>
      {view && (
        <div role="dialog" onClick={() => setView(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 60, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 12, gap: 10 }}>
          <img src={view.url} alt="" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "100%", maxHeight: "72vh", borderRadius: 10 }} />
          <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {plateSlot && <button style={btn(true)} disabled={busy} data-testid="make-plate-single" onClick={() => { const r = view; setView(null); onMakePlate("single", r); }}>Make PLATE-SINGLE from this</button>}
            {plateSlot && <button style={btn(true)} disabled={busy} data-testid="make-plate-set" onClick={() => { const r = view; setView(null); onMakePlate("set", r); }}>Make PLATE-SET from this</button>}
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
  const [house, setHouse] = useState(() => (typeof window !== "undefined" && /concrete/.test(window.location.hash) ? "concrete" : "marathon"));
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
    setPlateMsg(`Making ${which === "set" ? "PLATE-SET" : "PLATE-SINGLE"} — about a minute. It waits below for your approval.`);
    try { await callPlates({ action: "make", which, refPath: ref.path }); setPlateMsg("The new plate is ready — check it below, then Approve plate."); }
    catch (e) { setPlateMsg(String(e?.message || e)); }
    setBusy(false); setPlateKey((k) => k + 1);
  };
  const groups = data?.groups || ["clothing", "bags", "caps", "accessories", "footwear"];
  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: "Inter, system-ui, sans-serif", padding: "14px 14px calc(40px + env(safe-area-inset-bottom))" }}>
      <div style={{ maxWidth: 680, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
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
        <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>
          {house === "marathon"
            ? "Marathon's house style is exactly as it is now — the photos here are kept for reference and do not change how Marathon photos are made."
            : "Concrete never generates a background: every Concrete photo is a fixed plate made from these Clothing photos, and only the garment changes. Upload the pink pants photo and the black tracksuit photo, open each, and make its plate."}
        </div>
        {error && <div style={{ color: "#F87171", fontSize: 13 }}>{error} <button style={btn(false)} onClick={load}>Retry</button></div>}
        {!data && !error && <div style={{ color: "rgba(255,255,255,.5)" }}>Loading…</div>}
        {data && groups.map((g) => (
          <React.Fragment key={`${house}-${g}`}>
            <Slot house={house} group={g} slot={data.styles[house][g]} busy={busy} setBusy={setBusy} onChanged={load} onMakePlate={(which, ref) => setConfirm({ which, ref })} />
            {house === "concrete" && g === "clothing" && (
              <div style={box} data-testid="house-plates">
                {plateMsg && <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.85)", marginBottom: 8 }}>{plateMsg}</div>}
                <ConcretePlates reloadKey={plateKey} />
              </div>
            )}
          </React.Fragment>
        ))}
      </div>
      {confirm && (
        <div role="dialog" onClick={() => setConfirm(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#141414", border: "1px solid rgba(255,255,255,.15)", borderRadius: 16, padding: 20, maxWidth: 380, width: "100%" }}>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>Make {confirm.which === "set" ? "PLATE-SET" : "PLATE-SINGLE"} from this photo?</div>
            <img src={confirm.ref.url} alt="" style={{ width: 120, borderRadius: 8, display: "block", marginBottom: 10 }} />
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.7)", marginBottom: 14 }}>
              One Gemini call (about R4) removes the garment and keeps the stand and {confirm.which === "set" ? "both hangers" : "the hanger"}. The new plate waits for your approval; nothing uses it until you approve it.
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
