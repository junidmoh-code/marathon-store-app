// ─── S66 AUTO-SOLVE AT INTAKE — THE REFILL POP-UP (Junid, 10 Dec 2026) ───────
// When this device saves a new sneaker that the server auto-solved
// (functions/lib/intake-autosolve.cjs), this sheet covers 80% of the screen
// and stays until the product is done:
//   Step 1  "Hub 1 refill required" (or Hub 2) — confirm one size at a time.
//   Step 2  "Hub 3 refill required" — size by size again.
// Each Confirm raises that ONE size through intakeAutoSolveConfirm, which
// re-checks it against policy and what Central has free at that moment. Sizes
// with nothing to send are never listed. The sheet leaves on its own once the
// last size is confirmed. A swipe down (Junid, 26 Dec 2026) only HIDES it, on
// this screen, and writes nothing: the open sizes stay on the server, and a bar
// "Refill required: <product>, tap to finish" stands until they are done. It
// comes back from the bar, after a reload, and for the next product saved. Only if the server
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
import { SheetBack } from "../sky/innerBack.js";
import DragSheet from "../sky/DragSheet.jsx";
import { roleWords } from "../../utils/roleWords.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { ref, onValue, query, orderByKey, limitToLast, update } from "firebase/database";
import { httpsCallable } from "../../utils/callable.js";
import { database, functions, auth } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { serverNowMs } from "../../utils/serverTime";
import { divisionNeverKeeps } from "./concreteDivision";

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
/** One showing of the sheet: a new save, or a new restock of the same product, is a new one. */
export const showingKey = (pid, rec) => `${pid}|${Number(rec?.round) || 0}|${decidedAt(pid, rec)}`;

// S131: a location cancelled with the X leaves the screen at once (the server
// write follows); `hidden` holds "pid/stepId" for cancels still on their way.
export const visibleSteps = (rec, pid, hidden) => sheetSteps(rec).filter((st) => !hidden?.[`${pid}/${st.id}`]);
/** Can this step still be cancelled? Only while no size of it has been taken. */
export const canCancelStep = (st) => st.lines.every((l) => !l.done);
/** Is this record this device's, and still waiting? */
export function mineAndPending(rec, { deviceId, uid }) {
  if (!rec || rec.left) return false;
  const waiting = (rec.kind === "sneaker" && (rec.status === "pending" || (rec.status === "ask" && rec.flow === "division"))) || (rec.kind === "clothing" && (rec.status === "pending" || rec.status === "ask")) || noticeWaiting(rec);
  if (!waiting) return false;
  return isMine(rec, { deviceId, uid });
}

// The grab handle, over the photo: it takes no room from it.
const PhotoHandle = () => (
  <div className="sky-dsheet__handle" data-sheet-grab="" aria-hidden="true" style={{ position: "absolute", top: 0, left: "50%", width: 120, marginLeft: -60, marginTop: 0, zIndex: 1 }}><span style={{ background: "rgba(60,70,90,.45)" }} /></div>
);

/** What stands in for a sheet that was swiped away: under every sheet, over the page. */
export function RefillBar({ name, note = false, onOpen }) {
  return (
    <button type="button" data-refill-bar="" className="r3-refillbar" onClick={onOpen}>
      <span>{note ? "Stock note" : "Refill required"}: {name}</span><b>{note ? "tap to read" : "tap to finish"}</b>
    </button>
  );
}

export default function IntakeRefillSheet() {
  const [recs, setRecs] = useState({});
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [stuck, setStuck] = useState(false);
  const [armed, setArmed] = useState(null);     // the shop tapped once, waiting for its confirm tap
  const [shut, setShut] = useState({});         // swiped away on this screen (showingKey): the bar stands in for it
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
      <div data-intake-sheet data-put-back-notice style={{ position: "fixed", inset: 0, zIndex: 5001, background: "rgba(0,0,0,.8)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}><SheetBack onClose={() => {}} can={false} />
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

  const showing = showingKey(pid, rec);
  // Hidden, not finished: nothing is saved, and a half-made choice (first of two taps) is let go.
  const hide = () => { setArmed(null); setAskCancel(null); setShut((cur) => ({ ...cur, [showing]: true })); };
  if (shut[showing]) return <RefillBar name={rec.name} note={noticeWaiting(rec)} onOpen={() => setShut((cur) => ({ ...cur, [showing]: false }))} />;
  const sheetProps = { zIndex: 5000, handle: false, onDim: hide, canClose: !busy, outer: { "data-intake-sheet": true },
    style: { width: "100%", maxWidth: 560, height: "80vh", background: "#0d1117", borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: "0 -10px 24px -4px rgba(0,0,0,.45)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", fontWeight: 800 } };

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
  };

  const shell = (children) => (
    <DragSheet {...sheetProps}>
        <PhotoHandle />
        <div style={{ position: "relative", height: "32%", minHeight: 150, background: "var(--sky-img-bg, #fff)", flexShrink: 0 }}>
          {rec.photo ? <img src={rec.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : null}
        </div>
        {children}
    </DragSheet>
  );
  const leaveButton = stuck ? (
    <button onClick={leave} style={{ width: "100%", minHeight: 48, borderRadius: 12, border: "2px solid #ff6b6b", background: "transparent", color: "#ff6b6b", fontSize: 16, fontWeight: 900, marginTop: 6 }}>
      Can't finish — leave it for the owner
    </button>
  ) : null;
  if (noticeWaiting(rec)) {
    const ackNotice = async () => {
      try { await update(ref(database, `${INTAKE_ROOT}/${pid}`), { noticeAck: { at: serverNowMs(), by: uid || null } }); } catch { /* shown again until it saves */ }
    };
    return shell(
      <div data-intake-notice style={{ padding: "16px 18px", flex: 1, overflowY: "auto" }}>
        <div style={{ fontSize: 15, color: "rgba(255,255,255,.7)" }}>{rec.name}</div>
        <div style={{ fontSize: 22, lineHeight: 1.2, marginTop: 6, color: "#ffb020" }}>{roleWords(rec.notice)}</div>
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
        <div style={{ fontSize: 13, color: "rgba(255,255,255,.6)", marginTop: 6 }}>Not sure? Screenshot this and ask the owner, then tap the answer.</div>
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
    <DragSheet {...sheetProps}>
        <PhotoHandle />
        <div style={{ position: "relative", height: "32%", minHeight: 150, background: "var(--sky-img-bg, #fff)", flexShrink: 0 }}>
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
          <div style={{ fontSize: 14, color: "rgba(255,255,255,.7)", marginTop: 6 }}>{roleWords(rec.reason)} · {units} {unitWord} · take each size there now, then confirm it</div>
          {rec.notice ? <div data-intake-notice style={{ fontSize: 14, color: "#ffb020", marginTop: 6 }}>{roleWords(rec.notice)}</div> : null}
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
    </DragSheet>
  );
}
