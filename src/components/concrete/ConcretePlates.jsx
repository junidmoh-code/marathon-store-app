// ─── CONCRETE PLATES — the fixed backgrounds (Junid, 30 Nov 2026) ────────────
// PLATE-SINGLE (the single post with one wooden hanger, from the pink pants photo), PLATE-SET (the T-bar with two
// wooden hangers, from the black tracksuit photo) and PLATE-BAG (the raw concrete cube plinth in front of the grey
// concrete wall, from the bag on the plinth photo — caps, beanies and other accessories stand on it too until they
// have their own). Each is made ONCE from Junid's reference photo by one Gemini call that removes the product and
// keeps the stand / hangers / plinth; it waits here until he approves it. Only the approved plate is used.
//
// UPLOAD = INTENT: the upload button of a plate stores the photo on House Styles, makes the plate and then ONE test
// photo on the new (draft) plate for a sample product — no extra tap. The plate and its test photo show side by side
// with Approve plate / Remake; approving stays Junid's tap. Everything goes through the houseStyles / concretePlates
// callables (no database rule needed).
import React, { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { resetPlateStatus } from "../../utils/concretePlateStatus";
/*@engine*/
import {
  PLATE_COST, zar, PLATE_UPLOAD, useConcretePlatesEngine,
} from "./ConcretePlates.engine.jsx";
export {
  PLATE_UPLOAD, PLATE_ORDER, makeAndTest, fileToJpegBase64,
} from "./ConcretePlates.engine.jsx";
/*@engine end*/
/*@lifted core1: call, callHS (ConcretePlates.engine.jsx)*/
const box = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 14, padding: 12 };
const btn = (primary) => ({ background: primary ? "#E5E5E5" : "rgba(255,255,255,.06)", color: primary ? "#000" : "rgba(255,255,255,.8)", border: "1px solid " + (primary ? "#E5E5E5" : "rgba(255,255,255,.14)"), borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
/*@lifted core2: PLATE_COST, zar, PLATE_UPLOAD, PLATE_ORDER, makeAndTest, fileToJpegBase64 (ConcretePlates.engine.jsx)*/

/** The plate with where products go drawn over it (dashed — on screen only, never in a photo). */
function PlateImage({ plate, which }) {
  const boxes = which === "set" ? (plate.spec?.items || []) : plate.spec?.box ? [plate.spec.box] : [];
  const tag = (i) => (which === "set" ? (i === 0 ? "top" : "bottom") : which === "bag" ? "product (stands on the bottom line)" : "garment");
  return (
    <div style={{ position: "relative", borderRadius: 8, overflow: "hidden", background: "#111" }}>
      <img src={plate.url} alt="" loading="lazy" style={{ width: "100%", display: "block" }} />
      {boxes.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${(b.right - b.left) * 100}%`, height: `${(b.bottom - b.top) * 100}%`, border: "2px dashed rgba(74,255,160,.9)", ...(which === "bag" ? { borderBottom: "3px solid #4AFFA0" } : {}), boxSizing: "border-box" }}>
          <span style={{ position: "absolute", top: -1, left: 2, fontSize: 10, fontWeight: 800, color: "#4AFFA0", textShadow: "0 0 3px #000" }}>{tag(i)}</span>
        </div>
      ))}
    </div>
  );
}

const empty = (text) => (
  <div style={{ aspectRatio: "3/4", borderRadius: 8, background: "rgba(255,255,255,.04)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, color: "rgba(255,255,255,.45)", textAlign: "center", padding: 8 }}>{text}</div>
);

function PlateCard({ which, p, busy, onAct }) {
  const fileRef = useRef(null);
  const [confirm, setConfirm] = useState(false); // Remake
  const hasSource = !!(p.draft?.sourceUrl || p.approved?.sourceUrl);
  const making = !!p.making || busy === which;
  const makingText = p.making?.what === "test" ? "Making the test photo… about a minute" : "Making the plate… about a minute";
  const up = PLATE_UPLOAD[which];
  const t = p.draft?.test || null;
  const stands = which === "bag";
  return (
    <div style={box} data-testid={`plate-${which}`}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: 13 }}>{p.label}</b>
        <span style={{ fontSize: 11.5, color: "rgba(255,255,255,.55)" }}>{p.what} · from {p.from}</span>
      </div>
      {up && (
        <>
          <button style={{ ...btn(!p.approved && !p.draft), width: "100%", marginTop: 8, padding: "12px", fontSize: 14 }} disabled={!!busy || making} data-testid={`upload-plate-${which}`} onClick={() => fileRef.current?.click()}>
            {`Upload: ${up.label}`}
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onAct({ action: "upload", which, file: f }); }} />
          <div style={{ fontSize: 11, color: "rgba(255,255,255,.5)", marginTop: 4 }}>
            Uploading makes the plate and one test photo on it straight away (two Gemini calls, about R8). Nothing uses it until you approve it.
          </div>
        </>
      )}
      {p.draft ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
            <figure style={{ margin: 0 }}>
              <PlateImage plate={p.draft} which={which} />
              <figcaption style={{ fontSize: 11, color: "#FBBF24", marginTop: 3 }}>New plate — awaiting your approval{p.draft.costZar ? ` · ${zar(p.draft.costZar)}` : ""}</figcaption>
            </figure>
            <figure style={{ margin: 0 }} data-testid={`plate-test-${which}`}>
              {t && t.url ? <img src={t.url} alt="" loading="lazy" style={{ width: "100%", display: "block", borderRadius: 8 }} />
                : empty(making ? makingText : t && t.error ? `The test photo failed — ${t.error}` : "No test photo yet")}
              <figcaption style={{ fontSize: 11, color: "rgba(255,255,255,.6)", marginTop: 3 }}>
                {t ? `Test: ${t.name || t.pid}${t.costZar ? ` · ${zar(t.costZar)}` : ""}` : "Test photo"}
              </figcaption>
            </figure>
          </div>
          <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.6)", marginTop: 6 }}>
            {which === "set" ? "The dashed boxes show where the top and the bottom will hang" : stands ? "The dashed box shows where the product stands (its solid bottom line is the plinth top)" : "The dashed box shows where the garment will hang"} —{" "}
            {p.draft.specSource === "measured" ? `measured from where the ${stands ? "bag stood" : "garment hung"} in your photo.` : "the default place (your photo could not be measured): check it."}
            {" "}Check the {stands ? "plinth and wall are" : `stand and ${which === "set" ? "both hangers are" : "the hanger is"}`} exactly as in your photo and nothing of the {stands ? "bag" : "garment"} is left.
            {p.approved ? " The approved plate stays in use until you approve this one." : ""}
          </div>
        </>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
          <figure style={{ margin: 0 }}>
            {p.approved ? <PlateImage plate={p.approved} which={which} /> : empty(`No plate approved yet — Concrete photos ${stands ? "of bags, caps and accessories" : "of this kind"} are refused until one is.`)}
            <figcaption style={{ fontSize: 11, color: p.approved ? "#4ADE80" : "rgba(255,255,255,.5)", marginTop: 3 }}>{p.approved ? "Approved — in use" : "Approved"}</figcaption>
          </figure>
          <figure style={{ margin: 0 }}>
            {p.approved?.test?.url ? <img src={p.approved.test.url} alt="" loading="lazy" style={{ width: "100%", display: "block", borderRadius: 8 }} /> : empty(making ? makingText : "No new plate waiting")}
            <figcaption style={{ fontSize: 11, color: "rgba(255,255,255,.5)", marginTop: 3 }}>{p.approved?.test?.url ? `Its test: ${p.approved.test.name || p.approved.test.pid}` : "New plate"}</figcaption>
          </figure>
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        {p.draft && <button style={btn(true)} disabled={!!busy || making} data-testid={`approve-${which}`} onClick={() => onAct({ action: "approve", which, version: p.draft.version })}>Approve plate</button>}
        {hasSource && <button style={btn(false)} disabled={!!busy || making} data-testid={`remake-${which}`} onClick={() => setConfirm(true)}>Remake</button>}
        {p.draft && (!t || !t.url) && <button style={btn(false)} disabled={!!busy || making} data-testid={`test-${which}`} onClick={() => onAct({ action: "test", which, version: p.draft.version })}>Make test photo (about R4)</button>}
        {p.draft && <button style={btn(false)} disabled={!!busy || making} onClick={() => onAct({ action: "discard", which, version: p.draft.version })}>Discard</button>}
      </div>
      {confirm && (
        <div role="dialog" onClick={() => setConfirm(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#141414", border: "1px solid rgba(255,255,255,.15)", borderRadius: 16, padding: 20, maxWidth: 380, width: "100%" }}>
            <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>Remake {p.label}?</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.7)", marginBottom: 14 }}>
              Gemini makes the plate again from the same photo — {PLATE_COST} — and then one test photo on it (one more call, about R4). The new plate waits here for your approval; {p.approved ? "the approved plate stays in use until then." : "nothing uses it until you approve it."}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button style={btn(false)} onClick={() => setConfirm(false)}>Cancel</button>
              <button style={btn(true)} onClick={() => { setConfirm(false); onAct({ action: "make", which }); }}>Remake</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConcretePlates({ reloadKey = 0, only = null, onRefsChanged = null }) {/*@lifted useConcretePlatesEngine (ConcretePlates.engine.jsx)*/
  const {
    plates, busy, msg, act, keys,
  } = useConcretePlatesEngine({ reloadKey, only, onRefsChanged });/*@back*/
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }} data-testid="concrete-plates">
      <div>
        <b style={{ fontSize: 13 }}>Concrete plates — the fixed backgrounds</b>
        <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.55)", marginTop: 2 }}>
          The background is never generated: every Concrete photo is the approved plate, unchanged, with only the product changed —
          clothing hung on its hanger (one-piece items on PLATE-SINGLE; sets on PLATE-SET, the top on the left hanger and the bottom on the right),
          bags, caps, beanies and accessories standing centred on the plinth of PLATE-BAG with a soft shadow. Every Generate asks Marathon or Concrete.
        </div>
      </div>
      {msg && <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.85)" }} data-testid="plates-msg">{msg}</div>}
      {!plates && !msg && <div style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Loading…</div>}
      {keys.map((w) => <PlateCard key={w} which={w} p={plates[w]} busy={busy} onAct={act} />)}
    </div>
  );
}
