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
import { SheetBack } from "../sky/innerBack.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "../../utils/callable.js";
import { functions } from "../../firebase";
import { resetPlateStatus } from "../../utils/concretePlateStatus";

const call = (data) => httpsCallable(functions, "concretePlates", { timeout: 540000 })(data).then((r) => r.data);
const callHS = (data) => httpsCallable(functions, "houseStyles", { timeout: 120000 })(data).then((r) => r.data);
const box = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 14, padding: 12 };
const btn = (primary) => ({ background: primary ? "var(--sky-fill)" : "rgba(255,255,255,.06)", color: primary ? "var(--sky-on-fill)" : "rgba(255,255,255,.8)", border: "1px solid " + (primary ? "var(--sky-fill)" : "rgba(255,255,255,.14)"), borderRadius: 10, padding: "8px 12px", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
const PLATE_COST = "about R4 (one Gemini call)";
const zar = (v) => (Number.isFinite(Number(v)) && v !== null ? `R${Number(v).toFixed(2)}` : null);

/** The upload button of each plate (Junid's words) and the House Styles group its photo is kept in. */
export const PLATE_UPLOAD = Object.freeze({
  single: { label: "Single piece (pink pants on the post)", group: "clothing" },
  set: { label: "Two-piece set (black tracksuit on the T-bar)", group: "clothing" },
  bag: { label: "Bag on the plinth", group: "bags" },
});
export const PLATE_ORDER = Object.freeze(["single", "set", "bag"]);

/**
 * Make a plate, then one test photo on it (the draft). steps: say(text). → { plate, test, testError }.
 * refPath: a House Styles photo; image: base64; neither = Remake from the same photo.
 */
export async function makeAndTest({ which, refPath = null, image = null, say = () => {} }) {
  const label = which === "bag" ? "PLATE-BAG" : which === "set" ? "PLATE-SET" : "PLATE-SINGLE";
  say(`Making ${label} — about a minute (one Gemini call, ${PLATE_COST.replace(/ \(.*/, "")}).`);
  const made = await call({ action: "make", which, ...(refPath ? { refPath } : {}), ...(image ? { image } : {}) });
  resetPlateStatus();
  const version = made?.plate?.draft?.version;
  if (!version) return { plate: made?.plate || null, test: null, testError: "the new plate did not come back — look below" };
  say(`${label} is made. Now one test photo on it for a sample product — about a minute (one more Gemini call).`);
  try {
    const t = await call({ action: "test", which, version });
    const lost = t.ok !== false && t.kept === false ? "the plate changed (approved, remade or discarded) while the test ran, so the test photo was not kept" : null;
    return { plate: t.plate || made.plate, test: t.test || null, testError: t.ok === false ? `${t.error}${t.costZar ? ` (charged ${zar(t.costZar)})` : ""}` : lost };
  } catch (e) {
    return { plate: made.plate, test: null, testError: String(e?.message || e) };
  }
}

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
        <div role="dialog" onClick={() => setConfirm(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}><SheetBack onClose={() => setConfirm(false)} />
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

export default function ConcretePlates({ reloadKey = 0, only = null, onRefsChanged = null }) {
  const [plates, setPlates] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => {
    try { const r = await call({ action: "get" }); setPlates(r.plates); }
    catch (e) { setMsg(`The plates could not be read — ${e?.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load, reloadKey]);
  // While a plate or test is being made (this page reopened mid-make, or another device), look again every 10 s.
  const anyMaking = !!plates && Object.values(plates).some((p) => p && p.making);
  useEffect(() => {
    if (!anyMaking || busy) return undefined;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [anyMaking, busy, load]);
  const act = async ({ action, which, file = null, version = null }) => {
    setBusy(which); setMsg(null);
    try {
      if (action === "upload" || action === "make") {
        let refPath = null;
        if (action === "upload") {
          // The photo is kept on House Styles (Concrete › its group) first; the plate is made from that copy.
          setMsg("Uploading the photo…");
          const added = await callHS({ action: "add", house: "concrete", group: PLATE_UPLOAD[which].group, image: await fileToJpegBase64(file, 3072) });
          refPath = added?.ref?.path || null;
          if (onRefsChanged) onRefsChanged();
          if (!refPath) throw new Error("the photo was not stored — try again");
        }
        const r = await makeAndTest({ which, refPath, say: (t) => { setMsg(t); load(); } });
        setMsg(r.testError ? `The plate is ready, but the test photo failed — ${r.testError}. Check the plate, then Approve plate or Remake.`
          : `The plate and its test photo are ready${r.test?.costZar ? ` (test ${zar(r.test.costZar)})` : ""} — check them, then Approve plate or Remake.`);
      } else if (action === "test") {
        setMsg("Making one test photo on the new plate — about a minute (one Gemini call).");
        const t = await call({ action: "test", which, version });
        setMsg(t.ok === false ? `The test photo failed — ${t.error}${t.costZar ? ` (charged ${zar(t.costZar)})` : ""}.`
          : t.kept === false ? "The plate changed (approved, remade or discarded) while the test ran, so the test photo was not kept."
          : `The test photo is ready${t.test?.costZar ? ` (${zar(t.test.costZar)})` : ""}.`);
      } else {
        await call({ action, which, ...(version ? { version } : {}) });
        setMsg(action === "approve" ? "Approved — every Concrete photo of this kind uses it from now on." : "Discarded.");
      }
    } catch (e) { setMsg(String(e?.message || e)); }
    resetPlateStatus(); // the chooser sees the new state at once
    setBusy(null); load();
  };
  const keys = (only || PLATE_ORDER).filter((w) => plates && plates[w]);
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
