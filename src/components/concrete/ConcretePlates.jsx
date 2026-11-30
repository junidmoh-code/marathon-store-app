// ─── CONCRETE PLATES — the two fixed backgrounds (Junid, 30 Nov 2026) ────────
// PLATE-SINGLE (the single post with one wooden hanger, from the pink pants photo) and PLATE-SET (the T-bar with
// two wooden hangers, from the black tracksuit photo). Each is made ONCE from Junid's reference photo by one Gemini
// call that removes the garment and keeps the stand and hangers; it waits here until he approves it. Only the
// approved plate is used — every Concrete photo is that plate with the steamed garment hung on it by code.
// "Remake plate" makes a new one from the same photo (it waits for approval too; the approved one stays in use).
// Everything goes through the concretePlates callable (no database rule needed).
import React, { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { resetPlateStatus } from "../../utils/concretePlateStatus";

const call = (data) => httpsCallable(functions, "concretePlates", { timeout: 540000 })(data).then((r) => r.data);
const box = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 14, padding: 12 };
const btn = (primary) => ({ background: primary ? "#E5E5E5" : "rgba(255,255,255,.06)", color: primary ? "#000" : "rgba(255,255,255,.8)", border: "1px solid " + (primary ? "#E5E5E5" : "rgba(255,255,255,.14)"), borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
const PLATE_COST = "about R4 (one Gemini call)";

/** A photo file → base64 JPEG, longest edge ≤ 3072 (EXIF orientation applied by the browser). */
export async function fileToJpegBase64(file, edge = 3072) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file could not be read as a photo.")); i.src = url; });
    const k = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.92).split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}

/** The plate with where garments will hang drawn over it (dashed — on screen only, never in a photo). */
function PlateImage({ plate, which }) {
  const boxes = which === "set" ? (plate.spec?.items || []) : plate.spec?.box ? [plate.spec.box] : [];
  return (
    <div style={{ position: "relative", borderRadius: 8, overflow: "hidden", background: "#111" }}>
      <img src={plate.url} alt="" loading="lazy" style={{ width: "100%", display: "block" }} />
      {boxes.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${(b.right - b.left) * 100}%`, height: `${(b.bottom - b.top) * 100}%`, border: "2px dashed rgba(74,255,160,.9)", boxSizing: "border-box" }}>
          <span style={{ position: "absolute", top: -1, left: 2, fontSize: 10, fontWeight: 800, color: "#4AFFA0", textShadow: "0 0 3px #000" }}>{which === "set" ? (i === 0 ? "top" : "bottom") : "garment"}</span>
        </div>
      ))}
    </div>
  );
}

function PlateCard({ which, p, busy, onAct }) {
  const fileRef = useRef(null);
  const [confirm, setConfirm] = useState(null); // { file } | { remake: true }
  const hasSource = !!(p.draft?.sourceUrl || p.approved?.sourceUrl);
  const making = !!p.making || busy === which;
  return (
    <div style={box} data-testid={`plate-${which}`}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: 13 }}>{p.label}</b>
        <span style={{ fontSize: 11.5, color: "rgba(255,255,255,.55)" }}>{p.what} · from {p.from}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
        <figure style={{ margin: 0 }}>
          {p.approved ? <PlateImage plate={p.approved} which={which} /> : <div style={{ aspectRatio: "3/4", borderRadius: 8, background: "rgba(255,255,255,.04)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, color: "rgba(255,255,255,.45)", textAlign: "center", padding: 8 }}>No plate approved yet — Concrete photos of this kind are refused until one is.</div>}
          <figcaption style={{ fontSize: 11, color: p.approved ? "#4ADE80" : "rgba(255,255,255,.5)", marginTop: 3 }}>{p.approved ? "Approved — in use" : "Approved"}</figcaption>
        </figure>
        <figure style={{ margin: 0 }}>
          {p.draft ? <PlateImage plate={p.draft} which={which} /> : <div style={{ aspectRatio: "3/4", borderRadius: 8, background: "rgba(255,255,255,.04)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, color: "rgba(255,255,255,.45)", textAlign: "center", padding: 8 }}>{making ? "Making the plate… about a minute" : "No new plate waiting"}</div>}
          <figcaption style={{ fontSize: 11, color: p.draft ? "#FBBF24" : "rgba(255,255,255,.5)", marginTop: 3 }}>
            {p.draft ? `New plate — awaiting your approval${p.draft.costZar ? ` · R${Number(p.draft.costZar).toFixed(2)}` : ""}` : "New plate"}
          </figcaption>
        </figure>
      </div>
      {p.draft && (
        <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.6)", marginTop: 6 }}>
          The dashed {which === "set" ? "boxes show where the top and the bottom" : "box shows where the garment"} will hang —{" "}
          {p.draft.specSource === "measured" ? "measured from where the garment hung in your photo." : "the default place (your photo could not be measured): check it."}
          {" "}Check the stand and {which === "set" ? "both hangers are" : "the hanger is"} exactly as in your photo and nothing of the garment is left.
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        {p.draft && <button style={btn(true)} disabled={!!busy} onClick={() => onAct({ action: "approve", which, version: p.draft.version })}>Approve plate</button>}
        {p.draft && <button style={btn(false)} disabled={!!busy} onClick={() => onAct({ action: "discard", which, version: p.draft.version })}>Discard</button>}
        <button style={btn(!p.approved && !p.draft)} disabled={!!busy || making} onClick={() => fileRef.current?.click()}>{hasSource ? "New reference photo…" : "Add reference photo → make plate"}</button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setConfirm({ file: f }); }} />
        {hasSource && <button style={btn(false)} disabled={!!busy || making} data-testid={`remake-${which}`} onClick={() => setConfirm({ remake: true })}>Remake plate</button>}
      </div>
      {confirm && (
        <div role="dialog" onClick={() => setConfirm(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#141414", border: "1px solid rgba(255,255,255,.15)", borderRadius: 16, padding: 20, maxWidth: 380, width: "100%" }}>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>{confirm.remake ? `Remake ${p.label}?` : `Make ${p.label} from this photo?`}</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.7)", marginBottom: 14 }}>
              Gemini removes the garment and keeps the stand and {which === "set" ? "both hangers" : "the hanger"} — {PLATE_COST}. The new plate waits here for your approval; {p.approved ? "the approved plate stays in use until then." : "nothing uses it until you approve it."}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button style={btn(false)} onClick={() => setConfirm(null)}>Cancel</button>
              <button style={btn(true)} onClick={() => { const c = confirm; setConfirm(null); onAct({ action: "make", which, file: c.file || null }); }}>Make plate</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConcretePlates({ reloadKey = 0 }) {
  const [plates, setPlates] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => {
    try { const r = await call({ action: "get" }); setPlates(r.plates); }
    catch (e) { setMsg(`The plates could not be read — ${e?.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load, reloadKey]);
  // While a plate is being made (this page reopened mid-make, or another device), look again every 10 s until it lands.
  const anyMaking = !!plates && Object.values(plates).some((p) => p && p.making);
  useEffect(() => {
    if (!anyMaking || busy) return undefined;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [anyMaking, busy, load]);
  const act = async ({ action, which, file, version = null }) => {
    setBusy(which); setMsg(action === "make" ? "Making the plate — about a minute. You can leave this page; it waits here for approval." : null);
    try {
      const data = { action, which, ...(version ? { version } : {}) };
      if (file) data.image = await fileToJpegBase64(file);
      await call(data);
      setMsg(action === "approve" ? "Approved — every Concrete photo of this kind uses it from now on." : action === "discard" ? "Discarded." : "The new plate is ready — check it, then Approve plate.");
    } catch (e) { setMsg(String(e?.message || e)); }
    resetPlateStatus(); // the chooser sees the new state at once
    setBusy(null); load();
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-testid="concrete-plates">
      <div>
        <b style={{ fontSize: 13 }}>Concrete plates — the fixed backgrounds</b>
        <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.55)", marginTop: 2 }}>
          The background is never generated: every Concrete photo is the approved plate, unchanged, with the steamed garment hung on its hanger
          (one-piece items on PLATE-SINGLE; sets on PLATE-SET, the top on the left hanger and the bottom on the right). Every Generate asks Marathon or Concrete.
        </div>
      </div>
      {msg && <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.8)" }}>{msg}</div>}
      {!plates && !msg && <div style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Loading…</div>}
      {plates && ["single", "set"].map((w) => plates[w] && <PlateCard key={w} which={w} p={plates[w]} busy={busy} onAct={act} />)}
    </div>
  );
}
