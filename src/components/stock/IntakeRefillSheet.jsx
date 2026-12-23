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
// CLOTHING (Junid 22:22 §2 + 22:29 §4): where the shop is not certain the
// sheet first asks "Which store does this product belong to?" — Marathon or
// Trophy, a second tap to confirm — then the shop's refill and the Concrete
// side's (Pine follows Trophy, Concrete follows Marathon), size by size.
//
// S68 (Junid, 11 Dec 2026): ON THE SPOT. Each Confirm is that size physically
// taken there now — the server MOVES it Central → the step's place at the tap
// (a stock transfer), and never raises a refill request: a new product never
// sits in Source. Clothing has a step 3 when Central has units left over: Hub
// 2 takes them up to its policy, confirmed the same way by whoever carries them.
//
// READS: the newest 60 intake records by key (pids are "p" + server ms, so
// key order is time order) — never the whole node — filtered to this device.
import { useEffect, useMemo, useRef, useState } from "react";
import { ref, onValue, query, orderByKey, limitToLast, update } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions, auth } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { serverNowMs } from "../../utils/serverTime";
import { divisionNeverKeeps } from "./concreteDivision";
/*@engine*/
import {
  HUB_NAME, SHOPS, HUBS, sizesDone, needsBatch, INTAKE_ROOT, noticeWaiting, useIntakeEngine,
} from "./IntakeRefillSheet.engine.jsx";
export {
  INTAKE_ROOT, RESTOCKS_ROOT, noticeWaiting, needsHubChoice, sheetSteps, newestFirst, newestRestocks, putBackKey, putBackNotices, visibleSteps,
  mineAndPending,
} from "./IntakeRefillSheet.engine.jsx";
/*@engine end*/
/*@lifted core1: INTAKE_ROOT, RESTOCKS_ROOT, WATCH, HUB_NAME, SHOPS and 19 more (IntakeRefillSheet.engine.jsx)*/
/** Can this step still be cancelled? Only while no size of it has been taken. */
export const canCancelStep = (st) => st.lines.every((l) => !l.done);
/*@lifted core2: mineAndPending (IntakeRefillSheet.engine.jsx)*/

export default function IntakeRefillSheet() {/*@lifted useIntakeEngine (IntakeRefillSheet.engine.jsx)*/
  const engine_ = useIntakeEngine();
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    busy, err, stuck, armed, askCancel, setAskCancel, uid, pid, rec, steps, askHub, current, choose, chooseHub, confirm, doCancel, leave,
  } = engine_;/*@back*/

  const shell = (children) => (
    <div data-intake-sheet style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 560, height: "80vh", background: "#0d1117", borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: "0 -10px 40px rgba(0,0,0,.6)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", fontWeight: 800 }}>
        <div style={{ position: "relative", height: "32%", minHeight: 150, background: "#fff", flexShrink: 0 }}>
          {rec.photo ? <img src={rec.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : null}
        </div>
        {children}
      </div>
    </div>
  );
  const leaveButton = stuck ? (
    <button onClick={leave} style={{ width: "100%", minHeight: 48, borderRadius: 12, border: "2px solid #ff6b6b", background: "transparent", color: "#ff6b6b", fontSize: 16, fontWeight: 900, marginTop: 6 }}>
      Can't finish — leave it for Junid
    </button>
  ) : null;
  if (noticeWaiting(rec)) {
    const ackNotice = async () => {
      try { await update(ref(database, `${INTAKE_ROOT}/${pid}`), { noticeAck: { at: serverNowMs(), by: uid || null } }); } catch { /* shown again until it saves */ }
    };
    return shell(
      <div data-intake-notice style={{ padding: "16px 18px", flex: 1, overflowY: "auto" }}>
        <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)" }}>{rec.name}</div>
        <div style={{ fontSize: 22, lineHeight: 1.2, marginTop: 6, color: "#ffb020" }}>{rec.notice}</div>
        <div style={{ fontSize: 14, color: "rgba(255,255,255,.7)", marginTop: 10 }}>Nothing to move now. The stock stays at Central.</div>
        <button onClick={ackNotice} style={{ width: "100%", minHeight: 56, borderRadius: 14, border: "none", background: "#3ddc84", color: "#04140a", fontSize: 20, fontWeight: 900, marginTop: 18 }}>OK</button>
      </div>,
    );
  }
  if (rec.status === "ask") {
    return shell(
      <div style={{ padding: "16px 18px", flex: 1, overflowY: "auto" }}>
        <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)" }}>{rec.name}</div>
        <div data-step-title style={{ fontSize: 28, lineHeight: 1.15, marginTop: 4 }}>{rec.flow === "division" ? "Marathon or Trophy?" : "Which store does this product belong to?"}</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,.6)", marginTop: 6 }}>Not sure? Screenshot this and ask Junid, then tap the answer.</div>
        <div style={{ display: "flex", gap: 12, marginTop: 18 }}>
          {SHOPS.map((sh) => {
            const on = armed === sh.id;
            return (
              <button key={sh.id} data-shop={sh.id} disabled={!!busy} onClick={() => choose(sh.id)}
                style={{ flex: 1, minHeight: 120, borderRadius: 18, border: on ? "3px solid #fff" : "2px solid rgba(255,255,255,.15)", background: on ? (sh.id === "trophy" ? "#a855f7" : "#3b82f6") : "rgba(255,255,255,.07)", color: "#fff", fontSize: 24, fontWeight: 900 }}>
                {busy === sh.id ? "…" : on ? `Tap again: ${sh.label}` : sh.label}
                <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.8, marginTop: 6 }}>then {divisionNeverKeeps(sh.sideId, { categoryKey: rec.categoryKey }) ? "Hub 2" : sh.side}</div>
              </button>
            );
          })}
        </div>
        {err ? <div style={{ color: "#ff6b6b", fontSize: 14, margin: "10px 4px" }}>{err}</div> : null}
        {leaveButton}
      </div>,
    );
  }

  if (askHub) {
    return shell(
      <div style={{ padding: "16px 18px", flex: 1, overflowY: "auto" }}>
        <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)" }}>{rec.name}</div>
        <div data-step-title style={{ fontSize: 28, lineHeight: 1.15, marginTop: 4 }}>Hub 1 or Hub 2?</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,.6)", marginTop: 6 }}>Choose the hub for this sneaker. Hub 3 comes after.</div>
        <div style={{ display: "flex", gap: 12, marginTop: 18 }}>
          {HUBS.map((h) => {
            const on = armed === h.id;
            return (
              <button key={h.id} data-hub={h.id} disabled={!!busy} onClick={() => chooseHub(h.id)}
                style={{ flex: 1, minHeight: 120, borderRadius: 18, border: on ? "3px solid #fff" : "2px solid rgba(255,255,255,.15)", background: on ? "#3ddc84" : "rgba(255,255,255,.07)", color: on ? "#04140a" : "#fff", fontSize: 24, fontWeight: 900 }}>
                {busy === h.id ? "…" : on ? `Tap again: ${h.label}` : h.label}
              </button>
            );
          })}
        </div>
        {err ? <div style={{ color: "#ff6b6b", fontSize: 14, margin: "10px 4px" }}>{err}</div> : null}
        {leaveButton}
      </div>,
    );
  }

  const stepNo = steps.indexOf(current) + 1;
  const units = current.lines.reduce((t, l) => t + l.qty, 0);
  const unitWord = rec.kind === "clothing" ? (units === 1 ? "piece" : "pieces") : (units === 1 ? "pair" : "pairs");
  return (
    <div data-intake-sheet style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 560, height: "80vh", background: "#0d1117", borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: "0 -10px 40px rgba(0,0,0,.6)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", fontWeight: 800 }}>
        <div style={{ position: "relative", height: "32%", minHeight: 150, background: "#fff", flexShrink: 0 }}>
          {rec.photo ? <img src={rec.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : null}
          <div style={{ position: "absolute", left: 12, top: 12, background: "#111", color: "#fff", borderRadius: 999, padding: "6px 12px", fontSize: 13 }}>
            Step {stepNo} of {steps.length}
          </div>
          {canCancelStep(current) ? (
            <button data-cancel-x={current.loc} aria-label={`Cancel ${HUB_NAME[current.loc] || current.loc}`} onClick={() => setAskCancel(`${pid}/${current.id}`)}
              style={{ position: "absolute", right: 10, top: 10, width: 40, height: 40, borderRadius: 999, border: "none", background: "rgba(17,17,17,.85)", color: "#fff", fontSize: 22, fontWeight: 900, lineHeight: "40px", padding: 0 }}>×</button>
          ) : null}
          {askCancel === `${pid}/${current.id}` && canCancelStep(current) ? (
            <div data-cancel-confirm style={{ position: "absolute", inset: 0, background: "rgba(13,17,23,.96)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: 12, zIndex: 2 }}>
              <div style={{ color: "#fff", fontSize: 18, fontWeight: 900, textAlign: "center" }}>Are you sure you want to cancel {HUB_NAME[current.loc] || current.loc}?</div>
              <div style={{ display: "flex", gap: 10, width: "100%" }}>
                <button data-cancel-back onClick={() => setAskCancel(null)} style={{ flex: 1, minHeight: 48, borderRadius: 12, border: "2px solid rgba(255,255,255,.3)", background: "transparent", color: "#fff", fontSize: 16, fontWeight: 900 }}>Back</button>
                <button data-cancel-yes onClick={() => doCancel(current)} style={{ flex: 1, minHeight: 48, borderRadius: 12, border: "none", background: "#ff6b6b", color: "#1a0505", fontSize: 16, fontWeight: 900 }}>Yes, cancel {HUB_NAME[current.loc] || current.loc}</button>
              </div>
            </div>
          ) : null}
        </div>
        <div style={{ padding: "14px 18px 6px" }}>
          <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{rec.name}</div>
          <div data-step-title style={{ fontSize: 30, lineHeight: 1.1, marginTop: 4, color: stepNo === 2 ? "#ffb020" : stepNo === 3 ? "#60a5fa" : stepNo === 4 ? "#f472b6" : "#3ddc84" }}>{current.title}</div>
          <div style={{ fontSize: 14, color: "rgba(255,255,255,.7)", marginTop: 6 }}>{rec.reason} · {units} {unitWord} · take each size there now, then confirm it</div>
          {rec.notice ? <div data-intake-notice style={{ fontSize: 14, color: "#ffb020", marginTop: 6 }}>{rec.notice}</div> : null}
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
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)" }}>{ok ? (l.done.cancelled ? "CANCELLED" : "MOVED") : "TAKE NOW"}</div>
                  <div style={{ fontSize: 30 }}>× {sent}</div>
                  {ok && l.done.none ? <div style={{ fontSize: 12, color: "#ffb020" }}>{l.done.none}</div> : null}
                  {/* S68 (CodeRabbit): the server moves what policy and Central allow at the tap.
                      Fewer than shown → say exactly how many go back to Central. */}
                  {ok && !l.done.cancelled && sent < l.qty ? <div data-put-back={l.size} style={{ fontSize: 14, color: "#ff6b6b", fontWeight: 900 }}>Only {sent} moved — put {l.qty - sent} back at Central</div> : null}
                </div>
                {ok ? (
                  <div style={{ fontSize: 22, color: "#3ddc84" }}>✓ Done</div>
                ) : (
                  <button data-confirm={l.size} disabled={!!busy} onClick={() => confirm(l)}
                    style={{ minWidth: 120, minHeight: 56, borderRadius: 14, border: "none", background: busy === l.key ? "#555" : "#3ddc84", color: "#04140a", fontSize: 18, fontWeight: 900 }}>
                    {busy === l.key ? "…" : "Taken ✓"}
                  </button>
                )}
              </div>
            );
          })}
          {err ? <div style={{ color: "#ff6b6b", fontSize: 14, margin: "6px 4px" }}>{err}</div> : null}
          {sizesDone(current) && needsBatch(current) ? (
            <button data-finish onClick={() => confirm(current.lines[0])} disabled={!!busy}
              style={{ width: "100%", minHeight: 56, borderRadius: 14, border: "none", background: "#3ddc84", color: "#04140a", fontSize: 18, fontWeight: 900, marginTop: 6 }}>
              {busy ? "…" : `Finish ${HUB_NAME[current.loc] || current.loc}`}
            </button>
          ) : null}
          {leaveButton}
        </div>
      </div>
    </div>
  );
}
