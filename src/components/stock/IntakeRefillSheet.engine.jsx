// ─── ENGINE of IntakeRefillSheet.jsx ───
// Moved out of IntakeRefillSheet.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useIntakeEngine: the intake pop-up: its records, taps and answers
// makeAckNotice: OK on "Nothing to move": the notice is marked as seen
import { useEffect, useMemo, useRef, useState } from "react";
import { ref, onValue, query, orderByKey, limitToLast, update } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions, auth } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { serverNowMs } from "../../utils/serverTime";

/*@lift core1*/

export const INTAKE_ROOT = "settings/autosolve/intake";
export const RESTOCKS_ROOT = "settings/autosolve/intakeRestocks";
const WATCH = 60;
const HUB_NAME = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", "marathon-pe": "Marathon PE", trophy: "Trophy", concrete: "Concrete", "marathon-pine": "Pine" };
const SHOPS = [{ id: "marathon-pe", label: "Marathon", side: "Concrete", sideId: "concrete" }, { id: "trophy", label: "Trophy", side: "Pine", sideId: "marathon-pine" }];
// S66 (Junid 15 Dec 12:42): a shop with no number for the category says so on
// the record (rec.notice). When nothing at all could be planned the record is
// "nothing" — it stays on screen until staff tap OK, so it never fails silently.
export const noticeWaiting = (rec) => !!rec && rec.kind === "clothing" && rec.status === "nothing" && !!rec.notice && !rec.noticeAck;
const STEP_IDS = ["s1", "s2", "s3", "s4"];
// S70 (Junid, 11 Dec 2026): every save asks "Marathon or Trophy?" first; a
// sneaker then asks Hub 1 or Hub 2 after its shop steps, and Hub 3 follows.
const HUBS = [{ id: "hub1", label: "Hub 1" }, { id: "hub2", label: "Hub 2" }];
/** Does this sneaker wait for the Hub 1 / Hub 2 choice now (shop steps done)? */
export function needsHubChoice(rec) {
  if (rec?.flow !== "division" || rec?.kind !== "sneaker" || rec?.status !== "pending") return false;
  if (rec.hubChoice && !rec.hubChoice.claiming) return false;
  return sheetSteps(rec).filter((st) => st.id === "s1" || st.id === "s2").every((st) => stepDone(st));
}
const rank = (s) => { const n = Number.parseFloat(String(s).replace("_", ".")); return Number.isFinite(n) ? n : 999; };

/** The steps still to show for a record: [{ id, loc, title, lines: [{key,size,qty,done}] }], empty steps dropped. */
export function sheetSteps(rec) {
  const out = [];
  for (const id of STEP_IDS) {
    const st = rec?.steps?.[id];
    if (!st) continue;
    const lines = Object.entries(st.lines || {})
      .map(([key, l]) => ({ key, size: l.size, qty: Number(l.qty) || 0, done: rec?.done?.[st.loc]?.[key] || null }))
      .filter((l) => l.qty > 0)
      .sort((a, b) => rank(a.size) - rank(b.size));
    if (lines.length) out.push({ id, loc: st.loc, kind: rec?.kind, batch: rec?.batch?.[st.loc] || null, title: st.title || `${HUB_NAME[st.loc] || st.loc} refill required`, lines });
  }
  return out;
}
const sizesDone = (st) => st.lines.every((l) => l.done && !l.done.claiming);
// A Marathon PE / Trophy clothing step is raised in one write once every size
// is confirmed (server raiseShopBatch): until rec.batch says so it is not done.
const SHOP_BATCHED = new Set(["marathon-pe", "trophy"]);
const needsBatch = (st) => st.kind === "clothing" && SHOP_BATCHED.has(st.loc) && st.lines.some((l) => (Number(l.done?.qty) || 0) > 0) && !(st.batch?.at && !st.batch.claiming);
const stepDone = (st) => sizesDone(st) && !needsBatch(st);
// S69 (Junid 11 Dec 12:30): the product JUST SAVED comes first. Oldest-first
// put an earlier product's unfinished Hub 2 step in front of every new Save,
// so staff never saw the pop-up for the product in their hands. Record keys
// are the product ids (p + save time), so a later key is a later save.
// A restock (S69) keeps its old product id, so its decision time counts first.
const decidedAt = (k, r) => Number(r?.restock?.at) || Number(r?.at) || Number(String(k).replace(/^p/, "")) || 0;
export const newestFirst = ([a, ra], [b, rb]) => (decidedAt(b, rb) - decidedAt(a, ra)) || (a < b ? 1 : a > b ? -1 : 0);
/** The restocks to watch: this device's first, then the newest by restock time; at most 20. */
export function newestRestocks(list, deviceId) {
  return Object.entries(list || {})
    .sort(([, a], [, b]) => ((b?.deviceId === deviceId) - (a?.deviceId === deviceId)) || (Number(b?.at) || 0) - (Number(a?.at) || 0))
    .slice(0, 20).map(([k]) => k).sort();
}
/** Was this record raised on this device (or by this account on a device-less one)? */
const isMine = (rec, { deviceId, uid }) => (rec?.by?.deviceId ? !!deviceId && rec.by.deviceId === deviceId : !!uid && rec?.by?.uid === uid);
// S68 (CodeRabbit): "only N moved — put X back at Central" is rebuilt from the
// RECORD (its done qty against the planned qty), never from the tap's reply,
// so a lost reply or a step that closed on that tap still shows it — held
// until staff tap OK (putBackAck on the record). Taps from before this
// shipped, or older than 6 h, are not raised again.
const PUT_BACK_SINCE = Date.parse("2026-12-11T12:00:00Z");
const PUT_BACK_WINDOW = 6 * 3600e3;
export const putBackKey = (rec, loc, key) => `r${Number(rec?.round) || 0}_${loc}_${key}`;
export function putBackNotices(recs, { deviceId, uid, nowMs }) {
  const out = [];
  for (const [pid, rec] of Object.entries(recs || {})) {
    if (!rec || !isMine(rec, { deviceId, uid })) continue;
    for (const id of STEP_IDS) {
      const st = rec.steps?.[id];
      if (!st) continue;
      for (const [key, l] of Object.entries(st.lines || {})) {
        const planned = Number(l?.qty) || 0;
        const d = rec.done?.[st.loc]?.[key];
        if (!d || d.claiming || d.cancelled || planned <= 0) continue;
        const moved = Number(d.qty) || 0;
        const at = Number(d.at) || 0;
        if (moved >= planned || at < PUT_BACK_SINCE || nowMs - at > PUT_BACK_WINDOW) continue;
        const ack = putBackKey(rec, st.loc, key);
        if (rec.putBackAck?.[ack]) continue;
        out.push({ pid, ack, name: rec.name, size: l.size, moved, back: planned - moved, at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
// S131: a location cancelled with the X leaves the screen at once (the server
// write follows); `hidden` holds "pid/stepId" for cancels still on their way.
export const visibleSteps = (rec, pid, hidden) => sheetSteps(rec).filter((st) => !hidden?.[`${pid}/${st.id}`]);/*@end core1*/
/*@lift core2*/
/** Is this record this device's, and still waiting? */
export function mineAndPending(rec, { deviceId, uid }) {
  if (!rec || rec.left) return false;
  const waiting = (rec.kind === "sneaker" && (rec.status === "pending" || (rec.status === "ask" && rec.flow === "division"))) || (rec.kind === "clothing" && (rec.status === "pending" || rec.status === "ask")) || noticeWaiting(rec);
  if (!waiting) return false;
  return isMine(rec, { deviceId, uid });
}/*@end core2*/

export {
  WATCH, HUB_NAME, SHOPS, STEP_IDS, HUBS, rank, sizesDone, SHOP_BATCHED, needsBatch, stepDone, decidedAt, isMine, PUT_BACK_SINCE, PUT_BACK_WINDOW,
};

export function useIntakeEngine() {/*@lift useIntakeEngine*/
  const [recs, setRecs] = useState({});
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [stuck, setStuck] = useState(false);
  const [armed, setArmed] = useState(null);     // the shop tapped once, waiting for its confirm tap
  const [quiet, setQuiet] = useState(0);        // taps answered "already" while the size stays open
  const [hidden, setHidden] = useState({});       // S131: cancels on their way to the server
  const [askCancel, setAskCancel] = useState(null); // S131: the step whose X was tapped once
  const cancelChain = useRef(Promise.resolve());
  const [acked, setAcked] = useState({});        // put-back notices OK'd on this screen (the record write may lag)
  const [uid, setUid] = useState(auth.currentUser?.uid || null);
  useEffect(() => auth.onAuthStateChanged((u) => setUid(u?.uid || null)), []);
  useEffect(() => {
    if (!uid) return undefined;
    return onValue(query(ref(database, INTAKE_ROOT), orderByKey(), limitToLast(WATCH)),
      (snap) => setRecs(snap.val() || {}), () => setRecs({}));
  }, [uid]);
  // S69: a RESTOCK of an older product keeps its old id, so it is not among the
  // newest keys above — the server lists recent restocks (settings/autosolve/
  // intakeRestocks, pruned after 6 h) and each listed record is watched too.
  const [restockIds, setRestockIds] = useState([]);
  const [restockRecs, setRestockRecs] = useState({});
  useEffect(() => {
    if (!uid) return undefined;
    return onValue(ref(database, RESTOCKS_ROOT), (snap) => setRestockIds(newestRestocks(snap.val(), deviceStamp().deviceId)), () => setRestockIds([]));
  }, [uid]);
  const restockKey = restockIds.join(",");
  useEffect(() => {
    if (!uid || !restockIds.length) { setRestockRecs({}); return undefined; }
    const offs = restockIds.map((pid) => onValue(ref(database, `${INTAKE_ROOT}/${pid}`),
      (snap) => setRestockRecs((cur) => ({ ...cur, [pid]: snap.val() })), () => {}));
    return () => offs.forEach((off) => off());
  }, [uid, restockKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const allRecs = useMemo(() => ({ ...restockRecs, ...recs }), [recs, restockRecs]);
  // Read again on sign-in: AuthGate may adopt an enrolled device's id after mount.
  const deviceId = useMemo(() => deviceStamp().deviceId, [uid]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Only records with something left to tap: one whose sizes are all done is
  // closing on the server and never hides a newer one behind it.
  const pending = useMemo(() => Object.entries(allRecs)
    .filter(([, r]) => mineAndPending(r, { deviceId, uid }))
    .filter(([k, r]) => r.status === "ask" || noticeWaiting(r) || needsHubChoice(r) || visibleSteps(r, k, hidden).some((st) => !stepDone(st)))
    .sort(newestFirst), [allRecs, deviceId, uid, hidden]);
  const putBack = putBackNotices(allRecs, { deviceId, uid, nowMs: serverNowMs() }).find((n) => !acked[`${n.pid}/${n.ack}`]) || null;
  const ackPutBack = async (n) => {
    setAcked((cur) => ({ ...cur, [`${n.pid}/${n.ack}`]: true }));
    try { await update(ref(database, `${INTAKE_ROOT}/${n.pid}/putBackAck`), { [n.ack]: { at: serverNowMs(), by: uid || null } }); } catch { /* shown again on the next load until it saves */ }
  };
  if (putBack) {
    return (
      <div data-intake-sheet data-put-back-notice style={{ position: "fixed", inset: 0, zIndex: 5001, background: "rgba(0,0,0,.8)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
        <div style={{ width: "100%", maxWidth: 480, background: "#0d1117", border: "3px solid #ff6b6b", borderRadius: 20, padding: "20px 18px", color: "#fff", fontWeight: 900 }}>
          <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)" }}>{putBack.name}</div>
          <div style={{ fontSize: 28, lineHeight: 1.15, marginTop: 6, color: "#ff6b6b" }}>Size {putBack.size}: only {putBack.moved} moved</div>
          <div style={{ fontSize: 22, marginTop: 10 }}>Put {putBack.back} back at Central</div>
          <button data-put-back-ok onClick={() => ackPutBack(putBack)} style={{ width: "100%", minHeight: 56, borderRadius: 14, border: "none", background: "#ff6b6b", color: "#1a0505", fontSize: 18, fontWeight: 900, marginTop: 18 }}>
            OK — {putBack.back} back at Central
          </button>
        </div>
      </div>
    );
  }
  if (!pending.length) return null;
  const [pid, rec] = pending[0];
  const steps = visibleSteps(rec, pid, hidden);
  const askHub = rec.status !== "ask" && needsHubChoice(rec);
  const current = rec.status === "ask" || askHub ? null : steps.find((st) => !stepDone(st)) || null;
  if (rec.status !== "ask" && !askHub && !current) return null;   // the server closes the record a moment later

  // CLOTHING WITH NO CERTAIN PATTERN: "Which store does this product belong
  // to?" — Marathon or Trophy, a second tap to confirm (Junid 22:29 §4), so a
  // stray touch can never send a product to the wrong shop.
  const choose = async (shop) => {
    if (busy) return;
    if (armed !== shop) { setArmed(shop); return; }
    setBusy(shop); setErr(null);
    try {
      await httpsCallable(functions, "intakeAutoSolveChoose", { timeout: 30000 })({ pid, shop });
      setArmed(null);
    } catch (e) {
      setErr(e?.message || "Couldn't save — tap again.");
      if (/permission-denied|failed-precondition|not-found/.test(String(e?.code || ""))) setStuck(true);
    }
    setBusy(null);
  };

  const chooseHub = async (hub) => {
    if (busy) return;
    if (armed !== hub) { setArmed(hub); return; }
    setBusy(hub); setErr(null);
    try {
      await httpsCallable(functions, "intakeAutoSolveChoose", { timeout: 30000 })({ pid, hub });
      setArmed(null);
    } catch (e) {
      setErr(e?.message || "Couldn't save — tap again.");
      if (/permission-denied|failed-precondition|not-found/.test(String(e?.code || ""))) setStuck(true);
    }
    setBusy(null);
  };

  const confirm = async (line) => {
    if (busy) return;
    setBusy(line.key); setErr(null);
    try {
      await cancelChain.current;   // an earlier cancel lands first (the server takes steps in order)
      const res = await httpsCallable(functions, "intakeAutoSolveConfirm", { timeout: 30000 })({ pid, step: current.id, key: line.key });
      // "Already" while the size still shows open twice running: someone else
      // holds it — offer the way out rather than a dead button.
      if (res?.data?.already) { setQuiet((n) => n + 1); if (quiet >= 1) setStuck(true); } else setQuiet(0);
    } catch (e) {
      const code = String(e?.code || "");
      setErr(e?.message || "Couldn't confirm — tap again.");
      if (/permission-denied|failed-precondition|not-found/.test(code)) setStuck(true);
    }
    setBusy(null);
  };
  // S131: the X. First tap asks "Are you sure?"; the second (Yes) hides the
  // location AT ONCE and sends the cancel in the background, retrying; if it
  // never lands the location comes back with the reason — never a silent loss.
  const doCancel = (st) => {
    const hk = `${pid}/${st.id}`;
    setAskCancel(null); setErr(null);
    setHidden((cur) => ({ ...cur, [hk]: true }));
    const send = async () => {
      let lastErr = null;
      for (let i = 0; i < 4; i++) {
        try { await httpsCallable(functions, "intakeAutoSolveCancel", { timeout: 30000 })({ pid, step: st.id }); return; }
        catch (e) {
          lastErr = e;
          if (/permission-denied|failed-precondition|not-found|invalid-argument|unauthenticated/.test(String(e?.code || ""))) break;
          await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        }
      }
      setHidden((cur) => { const n = { ...cur }; delete n[hk]; return n; });
      setErr(`Couldn't cancel ${HUB_NAME[st.loc] || st.loc}: ${lastErr?.message || "no connection"} — it is back on screen.`);
    };
    cancelChain.current = cancelChain.current.then(send, send);
  };
  const leave = async () => {
    try { await update(ref(database, `${INTAKE_ROOT}/${pid}`), { left: { at: serverNowMs(), by: uid || null } }); } catch { /* stays up; retry */ }
    setStuck(false); setErr(null);
  };/*@end useIntakeEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    recs, setRecs, busy, setBusy, err, setErr, stuck, setStuck, armed, setArmed, quiet, setQuiet, hidden, setHidden, askCancel, setAskCancel,
    cancelChain, acked, setAcked, uid, setUid, restockIds, setRestockIds, restockRecs, setRestockRecs, restockKey, allRecs, deviceId, pending, putBack,
    ackPutBack, pid, rec, steps, askHub, current, choose, chooseHub, confirm, doCancel, leave,
  };
}

export function makeAckNotice({ pid, uid }) {
  return /*@lift makeAckNotice*/async () => {
      try { await update(ref(database, `${INTAKE_ROOT}/${pid}`), { noticeAck: { at: serverNowMs(), by: uid || null } }); } catch { /* shown again until it saves */ }
    }/*@end makeAckNotice*/;
}
