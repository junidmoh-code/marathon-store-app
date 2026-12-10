// ─── S66 AUTO-SOLVE AT INTAKE — THE REFILL POP-UP (Junid, 10 Dec 2026) ───────
// When this device saves a new sneaker that the server auto-solved
// (functions/lib/intake-autosolve.cjs), this sheet covers 80% of the screen
// and stays until the product is done:
//   Step 1  "Hub 1 refill required" (or Hub 2) — confirm one size at a time.
//   Step 2  "Hub 3 refill required" — size by size again.
// Each Confirm raises that ONE size through intakeAutoSolveConfirm, which
// re-checks it against policy and what Central has free at that moment. Sizes
// with nothing to send are never listed. There is no close button: the sheet
// leaves on its own once the last size is confirmed. Only if the server
// refuses outright (no access, product gone) does a "Leave it for Junid"
// appear, so a phone can never be locked behind a sheet it cannot finish.
//
// READS: the newest 20 intake records by key (pids are "p" + server ms, so
// key order is time order) — never the whole node — filtered to this device.
import { useEffect, useMemo, useState } from "react";
import { ref, onValue, query, orderByKey, limitToLast, update } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions, auth } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { serverNowMs } from "../../utils/serverTime";

export const INTAKE_ROOT = "settings/autosolve/intake";
const WATCH = 20;
const HUB_NAME = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" };
const rank = (s) => { const n = Number.parseFloat(String(s).replace("_", ".")); return Number.isFinite(n) ? n : 999; };

/** The steps still to show for a record: [{ id, loc, title, lines: [{key,size,qty,done}] }], empty steps dropped. */
export function sheetSteps(rec) {
  const out = [];
  for (const id of ["s1", "s2"]) {
    const st = rec?.steps?.[id];
    if (!st) continue;
    const lines = Object.entries(st.lines || {})
      .map(([key, l]) => ({ key, size: l.size, qty: Number(l.qty) || 0, done: rec?.done?.[st.loc]?.[key] || null }))
      .filter((l) => l.qty > 0)
      .sort((a, b) => rank(a.size) - rank(b.size));
    if (lines.length) out.push({ id, loc: st.loc, title: st.title || `${HUB_NAME[st.loc] || st.loc} refill required`, lines });
  }
  return out;
}
const stepDone = (st) => st.lines.every((l) => l.done && !l.done.claiming);
/** Is this record this device's, and still waiting? */
export function mineAndPending(rec, { deviceId, uid }) {
  if (!rec || rec.kind !== "sneaker" || rec.status !== "pending" || rec.left) return false;
  if (rec.by?.deviceId) return !!deviceId && rec.by.deviceId === deviceId;
  return !!uid && rec.by?.uid === uid;
}

export default function IntakeRefillSheet() {
  const [recs, setRecs] = useState({});
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [stuck, setStuck] = useState(false);
  const [uid, setUid] = useState(auth.currentUser?.uid || null);
  useEffect(() => auth.onAuthStateChanged((u) => setUid(u?.uid || null)), []);
  useEffect(() => {
    if (!uid) return undefined;
    return onValue(query(ref(database, INTAKE_ROOT), orderByKey(), limitToLast(WATCH)),
      (snap) => setRecs(snap.val() || {}), () => setRecs({}));
  }, [uid]);
  const deviceId = useMemo(() => deviceStamp().deviceId, []);
  const pending = useMemo(() => Object.entries(recs)
    .filter(([, r]) => mineAndPending(r, { deviceId, uid }))
    .sort(([a], [b]) => (a < b ? -1 : 1)), [recs, deviceId, uid]);
  if (!pending.length) return null;
  const [pid, rec] = pending[0];
  const steps = sheetSteps(rec);
  const current = steps.find((st) => !stepDone(st)) || null;
  if (!current) return null;   // the server closes the record a moment later

  const confirm = async (line) => {
    if (busy) return;
    setBusy(line.key); setErr(null);
    try {
      await httpsCallable(functions, "intakeAutoSolveConfirm", { timeout: 30000 })({ pid, step: current.id, key: line.key });
    } catch (e) {
      const code = String(e?.code || "");
      setErr(e?.message || "Couldn't confirm — tap again.");
      if (/permission-denied|failed-precondition|not-found/.test(code)) setStuck(true);
    }
    setBusy(null);
  };
  const leave = async () => {
    try { await update(ref(database, `${INTAKE_ROOT}/${pid}`), { left: { at: serverNowMs(), by: uid || null } }); } catch { /* stays up; retry */ }
    setStuck(false); setErr(null);
  };

  const stepNo = steps.indexOf(current) + 1;
  const units = current.lines.reduce((t, l) => t + l.qty, 0);
  return (
    <div data-intake-sheet style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 560, height: "80vh", background: "#0d1117", borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: "0 -10px 40px rgba(0,0,0,.6)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", fontWeight: 800 }}>
        <div style={{ position: "relative", height: "32%", minHeight: 150, background: "#fff", flexShrink: 0 }}>
          {rec.photo ? <img src={rec.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : null}
          <div style={{ position: "absolute", left: 12, top: 12, background: "#111", color: "#fff", borderRadius: 999, padding: "6px 12px", fontSize: 13 }}>
            Step {stepNo} of {steps.length}
          </div>
        </div>
        <div style={{ padding: "14px 18px 6px" }}>
          <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{rec.name}</div>
          <div data-step-title style={{ fontSize: 30, lineHeight: 1.1, marginTop: 4, color: current.loc === "hub3" ? "#ffb020" : "#3ddc84" }}>{current.title}</div>
          <div style={{ fontSize: 14, color: "rgba(255,255,255,.7)", marginTop: 6 }}>{rec.reason} · {units} pair{units === 1 ? "" : "s"} · confirm each size</div>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "6px 14px 14px" }}>
          {current.lines.map((l) => {
            const ok = l.done && !l.done.claiming;
            const sent = ok ? Number(l.done.qty) || 0 : l.qty;
            return (
              <div key={l.key} data-size-row={l.size} style={{ display: "flex", alignItems: "center", gap: 12, background: ok ? "rgba(61,220,132,.14)" : "rgba(255,255,255,.07)", border: `2px solid ${ok ? "#3ddc84" : "rgba(255,255,255,.12)"}`, borderRadius: 16, padding: "12px 14px", marginBottom: 10 }}>
                <div style={{ minWidth: 70 }}>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>SIZE</div>
                  <div style={{ fontSize: 30 }}>{l.size}</div>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>REQUEST</div>
                  <div style={{ fontSize: 30 }}>× {sent}</div>
                  {ok && l.done.none ? <div style={{ fontSize: 12, color: "#ffb020" }}>{l.done.none}</div> : null}
                </div>
                {ok ? (
                  <div style={{ fontSize: 22, color: "#3ddc84" }}>✓ Done</div>
                ) : (
                  <button data-confirm={l.size} disabled={!!busy} onClick={() => confirm(l)}
                    style={{ minWidth: 120, minHeight: 56, borderRadius: 14, border: "none", background: busy === l.key ? "#555" : "#3ddc84", color: "#04140a", fontSize: 18, fontWeight: 900 }}>
                    {busy === l.key ? "…" : "Confirm"}
                  </button>
                )}
              </div>
            );
          })}
          {err ? <div style={{ color: "#ff6b6b", fontSize: 14, margin: "6px 4px" }}>{err}</div> : null}
          {stuck ? (
            <button onClick={leave} style={{ width: "100%", minHeight: 48, borderRadius: 12, border: "2px solid #ff6b6b", background: "transparent", color: "#ff6b6b", fontSize: 16, fontWeight: 900, marginTop: 6 }}>
              Can't finish — leave it for Junid
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
